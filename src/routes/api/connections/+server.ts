/* Provider accounts. Keys go in once, encrypted; the browser only ever gets the hint back. */
import { json, error } from '@sveltejs/kit';
import { z } from 'zod';
import { body } from '$lib/server/http';
import { sql } from '$lib/server/db';
import { encryptSecret, newId, secretHint } from '$lib/server/crypto';
import { connections, aad } from '$lib/server/models';
import { adapterFor } from '$lib/server/providers';
import { publish } from '$lib/server/bus';

const view = (c: { id: string; kind: string; label: string; secret_hint: string | null; base_url: string | null; models: unknown[]; created_at: Date }) =>
  ({ id: c.id, kind: c.kind, label: c.label, hint: c.secret_hint, baseUrl: c.base_url, models: c.models?.length ?? 0, createdAt: new Date(c.created_at).getTime() });

export const GET = async ({ locals }) => json((await connections(locals.p)).map(view));

const Add = z.object({
  kind: z.enum(['anthropic', 'openai']),
  apiKey: z.string().trim().min(8).max(400),
  label: z.string().trim().max(60).optional()
}).strict();

export const POST = async ({ locals, request }) => {
  if (locals.p.role !== 'owner') error(403, 'Only the owner can add connections');
  const b = await body(request, Add);
  const adapter = adapterFor(b.kind);
  const cred = { apiKey: b.apiKey, baseUrl: null };
  try { await adapter.verify(cred); } catch (e) {
    const status = (e as { status?: number }).status;
    error(400, status === 401 ? 'That key was rejected (401).' : `Couldn't verify the key: ${(e as Error).message?.slice(0, 200)}`);
  }
  let models = adapter.defaultModels();
  if (adapter.discover) { try { const found = await adapter.discover(cred); if (found.length) models = found; } catch { /* keep defaults */ } }
  const id = newId('cn');
  const enc = encryptSecret(b.apiKey, aad({ workspace_id: locals.p.workspaceId, id }));
  const label = b.label || (b.kind === 'anthropic' ? 'Anthropic' : 'OpenAI');
  const [row] = await sql`insert into connections (id, workspace_id, kind, label, secret_enc, secret_hint, key_version, models)
    values (${id}, ${locals.p.workspaceId}, ${b.kind}, ${label}, ${enc.data}, ${secretHint(b.apiKey)}, ${enc.version}, ${sql.json(models as never)})
    returning id, kind, label, secret_hint, base_url, models, created_at`;
  publish(locals.p.workspaceId, { type: 'models.changed' });
  return json(view(row as never), { status: 201 });
};
