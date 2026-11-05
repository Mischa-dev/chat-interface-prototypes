-- T3 secrets use the same versioned AES-GCM storage as provider connections.
create table t3_settings (
 workspace_id text primary key references workspaces on delete cascade,
 data jsonb not null default '{}', secret_enc bytea, key_version int not null default 1,
 hints jsonb not null default '{}', credential_id text not null,
 updated_at timestamptz not null default now()
);
create table t3_proposals (
 id text primary key, workspace_id text not null references workspaces on delete cascade,
 conversation_id text not null references conversations on delete cascade,
 message_id text not null references messages on delete cascade,
 kind text not null check (kind in ('launch','message')), arguments jsonb not null,
 status text not null default 'proposed' check (status in ('proposed','approved','cancelled','review')),
 created_at timestamptz not null default now()
);
create table t3_tasks (
 id text primary key, workspace_id text not null references workspaces on delete cascade,
 conversation_id text not null references conversations on delete cascade,
 proposal_id text not null references t3_proposals on delete cascade,
 project_id text not null, thread_id text unique, run_id text, link text,
 client_request_id text not null unique, credential_id text not null, base_url text not null,
 arguments jsonb not null, status text not null default 'preparing',
 pending_requests jsonb not null default '[]', last_cursor bigint, state jsonb,
 seen_keys jsonb not null default '[]', wake_state jsonb not null default '{}',
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index t3_tasks_conversation on t3_tasks (workspace_id, conversation_id);
create table t3_events (
 key text primary key, task_id text not null references t3_tasks on delete cascade,
 workspace_id text not null references workspaces on delete cascade,
 conversation_id text not null references conversations on delete cascade,
 type text not null, data jsonb not null, processed_at timestamptz,
 created_at timestamptz not null default now()
);
create table t3_wakes (
 id text primary key, workspace_id text not null references workspaces on delete cascade,
 conversation_id text not null references conversations on delete cascade,
 notice text not null, config jsonb not null, status text not null default 'pending',
 run_id text, decision jsonb, created_at timestamptz not null default now()
);
create index t3_pending_wakes on t3_wakes(workspace_id, conversation_id) where status = 'pending';
-- Persist question/approval/message dispatch intent BEFORE networking. Ambiguity never retries.
create table t3_actions (
 id text primary key, workspace_id text not null references workspaces on delete cascade,
 task_id text not null references t3_tasks on delete cascade,
 request_id text not null, kind text not null, arguments jsonb not null,
 status text not null default 'dispatching', created_at timestamptz not null default now(),
 unique(task_id, request_id, kind)
);
