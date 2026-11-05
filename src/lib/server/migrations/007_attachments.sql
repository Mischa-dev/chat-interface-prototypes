-- Immutable upload bytes; request_id reserves a pending upload for a queued or immediate send.
create table attachments (
  id text primary key,
  workspace_id text not null references workspaces on delete cascade,
  conversation_id text references conversations on delete cascade,
  message_id text references messages on delete cascade,
  request_id text,
  kind text not null check (kind in ('image', 'file', 'text')),
  name text not null,
  mime text not null,
  size bigint not null check (size > 0 and size <= 20971520),
  sha256 text not null,
  blob_key text not null unique,
  width int, height int,
  created_at timestamptz not null default now()
);
create index attachments_workspace on attachments(workspace_id, created_at);
create index attachments_message on attachments(workspace_id, message_id);
create index attachments_request on attachments(workspace_id, request_id);
alter table messages add column attachments jsonb not null default '[]';

-- Both immediate and queued delivery insert messages with the accepted request id. Freeze the
-- public descriptors on the message at insertion; this also works for queue drain after restart.
create function nook_message_attachments() returns trigger language plpgsql as $$
begin
  if new.role = 'user' and new.request_id is not null then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', a.id, 'kind', a.kind, 'name', a.name, 'meta', a.size || ' bytes',
      'url', '/api/attachments/' || a.id,
      'thumb', case when a.kind = 'image' then 'url(/api/attachments/' || a.id || ')' else null end
    ) order by a.id), '[]'::jsonb) into new.attachments
    from attachments a where a.workspace_id = new.workspace_id and a.conversation_id = new.conversation_id
      and a.request_id = new.request_id and a.message_id is null;
  end if;
  return new;
end $$;
create trigger message_attachments before insert on messages for each row execute function nook_message_attachments();
create function nook_link_attachments() returns trigger language plpgsql as $$
begin
  if new.role = 'user' and new.request_id is not null then
    update attachments set message_id = new.id where workspace_id = new.workspace_id
      and conversation_id = new.conversation_id and request_id = new.request_id and message_id is null;
  end if;
  return new;
end $$;
create trigger link_attachments after insert on messages for each row execute function nook_link_attachments();

-- Stable source ids are namespaced by workspace and browser format, independent of target ids.
create table browser_imports (
  workspace_id text not null references workspaces on delete cascade,
  source_id text not null,
  target_id text not null,
  kind text not null check (kind in ('conversation', 'message')),
  primary key (workspace_id, kind, source_id)
);
