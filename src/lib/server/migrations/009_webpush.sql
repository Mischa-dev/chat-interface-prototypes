-- One VAPID identity per workspace; subscriptions are capabilities, never exposed in lists.
create table webpush_vapid (
  workspace_id text primary key references workspaces(id) on delete cascade,
  public_key text not null,
  private_enc bytea not null,
  key_version int not null check (key_version > 0),
  created_at timestamptz not null default now()
);
create table push_subscriptions (
  workspace_id text not null references workspaces(id) on delete cascade,
  endpoint text not null check (length(endpoint) <= 2048),
  user_id text not null references users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  primary key (workspace_id, endpoint)
);
create index push_subscriptions_user on push_subscriptions(workspace_id, user_id);
-- Forward-only extension of the immutable visual version schema.
alter table artifacts drop constraint artifacts_kind_check;
alter table artifacts add constraint artifacts_kind_check check (kind in ('mermaid','vega-lite','table','svg','calc','html'));
alter table artifact_versions drop constraint artifact_versions_kind_check;
alter table artifact_versions add constraint artifact_versions_kind_check check (kind in ('mermaid','vega-lite','table','svg','calc','html'));
