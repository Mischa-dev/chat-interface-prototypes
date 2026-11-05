import { error } from '@sveltejs/kit';
import type { z } from 'zod';

/** parse + validate a JSON body; 400 with a readable message on failure */
export async function body<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  let raw: unknown;
  try { raw = await req.json(); } catch { error(400, 'Body must be JSON'); }
  const r = schema.safeParse(raw);
  if (!r.success) error(400, r.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '));
  return r.data;
}

export const ID = /^[\w-]{3,64}$/;
