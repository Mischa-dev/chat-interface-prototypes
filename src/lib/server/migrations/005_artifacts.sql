-- Mutable head + append-only complete snapshots. Composite FKs preserve workspace ownership.
alter table conversations add constraint conversations_ws_id unique (workspace_id, id);
alter table messages add constraint messages_ws_conv_id unique (workspace_id, conversation_id, id);
create table artifacts (
  id text primary key,
  workspace_id text not null references workspaces on delete cascade,
  conversation_id text not null,
  message_id text not null,
  kind text not null check (kind in ('mermaid', 'vega-lite', 'table', 'svg', 'calc')),
  title text not null,
  text_alt text not null,
  spec jsonb not null,
  version int not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, conversation_id) references conversations (workspace_id, id) on delete cascade,
  foreign key (workspace_id, conversation_id, message_id) references messages (workspace_id, conversation_id, id) on delete cascade
);
create index artifacts_conversation on artifacts (workspace_id, conversation_id);
create table artifact_versions (
  workspace_id text not null,
  artifact_id text not null,
  version int not null check (version > 0),
  conversation_id text not null,
  message_id text not null,
  kind text not null check (kind in ('mermaid', 'vega-lite', 'table', 'svg', 'calc')),
  title text not null,
  text_alt text not null,
  spec jsonb not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, artifact_id, version),
  foreign key (workspace_id, artifact_id) references artifacts (workspace_id, id) on delete cascade,
  foreign key (workspace_id, conversation_id, message_id) references messages (workspace_id, conversation_id, id) on delete cascade
);
create function artifact_version_immutable() returns trigger language plpgsql as $$
begin
  raise exception 'Artifact versions are immutable';
end;
$$;
create trigger artifact_version_no_update before update on artifact_versions
for each row execute function artifact_version_immutable();
-- Deletes remain available for cascading conversation/workspace erasure.
