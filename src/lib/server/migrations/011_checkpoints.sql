alter table conversations add column context_revision bigint not null default 0;
alter table conversations add column checkpoint_job text;
alter table conversations add column checkpoint_until timestamptz;
alter table runs add column context_revision bigint not null default 0;
create table checkpoints (
  conversation_id text primary key,
  workspace_id text not null references workspaces on delete cascade,
  covers_up_to_seq bigint not null,
  text text not null,
  model text not null,
  revision bigint not null,
  created_at timestamptz not null default now(),
  foreign key (workspace_id,conversation_id) references conversations(workspace_id,id) on delete cascade
);
create index checkpoints_ws on checkpoints(workspace_id);
create unique index pending_one_steer on pending_inputs(conversation_id) where reason='steering';

-- memory_invalidate always advances memory_state. Delete durable summaries in the SAME tx;
-- in-flight checkpoint writers fence on its revision before committing.
create function invalidate_memory_summaries() returns trigger language plpgsql as $$
begin
  delete from checkpoints where workspace_id=new.workspace_id;
  return new;
end $$;
create trigger memory_summaries after insert or update on memory_state
  for each row execute function invalidate_memory_summaries();

-- An edit, regenerate, hide or restore that changes a summarized prefix invalidates it.
create function invalidate_edited_summary() returns trigger language plpgsql as $$
begin
  if old.superseded_at is distinct from new.superseded_at then
    delete from checkpoints where conversation_id=new.conversation_id and covers_up_to_seq>=new.seq;
    if found then
      update conversations set context_revision=context_revision+1 where id=new.conversation_id;
      update messages set native=null where conversation_id=new.conversation_id and native is not null;
    end if;
  end if;
  return new;
end $$;
create trigger edited_summary after update of superseded_at on messages
  for each row execute function invalidate_edited_summary();

-- A late completion from a previous context revision cannot reintroduce signed reasoning.
create function checkpoint_native_guard() returns trigger language plpgsql as $$
begin
  if new.native is not null and exists(
    select 1 from runs r join conversations c on c.id=r.conversation_id
    where r.id=new.run_id and r.context_revision<>c.context_revision
  ) then new.native:=null; end if;
  return new;
end $$;
create trigger checkpoint_native before insert or update on messages
  for each row execute function checkpoint_native_guard();
