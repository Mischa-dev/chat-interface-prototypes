import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { body } from '$lib/server/http';
import { sql } from '$lib/server/db';
import { vapidKeys, pushEnabled } from '$lib/server/notify/webpush';
import { validPushEndpoint } from '$lib/server/notify/webpush-delivery';

/** Bound actual bytes, including chunked bodies without Content-Length. */
async function pushBody<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  const reader = request.body?.getReader();
  if (!reader) error(400, 'Body must be JSON');
  const chunks: Uint8Array[] = []; let size = 0;
  for (;;) {
    const {done, value} = await reader.read(); if (done) break;
    size += value.byteLength;
    if (size > 5000) { await reader.cancel(); error(413, 'Subscription too large'); }
    chunks.push(value);
  }
  return body(new Request('http://local', {method:'POST', body:Buffer.concat(chunks).toString('utf8')}), schema);
}

const Endpoint = z.string().max(2048).refine(validPushEndpoint, 'Unsupported push service endpoint');
const Subscribe = z.object({ endpoint: Endpoint, expirationTime: z.number().nullable().optional(), keys: z.object({
  p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}$/).refine(v => Buffer.from(v, 'base64url')[0] === 4, 'Expected P-256 public key'),
  auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/)
}).strict() }).strict();
export const GET = async ({ locals }) => {
  if (locals.p.role !== 'owner') error(403, 'Owner only');
  return json({ publicKey: (await vapidKeys(locals.p.workspaceId)).publicKey, enabled: await pushEnabled(locals.p.workspaceId) });
};
export const POST = async ({ locals, request }) => {
  if (locals.p.role !== 'owner') error(403, 'Owner only');
  if (Number(request.headers.get('content-length')) > 5000) error(413, 'Subscription too large');
  const b = await pushBody(request, Subscribe);
  const ws = locals.p.workspaceId;
  await sql.begin(async tx => {
    await tx`select id from workspaces where id=${ws} for update`;
    const [{ count }] = await tx`select count(*)::int as count from push_subscriptions where workspace_id=${ws}`;
    if (count >= 32 && !(await tx`select 1 from push_subscriptions where workspace_id=${ws} and endpoint=${b.endpoint}`).length) error(409, 'Subscription limit reached; remove an old device first');
    await tx`insert into push_subscriptions (workspace_id,user_id,endpoint,p256dh,auth) values (${ws},${locals.p.userId},${b.endpoint},${b.keys.p256dh},${b.keys.auth})
      on conflict (workspace_id,endpoint) do update set user_id=excluded.user_id,p256dh=excluded.p256dh,auth=excluded.auth`;
    await tx`update settings set data=data || '{"webPushEnabled":true}'::jsonb, updated_at=now() where workspace_id=${ws}`;
  });
  return json({ subscribed: true }, { status: 201 });
};
export const DELETE = async ({ locals, request }) => {
  if (locals.p.role !== 'owner') error(403, 'Owner only');
  const b = await pushBody(request, z.object({ endpoint: Endpoint }).strict());
  await sql`delete from push_subscriptions where workspace_id=${locals.p.workspaceId} and user_id=${locals.p.userId} and endpoint=${b.endpoint}`;
  return json({ subscribed: false });
};
