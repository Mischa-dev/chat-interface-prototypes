/** Persist a reactive snapshot to localStorage: debounced, but never postponed past `maxWait`,
 *  and flushed immediately when the page is hidden or closed (so the last edit is never lost). */
export function persist(key: string, snap: () => unknown, delay = 300, maxWait = 1500) {
  if (typeof window === 'undefined') return;
  let t = 0, first = 0, dirty = false, latest: unknown;
  const flush = () => {
    if (!dirty) return;
    clearTimeout(t); t = 0; first = 0;
    try { localStorage.setItem(key, JSON.stringify(latest)); dirty = false; } catch (e) { console.warn(`nook: could not save ${key}`, e); }
  };
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  $effect.root(() => {
    $effect(() => {
      latest = snap();
      dirty = true;
      const now = Date.now();
      if (!first) first = now;
      clearTimeout(t);
      t = window.setTimeout(flush, Math.max(0, Math.min(delay, first + maxWait - now)));
    });
  });
}
