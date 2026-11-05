/** BlobStore seam: immutable bytes with opaque random keys. An S3 implementation can follow. */
import { mkdir, readFile, writeFile, unlink, readdir, stat, open } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { env } from '$env/dynamic/private';
import { error } from '@sveltejs/kit';
import { sql } from './db';
import type { HistoryAttachment } from './providers/types';

export interface BlobStore { put(bytes: Uint8Array): Promise<string>; get(key: string): Promise<Buffer>; delete(key: string): Promise<void> }
export class DiskBlobStore implements BlobStore {
  constructor(readonly dir: string) {}
  private path(key: string) { if (!/^[a-f0-9]{64}$/.test(key)) throw new Error('Invalid blob key'); return join(this.dir, key); }
  async put(bytes: Uint8Array) {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    const key = randomBytes(32).toString('hex');
    await writeFile(this.path(key), bytes, { flag: 'wx', mode: 0o600, flush: true });
    const directory = await open(this.dir, 'r');
    try { await directory.sync(); } finally { await directory.close(); }
    return key;
  }
  get(key: string) { return readFile(this.path(key)); }
  async delete(key: string) { await unlink(this.path(key)).catch((e) => { if (e.code !== 'ENOENT') throw e; }); }
}
export const blobs = new DiskBlobStore(resolve(env.NOOK_BLOB_DIR || './.data/blobs'));
export const MAX_UPLOAD = 20 * 1024 * 1024;
export const MAX_TEXT_FILE = 100_000;
export const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
export const safeName = (s: string) => s.replace(/[\x00-\x1f\x7f/\\]/g, '_').slice(0, 180) || 'attachment';

/** The MIME header/extension never selects a binary format. Text must be valid UTF-8 without
 * binary controls; markup stays inert as text/plain on download, never executed as HTML/SVG. */
export function identify(b: Buffer): { kind: 'image' | 'file' | 'text'; mime: string } {
  if (b.length >= 24 && b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) && b.toString('ascii', 12, 16) === 'IHDR') return { kind: 'image', mime: 'image/png' };
  if (b.length >= 4 && b[0] === 255 && b[1] === 216 && b[2] === 255) return { kind: 'image', mime: 'image/jpeg' };
  if (b.length >= 13 && /GIF8[79]a/.test(b.toString('ascii', 0, 6))) return { kind: 'image', mime: 'image/gif' };
  if (b.length >= 16 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return { kind: 'image', mime: 'image/webp' };
  if (b.toString('ascii', 0, 5) === '%PDF-') return { kind: 'file', mime: 'application/pdf' };
  try {
    const t = new TextDecoder('utf-8', { fatal: true }).decode(b);
    if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(t)) throw new Error();
    if (b.length > MAX_TEXT_FILE) error(413, 'Text attachments are limited to 100 KB');
    return { kind: 'text', mime: 'text/plain' };
  } catch (e) { if ((e as { status?: number }).status) throw e; error(415, 'Supported uploads: JPEG, PNG, WebP, GIF, PDF, or UTF-8 text/code'); }
}

export async function historyAttachments(workspaceId: string, messageId: string): Promise<HistoryAttachment[]> {
  const rows = await sql<{ name: string; mime: string; kind: 'image' | 'file' | 'text'; blob_key: string; sha256: string }[]>`
    select name, mime, kind, blob_key, sha256 from attachments where workspace_id = ${workspaceId} and message_id = ${messageId} order by id`;
  return Promise.all(rows.map(async (a) => {
    const bytes = await blobs.get(a.blob_key);
    if (digest(bytes) !== a.sha256) throw new Error('Attachment integrity check failed');
    return { name: a.name, mime: a.mime, kind: a.kind, data: bytes.toString('base64'), ...(a.kind === 'text' ? { text: bytes.toString('utf8') } : {}) };
  }));
}

let nextGC = 0;
/** Bounded, opportunistic maintenance on upload. Retain pending uploads for 24h; queue reservations
 * survive until sent or removed. Orphans (failed writes / deleted chats) are swept after 24h too. */
export async function collectUploads(workspaceId: string) {
  const stale = await sql<{ blob_key: string }[]>`delete from attachments a where workspace_id = ${workspaceId} and message_id is null
    and created_at < now() - interval '24 hours' and not exists (
      select 1 from pending_inputs p where p.workspace_id = a.workspace_id and p.request_id = a.request_id
    ) returning blob_key`;
  for (const a of stale) await blobs.delete(a.blob_key);
  if (Date.now() < nextGC) return;
  nextGC = Date.now() + 3600_000;
  for (const key of await readdir(blobs.dir).catch(() => [] as string[])) {
    if (!/^[a-f0-9]{64}$/.test(key)) continue;
    const info = await stat(join(blobs.dir, key)).catch((e) => { if (e.code !== 'ENOENT') throw e; return null; });
    if (!info || info.mtimeMs > Date.now() - 86400_000) continue;
    const exists = await sql`select 1 from attachments where blob_key = ${key}`;
    if (!exists.length) await blobs.delete(key);
  }
}

/** Public shape shared by queued and released uploads. */
export const attachmentDescriptor = (a: { id: string; kind: string; name: string; size: number | string }) => ({
  id: a.id, kind: a.kind, name: a.name, meta: `${a.size} bytes`, url: `/api/attachments/${a.id}`,
  thumb: a.kind === 'image' ? `url(/api/attachments/${a.id})` : null
});
