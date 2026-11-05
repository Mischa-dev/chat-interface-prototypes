-- One ledger for every client request id (send / edit / regenerate / interrupt), shared by
-- immediate and queued delivery. The primary key serialises concurrent retries: the second insert
-- waits for the first to commit, then reads its recorded result.
create table requests (
  workspace_id    text not null references workspaces on delete cascade,
  request_id      text not null,
  kind            text not null,
  conversation_id text,
  result          jsonb,
  created_at      timestamptz not null default now(),
  primary key (workspace_id, request_id)
);

-- Stop pauses the queue (docs/PLAN-v3.md §4); drain checks this under the conversation lock.
alter table conversations add column queue_paused boolean not null default false;

-- why a run ended the way it did (end_turn, max_tokens, refusal, timeout…)
alter table runs add column stop_reason text;
