/* Provider errors cross into the UI, the database and logs, so they get app-owned wording, and any
 * provider text that does pass through is scrubbed of anything that looks like a credential. */

const SECRETISH = [
  /\b(sk|pk|rk)-[A-Za-z0-9_-]{8,}/g, // OpenAI / Anthropic style keys (sk-ant-…, sk-proj-…)
  /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi,
  /\b[A-Za-z0-9_-]{32,}\b/g // long opaque tokens
];

export function redact(s: string): string {
  let out = s;
  for (const re of SECRETISH) out = out.replace(re, '[redacted]');
  return out;
}

type ProviderErr = { status?: number; code?: string; message?: string; error?: { error?: { message?: string; type?: string } } };

/** a short, safe, human message for a failed provider call */
export function providerError(e: unknown, provider = 'The provider'): string {
  const x = (e ?? {}) as ProviderErr;
  const status = x.status;
  if ((e as Error)?.name === 'AbortError') return 'Stopped.';
  if (status === 401) return 'The API key was rejected (401). Check it in Customize → Connections.';
  if (status === 403) return `${provider} refused access (403): the key may lack permission for this model.`;
  if (status === 404) return `${provider} doesn't know this model (404). Pick another model or re-add the key.`;
  if (status === 413) return 'This conversation is too large for the model (413).';
  if (status === 429) return `${provider} is rate limiting or out of credit (429). Try again shortly.`;
  if (status === 400) return `${provider} rejected the request (400): ${redact(detail(x)).slice(0, 200)}`;
  if (status && status >= 500) return `${provider} had an error (${status}). Retry in a moment.`;
  if (x.code === 'ECONNREFUSED' || x.code === 'ENOTFOUND' || x.code === 'ETIMEDOUT') return `Couldn't reach ${provider.toLowerCase()} (${x.code}).`;
  return redact(detail(x)).slice(0, 300) || 'Something went wrong talking to the model.';
}

const detail = (x: ProviderErr) => x.error?.error?.message ?? x.message ?? '';

/** fields safe to log (never raw provider bodies) */
export const logFields = (e: unknown) => {
  const x = (e ?? {}) as ProviderErr & { request_id?: string; headers?: Record<string, string> };
  return { status: x.status, code: x.code, type: x.error?.error?.type, requestId: x.request_id };
};
