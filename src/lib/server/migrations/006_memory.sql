-- Memory is workspace-owned. Source ids are checked by the store, never trusted from an LLM.
create table memory_profiles (
  workspace_id text not null references workspaces on delete cascade,
  assistant_key text not null default '',
  notes text not null default '',
  updated_at timestamptz not null default now(),
  primary key (workspace_id, assistant_key)
);
create table memories (
  id text primary key,
  workspace_id text not null references workspaces on delete cascade,
  scope text not null check (scope in ('personal','project','conversation')),
  project_key text,
  conversation_id text references conversations on delete cascade,
  kind text not null check (kind in ('fact','preference','decision')),
  text text not null check (length(text) between 1 and 1200),
  explicit boolean not null default false,
  pinned boolean not null default false,
  sources jsonb not null default '[]' check (jsonb_typeof(sources) = 'array'),
  valid_from timestamptz not null default now(),
  valid_until timestamptz,
  superseded_by text references memories on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  check (scope <> 'project' or project_key is not null),
  check (scope <> 'conversation' or conversation_id is not null)
);
create index memories_ws on memories(workspace_id, updated_at desc);
create index memories_fts on memories using gin(to_tsvector('english', text)) where deleted_at is null and valid_until is null;
create index messages_recall_fts on messages using gin(to_tsvector('english', text)) where superseded_at is null;
create index memories_sources on memories using gin(sources);
create table memory_log (
  id text primary key,
  workspace_id text not null references workspaces on delete cascade,
  action text not null,
  memory_id text,
  conversation_id text references conversations on delete set null,
  summary text not null,
  before_data jsonb,
  after_data jsonb,
  undoable boolean not null default false,
  undone_at timestamptz,
  created_at timestamptz not null default now()
);
create index memory_log_ws on memory_log(workspace_id, created_at desc);
-- No plaintext forgotten facts. Token hashes support conservative lexical re-learning suppression.
create table memory_forget_markers (
  id text primary key,
  workspace_id text not null references workspaces on delete cascade,
  fingerprints jsonb not null default '[]',
  sources jsonb not null default '[]',
  created_at timestamptz not null default now()
);
create table memory_state (
  workspace_id text primary key references workspaces on delete cascade,
  revision bigint not null default 0,
  changed_at timestamptz not null default now()
);
create table memory_uses (
  workspace_id text not null references workspaces on delete cascade,
  message_id text primary key references messages on delete cascade,
  memory_ids jsonb not null default '[]',
  revision bigint not null
);
-- Durable debounce queue: restart recovery uses this table, not just process timers.
create table memory_jobs (
  workspace_id text not null references workspaces on delete cascade,
  conversation_id text primary key references conversations on delete cascade,
  due_at timestamptz not null,
  last_seq bigint not null default 0,
  attempts int not null default 0,
  last_attempt timestamptz,
  last_error text
);
-- Prevent a context provider racing a forget from persisting a stale checkpoint.
create function memory_checkpoint_guard() returns trigger language plpgsql as $$
declare rev bigint; changed timestamptz;
begin
  select revision, changed_at into rev, changed from memory_state where workspace_id = new.workspace_id;
  if new.context like '%[memory revision:%' and position('[memory revision:' || coalesce(rev,0)::text || ']' in new.context) = 0 then
    new.context := ''; new.native := null;
  end if;
  if exists(select 1 from runs where id = new.run_id and created_at < changed) then
    new.native := null;
    -- A live run can flush parts gathered before the forget. Do not re-persist their text.
    new.parts := (select coalesce(jsonb_agg(p),'[]') from jsonb_array_elements(new.parts) p
      where p->>'type'<>'memory' or not exists(
        select 1 from jsonb_array_elements_text(coalesce(p->'memoryIds','[]')) ids(id)
        where not exists(select 1 from memories m where m.id=ids.id and m.workspace_id=new.workspace_id and m.valid_until is null and m.deleted_at is null)));
  end if;
  return new;
end $$;
create trigger memory_checkpoint_guard before insert or update on messages for each row execute function memory_checkpoint_guard();

create function memory_invalidate(ws text) returns void language plpgsql as $$
begin
  insert into memory_state(workspace_id,revision) values(ws,1) on conflict(workspace_id) do update set revision = memory_state.revision+1, changed_at=now();
  update messages set context='', native=null where workspace_id=ws and (context is not null or native is not null);
  update messages set parts=(select coalesce(jsonb_agg(p),'[]') from jsonb_array_elements(parts) p where p->>'type'<>'memory') where workspace_id=ws and parts @> '[{"type":"memory"}]';
  delete from memory_uses where workspace_id=ws;
end $$;

create function memory_purge(ws text, mid text) returns void language plpgsql as $$
declare ids text[];
begin
  with recursive family(id,superseded_by) as (
    select id,superseded_by from memories where workspace_id=ws and id=mid
    union
    select m.id,m.superseded_by from memories m join family f on m.superseded_by=f.id or m.id=f.superseded_by where m.workspace_id=ws
  ) select array_agg(id) into ids from family;
  if ids is null then return; end if;
  -- Logs may contain snapshots of any revision: remove their payloads too.
  update memory_log set summary='Removed memory',before_data=null,after_data=null,undoable=false where workspace_id=ws and
    (memory_id=any(ids) or before_data->>'id'=any(ids) or after_data->>'id'=any(ids));
  delete from memories where workspace_id=ws and id=any(ids);
end $$;

-- Existing conversation deletion/exclusion endpoints get the same privacy guarantees.
create function memory_source_removed() returns trigger language plpgsql as $$
declare ws text; cid text; mids jsonb; mem record;
begin
  ws := old.workspace_id; cid := old.id;
  -- Workspace cascade already removed the parent: do not create new owned rows.
  if not exists(select 1 from workspaces where id=ws) then
    if TG_OP='DELETE' then return old; end if;
    return new;
  end if;
  if TG_OP='UPDATE' then
    if not ((new.deleted_at is not null and old.deleted_at is null) or (new.settings->>'memoryExcluded' is not distinct from 'true' and old.settings->>'memoryExcluded' is distinct from 'true')) then return new; end if;
  end if;
  select coalesce(jsonb_agg(id),'[]') into mids from messages where workspace_id=ws and conversation_id=cid;
  insert into memory_forget_markers(id,workspace_id,sources) values('source_'||cid,ws,mids) on conflict(id) do update set sources=excluded.sources;
  for mem in select id from memories where workspace_id=ws and (conversation_id=cid or sources ?| array(select jsonb_array_elements_text(mids))) loop
    perform memory_purge(ws,mem.id);
  end loop;
  update memory_log set summary='Source excluded or deleted', before_data=null, after_data=null, undoable=false where workspace_id=ws and conversation_id=cid;
  delete from memory_jobs where conversation_id=cid;
  perform memory_invalidate(ws);
  if TG_OP='DELETE' then return old; end if;
  return new;
end $$;
create trigger memory_source_removed before update or delete on conversations for each row execute function memory_source_removed();
