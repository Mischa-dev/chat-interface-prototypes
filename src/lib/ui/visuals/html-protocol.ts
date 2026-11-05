export const HTML_MAX_BYTES = 100_000;
export const STATE_MAX_BYTES = 8192;
export const HTML_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; child-src 'none'; form-action 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; manifest-src 'none'";
export function validState(value: unknown, depth = 0): boolean {
  if (depth > 12) return false;
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.length <= 256 && value.every(v => validState(v, depth + 1));
  if (typeof value !== 'object' || !value || Object.getPrototypeOf(value) !== Object.prototype) return false;
  return Object.entries(value).length <= 256 && Object.entries(value).every(([k, v]) => !['__proto__', 'constructor', 'prototype'].includes(k) && validState(v, depth + 1));
}
export function boundedState(value: unknown): boolean {
  try {
    // Stop traversal early on huge/shared/cyclic objects before recursive validation.
    let budget = STATE_MAX_BYTES;
    const seen = new WeakSet<object>();
    const encoded = JSON.stringify(value, (_key, v) => {
      if (v && typeof v === 'object') { if (seen.has(v)) throw new Error(); seen.add(v); }
      budget -= typeof v === 'string' ? v.length + 2 : 1;
      if (budget < 0) throw new Error();
      return v;
    });
    return typeof encoded === 'string' && new TextEncoder().encode(encoded).length <= STATE_MAX_BYTES && validState(value);
  } catch { return false; }
}
export function parseHtmlMessage(value: unknown, nonce: string): { type: 'resize'; height: number } | { type: 'save'; state: unknown } | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (Object.keys(v).length !== 3 || v.nonce !== nonce) return null;
  if (v.type === 'resize' && typeof v.height === 'number' && Number.isFinite(v.height) && v.height >= 120 && v.height <= 800) return { type: 'resize', height: Math.round(v.height) };
  if (v.type === 'save' && boundedState(v.state)) return { type: 'save', state: v.state };
  return null;
}
/** Bootstrap precedes model code. Only this iframe receives the transferred port and nonce. */
export function htmlDocument(source: string): string {
  if (new TextEncoder().encode(source).length > HTML_MAX_BYTES) throw new Error('HTML exceeds 100 KB');
  const bootstrap = `(()=>{let port,nonce;const listeners=[];const send=(type,value)=>{if(port)port.postMessage({nonce,type,...value})};Object.defineProperty(window,'nook',{value:Object.freeze({resize:height=>send('resize',{height}),saveState:state=>send('save',{state}),onState:fn=>{if(typeof fn==='function')listeners.push(fn)}})});const init=e=>{if(e.source!==parent||e.data?.type!=='nook-init'||typeof e.data.nonce!=='string'||e.ports.length!==1)return;removeEventListener('message',init);port=e.ports[0];nonce=e.data.nonce;port.onmessage=m=>{if(m.data?.nonce===nonce&&m.data.type==='state')for(const fn of listeners)fn(m.data.state)};port.start()};addEventListener('message',init)})();`;
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${HTML_CSP}"><meta name="referrer" content="no-referrer"><style>body{margin:12px;font:14px system-ui;background:#171321;color:#eee}button,input,select{font:inherit}*{box-sizing:border-box}</style><script>${bootstrap}</script></head><body>${source}</body></html>`;
}
