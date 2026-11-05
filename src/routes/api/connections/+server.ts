/* Provider accounts. Keys go in once, encrypted; the browser only ever gets the hint back. */
import { json, error } from '@sveltejs/kit';
import { z } from 'zod';
import { body } from '$lib/server/http';
import { sql } from '$lib/server/db';
import { encryptSecret, newId, secretHint } from '$lib/server/crypto';
import { connections, aad } from '$lib/server/models';
import { adapterFor } from '$lib/server/providers';
import { compatibleModel, validateBaseUrl, endpointAddresses } from '$lib/server/providers/openai-compatible';
import { publish } from '$lib/server/bus';
import { providerError } from '$lib/server/providers/errors';

const view = (c: { id: string; kind: string; label: string; secret_hint: string | null; base_url: string | null; models: unknown[]; created_at: Date }) =>
  ({ id: c.id, kind: c.kind, label: c.label, hint: c.secret_hint, baseUrl: c.base_url, models: c.models?.length ?? 0, createdAt: new Date(c.created_at).getTime() });

export const GET = async ({ locals }) => json((await connections(locals.p)).map(view));

const Add = z.object({
  kind: z.enum(['anthropic', 'openai', 'openai-compatible']),
  apiKey: z.string().trim().max(400).optional(),
  baseUrl: z.string().max(2048).optional(),
  manualModels: z.array(z.object({ id: z.string().trim().min(1).max(200), vision: z.boolean().optional() }).strict()).max(100).optional(),
  label: z.string().trim().max(60).optional()
}).strict();

export const POST = async ({ locals, request }) => {
  if (locals.p.role !== 'owner') error(403, 'Only the owner can add connections');
  const b = await body(request, Add);
  const adapter = adapterFor(b.kind);
  if (b.kind !== 'openai-compatible' && (!b.apiKey || b.apiKey.length < 8)) error(400, 'API key required');
  let baseUrl: string | null = null;
  if (b.kind === 'openai-compatible') {
    try { baseUrl = validateBaseUrl(b.baseUrl ?? ''); await endpointAddresses(baseUrl); } catch { error(400, 'Use an http(s) base URL; metadata/link-local destinations and embedded credentials are blocked'); }
  } else if (b.baseUrl || b.manualModels?.length) error(400, 'Custom endpoints and manual models require a compatible connection');
  const cred = { apiKey: b.apiKey || null, baseUrl };
  let models = adapter.defaultModels();
  if (b.kind === 'openai-compatible') {
    try { models = await adapter.discover!(cred); } catch (e) {
      if (!b.manualModels?.length) error(400, `Discovery failed: ${providerError(e, 'Compatible endpoint')}. Supply manual model ids if /models is unavailable.`);
    }
    for (const m of b.manualModels ?? []) { models = models.filter((x) => x.id !== m.id); models.push(compatibleModel(m.id, m.vision ?? false)); }
    if (!models.length) error(400, 'No models found; supply manual model ids');
  } else {
    try { await adapter.verify(cred); } catch (e) { error(400, `Could not verify key: ${providerError(e, b.kind)}`); }
    if (adapter.discover) { try { const found = await adapter.discover(cred); if (found.length) models = found; } catch { /* defaults */ } }
  }
  const id = newId('cn');
  const enc = b.apiKey ? encryptSecret(b.apiKey, aad({ workspace_id: locals.p.workspaceId, id })) : null;
  const label = b.label || (b.kind === 'anthropic' ? 'Anthropic' : b.kind === 'openai' ? 'OpenAI' : 'Compatible');
  const [row] = await sql`insert into connections (id, workspace_id, kind, label, base_url, secret_enc, secret_hint, key_version, models)
    values (${id}, ${locals.p.workspaceId}, ${b.kind}, ${label}, ${baseUrl}, ${enc?.data ?? null}, ${b.apiKey ? secretHint(b.apiKey) : null}, ${enc?.version ?? 1}, ${sql.json(models as never)})
    returning id, kind, label, secret_hint, base_url, models, created_at`;
  publish(locals.p.workspaceId, { type: 'models.changed' });
  return json(view(row as never), { status: 201 });
};
