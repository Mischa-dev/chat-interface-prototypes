-- nook step 1 schema. Every owned row carries workspace_id (tenancy seam, see docs/PLAN-v3.md §2).

create table users (
  id          text primary key,
  email       text not null unique,
  name        text,
  created_at  timestamptz not null default now()
);

create table workspaces (
  id          text primary key,
  name        text not null,
  created_at  timestamptz not null default now()
);

create table memberships (
  workspace_id text not null references workspaces on delete cascade,
  user_id      text not null references users on delete cascade,
  role         text not null default 'owner' check (role in ('owner', 'member')),
  created_at   timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

-- provider accounts (API keys are encrypted with the master key; only a hint is readable)
create table connections (
  id           text primary key,
  workspace_id text not null references workspaces on delete cascade,
  kind         text not null check (kind in ('anthropic', 'openai', 'openai-compatible', 'mock')),
  label        text not null,
  base_url     text,
  secret_enc   bytea,
  secret_hint  text,
  key_version  int not null default 1,
  models       jsonb not null default '[]',
  created_at   timestamptz not null default now()
);
create index connections_ws on connections (workspace_id);

-- workspace settings (default model, default small model, …)
create table settings (
  workspace_id text primary key references workspaces on delete cascade,
  data         jsonb not null default '{}',
  updated_at   timestamptz not null default now()
);

create table conversations (
  id           text primary key,
  workspace_id text not null references workspaces on delete cascade,
  kind         text not null default 'chat' check (kind in ('chat', 'persona', 'group')),
  title        text not null default 'New chat',
  members      jsonb not null default '[]',
  pinned       boolean not null default false,
  settings     jsonb not null default '{}',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  deleted_at   timestamptz
);
create index conversations_ws on conversations (workspace_id, updated_at desc) where deleted_at is null;

create table messages (
  id              text primary key,
  workspace_id    text not null references workspaces on delete cascade,
  conversation_id text not null references conversations on delete cascade,
  seq             bigint generated always as identity,
  role            text not null check (role in ('user', 'assistant', 'system')),
  author          text not null,
  text            text not null default '',
  thinking        text,
  state           text not null default 'done' check (state in ('thinking', 'streaming', 'done', 'stopped')),
  model_id        text,
  run_id          text,
  request_id      text,
  delivery        text check (delivery in ('queued', 'steered')),
  error           text,
  -- provider-native content (thinking signatures, tool ids…): the replayable source of truth
  native          jsonb,
  usage           jsonb,
  reactions       jsonb not null default '[]',
  edited          boolean not null default false,
  -- retry / edit / delete hide a message instead of rewriting history; it stays for provenance
  superseded_at   timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index messages_conv on messages (conversation_id, seq);
create unique index messages_request on messages (workspace_id, request_id) where request_id is not null;

create table runs (
  id                text primary key,
  workspace_id      text not null references workspaces on delete cascade,
  conversation_id   text not null references conversations on delete cascade,
  status            text not null check (status in ('running', 'completed', 'cancelled', 'failed', 'interrupted')),
  -- frozen at acceptance: model, options, persona instructions
  config            jsonb not null,
  input_message_id  text,
  output_message_id text,
  error             text,
  usage             jsonb,
  created_at        timestamptz not null default now(),
  finished_at       timestamptz
);
create index runs_conv on runs (conversation_id, created_at desc);
-- one foreground reply per conversation
create unique index runs_one_active on runs (conversation_id) where status = 'running';

-- inputs accepted while a reply runs; delivered in order when the conversation goes idle
create table pending_inputs (
  id              text primary key,
  workspace_id    text not null references workspaces on delete cascade,
  conversation_id text not null references conversations on delete cascade,
  request_id      text not null,
  text            text not null,
  reason          text not null default 'queued',
  config          jsonb not null,
  created_at      timestamptz not null default now()
);
create unique index pending_request on pending_inputs (workspace_id, request_id);
create index pending_conv on pending_inputs (conversation_id, created_at);
