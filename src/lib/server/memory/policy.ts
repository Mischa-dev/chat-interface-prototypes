import { createHash } from 'node:crypto';
// Conservative, shared by manual writes, tool writes, profile and auto extraction.
export function hasSecret(text: string) {
  return /(?:\b(?:sk|pk|ghp|gho|github_pat|xox[baprs])[-_][a-z0-9_-]{12,}|-----BEGIN .*PRIVATE KEY|\bBearer\s+\S+|\b(?:api[ _-]?key|password|passwd|secret|access[ _-]?token|credential)\s*[:=]\s*\S+|\beyJ[\w-]+\.[\w-]+\.[\w-]+|\b[A-Za-z0-9+/=_-]{36,}\b|\b\d{3}-\d{2}-\d{4}\b)/i.test(text);
}
export const sensitive = (s: string) => /\b(health|diagnos\w*|cancer|diabet\w*|depress\w*|pregnan\w*|medicat\w*|bipolar|autis\w*|adhd|religio\w*|muslim|christian|jewish|politic\w*|democrat|republican|sexual\w*|gay|lesbian|transgender|ethnic\w*|race|disab\w*|hiv|hindu|buddhis\w*)\b/i.test(s);
export const rememberRequest = (s: string) => /\b(?:remember|save (?:this|that)|keep (?:this|that) in mind)\b/i.test(s) && !/\b(?:do not|don't|never|stop)\s+(?:save|remember)\b/i.test(s);
export const words = (s: string) => [...new Set(s.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])];
export const fingerprints = (s: string) => words(s).map(w => createHash('sha256').update(`nook-memory-v1:${w}`).digest('hex'));
export function overlaps(a: string[], b: string[], threshold = 0.72) {
  if (!a.length || !b.length) return false;
  const same = a.filter(x => b.includes(x)).length;
  return same / Math.min(a.length, b.length) >= threshold;
}
export function assertSafe(text: string, explicitlyRequested = false) {
  if (!text.trim() || text.length > 1200) throw new Error('Memory must be 1–1200 characters');
  if (hasSecret(text)) throw new Error('Credentials and key-like text cannot be saved as memory');
  if (sensitive(text) && !explicitlyRequested) throw new Error('Sensitive facts require an explicit request to remember');
}
