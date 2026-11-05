import { json, error } from '@sveltejs/kit';
import { sql } from '$lib/server/db';
import { blobs } from '$lib/server/blobs';

export const GET = async ({ locals, params }) => {
  const [a] = await sql`select blob_key, mime, name, size, kind from attachments where id = ${params.id} and workspace_id = ${locals.p.workspaceId}`;
  if (!a) error(404, 'Attachment not found');
  const bytes = await blobs.get(a.blob_key).catch(() => error(404, 'Attachment bytes missing'));
  const encoded = encodeURIComponent(a.name).replace(/['()*]/g, (s) => '%' + s.charCodeAt(0).toString(16));
  return new Response(new Uint8Array(bytes), { headers: {
    'content-type': a.mime, 'content-length': String(bytes.length), 'x-content-type-options': 'nosniff',
    'content-disposition': `${a.kind === 'image' ? 'inline' : 'attachment'}; filename="attachment"; filename*=UTF-8''${encoded}`,
    'content-security-policy': "default-src 'none'; sandbox", 'cache-control': 'private, no-store'
  } });
};
export const DELETE = async ({ locals, params }) => {
  const [a] = await sql`delete from attachments where id = ${params.id} and workspace_id = ${locals.p.workspaceId}
    and message_id is null and request_id is null returning blob_key`;
  if (!a) error(404, 'Pending attachment not found (or already sent)');
  await blobs.delete(a.blob_key);
  return json({ ok: true });
};
