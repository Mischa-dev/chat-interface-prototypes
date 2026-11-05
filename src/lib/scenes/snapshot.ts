import { sceneById } from './scenes';
const cache = new Map<string, string>();
/** Render one frame of a scene to a data URL (used for mock "photos" and previews). */
export function snapshot(id: string, seed = 7, w = 96, h = 72, t = 9): string {
  const k = `${id}:${seed}:${w}:${h}:${t}`;
  const hit = cache.get(k);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const s = sceneById(id);
  ctx.fillStyle = s.base === 'transparent' ? '#222' : s.base;
  ctx.fillRect(0, 0, w, h);
  s.setup({ ctx, w, h, seed }).frame(t);
  const url = c.toDataURL();
  cache.set(k, url);
  return url;
}
