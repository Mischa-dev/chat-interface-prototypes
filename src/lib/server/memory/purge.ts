/** One-time legacy-data repair. Run tests/purge-memory-credentials.mjs after migrations
 * during a maintenance window (stop app writers first). Idempotent; logs contain counts only. */
import { sql } from '../db';
import { memoryLock, invalidate } from './store';
import { hasSecret } from './policy';

function containsSecret(value: unknown): boolean {
  if (typeof value === 'string') return hasSecret(value);
  if (Array.isArray(value)) return value.some(containsSecret);
  return !!value && typeof value === 'object' && Object.values(value).some(containsSecret);
}

export async function purgeCredentials(workspaceId?: string) {
  const workspaces = workspaceId ? [{ id: workspaceId }] : await sql<{ id: string }[]>`select id from workspaces order by id`;
  let affected = 0;
  for (const { id: ws } of workspaces) {
    const changed = await sql.begin(async tx => {
      await memoryLock(tx, ws);
      let changed = false;
      // memory_purge also removes the entire revision family and scrubs its log snapshots.
      const memories = await tx<{ id: string; text: string }[]>`select id,text from memories where workspace_id=${ws}`;
      for (const m of memories) if (hasSecret(m.text)) { await tx`select memory_purge(${ws},${m.id})`; changed = true; }
      // Include orphan logs: they need not refer to any remaining memory row.
      const logs = await tx<{ id: string; summary: string; before_data: unknown; after_data: unknown }[]>`select id,summary,before_data,after_data from memory_log where workspace_id=${ws}`;
      for (const entry of logs) if (containsSecret([entry.summary, entry.before_data, entry.after_data])) {
        await tx`update memory_log set summary='Removed credential memory',before_data=null,after_data=null,undoable=false where id=${entry.id} and workspace_id=${ws}`;
        changed = true;
      }
      const profiles = await tx<{ assistant_key: string; notes: string }[]>`select assistant_key,notes from memory_profiles where workspace_id=${ws}`;
      for (const p of profiles) if (hasSecret(p.notes)) {
        await tx`update memory_profiles set notes='',updated_at=now() where workspace_id=${ws} and assistant_key=${p.assistant_key}`;
        changed = true;
      }
      // Clear native replies, context checkpoints, memory parts and uses containing old facts.
      if (changed) await invalidate(tx, ws);
      return changed;
    });
    if (changed) affected++;
  }
  return { affectedWorkspaces: affected };
}
