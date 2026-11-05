-- NULL means invalid/unbuilt; the empty string remains a valid empty checkpoint.
create or replace function memory_checkpoint_guard() returns trigger language plpgsql as $$
declare rev bigint; changed timestamptz;
begin
  select revision, changed_at into rev, changed from memory_state where workspace_id = new.workspace_id;
  if new.context like '%[memory revision:%' and position('[memory revision:' || coalesce(rev,0)::text || ']' in new.context) = 0 then
    new.context := null; new.native := null;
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


create or replace function memory_invalidate(ws text) returns void language plpgsql as $$
begin
  insert into memory_state(workspace_id,revision) values(ws,1) on conflict(workspace_id) do update set revision = memory_state.revision+1, changed_at=now();
  update messages set context=null, native=null where workspace_id=ws and (context is not null or native is not null);
  update messages set parts=(select coalesce(jsonb_agg(p),'[]') from jsonb_array_elements(parts) p where p->>'type'<>'memory') where workspace_id=ws and parts @> '[{"type":"memory"}]';
  delete from memory_uses where workspace_id=ws;
end $$;


-- Old invalidations cleared memory_uses. Recover those empty user checkpoints only
-- in workspaces that actually invalidated memory, preserving valid-empty checkpoints
-- recorded at the current revision (and every compatible nonempty checkpoint).
update messages m set context=null
where m.role='user' and m.context='' and exists (
  select 1 from memory_state s where s.workspace_id=m.workspace_id and s.revision>0
    and not exists (select 1 from memory_uses u where u.message_id=m.id
      and u.workspace_id=m.workspace_id and u.revision=s.revision)
);
