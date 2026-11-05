import { json, error } from '@sveltejs/kit';
import { blobs, collectUploads, digest, identify, MAX_UPLOAD, safeName } from '$lib/server/blobs';
import { sql } from '$lib/server/db';
import { newId } from '$lib/server/crypto';

export const POST = async ({ request, locals, url }) => {
  await collectUploads(locals.p.workspaceId);
  if (Number(request.headers.get('content-length')) > MAX_UPLOAD) error(413, 'Uploads are limited to 20 MB');
  // Raw bytes avoid multipart parser overhead and expose real byte progress to XHR clients.
  if (!request.body) error(400, 'File body required');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_UPLOAD) { await reader.cancel(); error(413, 'Uploads are limited to 20 MB'); }
    chunks.push(value);
  }
  if (!size) error(400, 'Empty file');
  const bytes = Buffer.concat(chunks);
  const type = identify(bytes);
  const name = safeName(url.searchParams.get('name') ?? 'attachment');
  const id = newId('att'), key = await blobs.put(bytes);
  try {
    await sql`insert into attachments (id, workspace_id, kind, name, mime, size, sha256, blob_key)
      values (${id}, ${locals.p.workspaceId}, ${type.kind}, ${name}, ${type.mime}, ${size}, ${digest(bytes)}, ${key})`;
  } catch (e) { await blobs.delete(key); throw e; }
  return json({ id, ...type, name, size, meta: `${Math.ceil(size / 1024)} KB`, url: `/api/attachments/${id}`, ...(type.kind === 'image' ? { thumb: `url(/api/attachments/${id})` } : {}) }, { status: 201 });
};
