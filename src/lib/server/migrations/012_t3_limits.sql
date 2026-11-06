-- Durable automation limits, explicit owner resumption, and per-channel notification delivery.
alter table t3_proposals add column automation jsonb not null default
 '{"answers":0,"wakes":0,"maxAnswers":8,"maxWakes":16}'::jsonb;
alter table t3_proposals add column deadline timestamptz not null default (now() + interval '2 hours');
alter table t3_proposals add column paused boolean not null default false;
create table t3_workspace_budget (
 workspace_id text primary key references workspaces on delete cascade,
 window_start timestamptz not null default now(), spent int not null default 0
);
create table t3_budget_claims (
 key text primary key, proposal_id text not null references t3_proposals on delete cascade,
 kind text not null, created_at timestamptz not null default now()
);
create table t3_notices (
 id text primary key, workspace_id text not null references workspaces on delete cascade,
 conversation_id text not null references conversations on delete cascade,
 kind text not null, created_at timestamptz not null default now(), processed_at timestamptz
);
create table notification_deliveries (
 workspace_id text not null references workspaces on delete cascade, key text not null,
 channel text not null, attempts int not null default 0, status text not null default 'pending',
 next_attempt_at timestamptz not null default now(), primary key(workspace_id,key,channel)
);
