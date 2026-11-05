/** Browser v1 import: source ids form a workspace-scoped ledger; retries insert only unseen rows.
 * Local artifact previews, native replies, tool data and blob: URLs are deliberately not imported. */
import { json, error } from '@sveltejs/kit';
import { z } from 'zod';
import { sql } from '$lib/server/db';
import { newId } from '$lib/server/crypto';
import { publish } from '$lib/server/bus';

const Message = z.object({ id: z.string().min(1).max(200), author: z.string().max(100), text: z.string().max(100_000), at: z.number().finite() });
const Import = z.object({ threads: z.array(z.object({
  id: z.string().min(1).max(200), title: z.string().max(500), pinned: z.boolean().optional(),
  updatedAt: z.number().finite().optional(), messages: z.array(Message).max(10_000)
})).max(500) });
const date = (n?: number) => new Date(n != null && n >= 0 && n <= Date.now() + 86400_000 ? n : Date.now());

export const POST = async ({ locals, request }) => {
  if (locals.p.role !== 'owner') error(403, 'Only the owner can import browser chats');
  // Bound the JSON before parsing, including chunked input.
  const reader = request.body?.getReader();
  if (!reader) error(400, 'JSON body required');
  let size = 0;
  const chunks: Uint8Array[] = [];
  for (;;) { const r = await reader.read(); if (r.done) break; size += r.value.length; if (size > 5_000_000) { await reader.cancel(); error(413, 'Import limited to 5 MB'); } chunks.push(r.value); }
  let raw: unknown;
  try { raw = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { error(400, 'Invalid JSON'); }
  const parsed = Import.safeParse(raw);
  if (!parsed.success) error(400, 'Invalid browser chat export');
  const threads = parsed.data.threads;
  if (threads.reduce((n, t) => n + t.messages.length, 0) > 10_000) error(413, 'Import limited to 10,000 messages');
  const ws = locals.p.workspaceId;
  const result = await sql.begin(async (tx) => {
    // Serialise import retries from two tabs; never overwrite live server messages.
    await tx`select 1 from workspaces where id = ${ws} for no key update`;
    let conversations = 0, messages = 0;
    for (const t of threads) {
      const source = `nook.data.v1:${t.id}`;
      const [old] = await tx`select target_id from browser_imports where workspace_id = ${ws} and kind = 'conversation' and source_id = ${source}`;
      const convId = old?.target_id ?? newId('c');
      if (!old) {
        await tx`insert into conversations (id, workspace_id, title, pinned, updated_at) values (${convId}, ${ws}, ${t.title || 'Imported chat'}, ${t.pinned ?? false}, ${date(t.updatedAt)})`;
        await tx`insert into browser_imports (workspace_id, kind, source_id, target_id) values (${ws}, 'conversation', ${source}, ${convId})`;
        conversations++;
      }
      for (const m of t.messages) {
        const msgSource = JSON.stringify([source, m.id]);
        const exists = await tx`select 1 from browser_imports where workspace_id = ${ws} and kind = 'message' and source_id = ${msgSource}`;
        if (exists.length) continue;
        const id = newId('m');
        await tx`insert into messages (id, workspace_id, conversation_id, role, author, text, state, created_at)
          values (${id}, ${ws}, ${convId}, ${m.author === 'me' ? 'user' : 'assistant'}, ${m.author === 'me' ? 'me' : 'assistant'}, ${m.text}, 'done', ${date(m.at)})`;
        await tx`insert into browser_imports (workspace_id, kind, source_id, target_id) values (${ws}, 'message', ${msgSource}, ${id})`;
        messages++;
      }
    }
    return { conversations, messages };
  });
  publish(ws, { type: 'models.changed' });
  return json(result);
};
