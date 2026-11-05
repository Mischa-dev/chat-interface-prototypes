/* Procedural pixel-critter avatars (12×12, mirrored), cached as data URLs.
 * Real profiles can use uploaded images instead (AvatarSpec.kind = 'image'). */
import { rng } from './util';

const cache = new Map<string, string>();

export function pixelAvatar(seed: number, hue: number): string {
  const key = `${seed}:${hue}`;
  const hit = cache.get(key);
  if (hit) return hit;
  if (typeof document === 'undefined') return '';
  const r = rng(seed * 7919 + 13);
  const N = 12;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d')!;
  const hsl = (h: number, s: number, l: number) => `hsl(${h} ${s}% ${l}%)`;
  // background: two-tone dithered
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    g.fillStyle = (x + y) % 2 === 0 && y > N / 2 ? hsl(hue + 30, 45, 26) : hsl(hue + 30, 40, 22);
    g.fillRect(x, y, 1, 1);
  }
  // body mask: symmetric blob
  const body = hsl(hue, 70, 62), shade = hsl(hue, 60, 48), light = hsl(hue, 85, 78);
  const mask: boolean[][] = [];
  for (let y = 0; y < N; y++) {
    mask[y] = [];
    for (let x = 0; x < N / 2; x++) {
      const dx = (N / 2 - x - 0.5) / (N / 2), dy = (y - N * 0.58) / (N * 0.5);
      const d = Math.hypot(dx * 1.05, dy * (y < N * 0.58 ? 1.1 : 0.8));
      mask[y][x] = d < 0.82 + (r() - 0.5) * 0.3 && y > 1;
    }
  }
  // ears / antennae
  const ear = Math.floor(r() * 3);
  if (ear === 1) { mask[1][3] = mask[2][3] = mask[2][4] = true; }
  if (ear === 2) { mask[0][4] = mask[1][4] = true; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N / 2; x++) {
    if (!mask[y][x]) continue;
    const col = y > N * 0.78 ? shade : (x < 3 && y < N * 0.55 ? light : body);
    g.fillStyle = col;
    g.fillRect(x, y, 1, 1); g.fillRect(N - 1 - x, y, 1, 1);
  }
  // face
  const ey = 5 + Math.floor(r() * 2), ex = 3 + Math.floor(r() * 2);
  g.fillStyle = '#16121f';
  g.fillRect(ex, ey, 1, r() < 0.5 ? 2 : 1); g.fillRect(N - 1 - ex, ey, 1, r() < 0.5 ? 2 : 1);
  g.fillStyle = '#ffffff';
  g.fillRect(ex, ey, 1, 1); g.fillRect(N - 1 - ex, ey, 1, 1);
  g.fillStyle = '#16121f';
  g.fillRect(ex, ey + 1, 1, 1); g.fillRect(N - 1 - ex, ey + 1, 1, 1);
  if (r() < 0.6) { g.fillStyle = hsl(hue + 340, 80, 72); g.fillRect(ex - 1, ey + 2, 1, 1); g.fillRect(N - ex, ey + 2, 1, 1); }
  g.fillStyle = shade; g.fillRect(5, ey + 3, 2, 1);
  const url = c.toDataURL();
  cache.set(key, url);
  return url;
}
