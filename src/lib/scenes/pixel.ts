/* Tiny pixel-art toolkit: palette parsing, ordered dithering, value noise,
 * ridges and pine trees, all written into an ImageData-backed layer. */
import { rng } from '../core/util';

export type RGBA = [number, number, number, number];
export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
export const bayer = (x: number, y: number) => BAYER[(y & 3) * 4 + (x & 3)];

export function rgb(hex: string, a = 255): RGBA {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
}
export const css = (c: RGBA, a?: number) => `rgba(${c[0]},${c[1]},${c[2]},${a ?? c[3] / 255})`;
export const mix = (a: RGBA, b: RGBA, t: number): RGBA => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t].map(Math.round) as RGBA;

/** Mutable pixel layer. Draw with set/fill, then `commit()` to a canvas. */
export class Layer {
  canvas: HTMLCanvasElement;
  img: ImageData;
  d: Uint8ClampedArray;
  constructor(public w: number, public h: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = w; this.canvas.height = h;
    this.img = new ImageData(w, h);
    this.d = this.img.data;
  }
  set(x: number, y: number, c: RGBA) {
    x |= 0; y |= 0;
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = (y * this.w + x) * 4;
    if (c[3] >= 255) { this.d[i] = c[0]; this.d[i + 1] = c[1]; this.d[i + 2] = c[2]; this.d[i + 3] = 255; return; }
    const a = c[3] / 255, ia = 1 - a;
    this.d[i] = c[0] * a + this.d[i] * ia; this.d[i + 1] = c[1] * a + this.d[i + 1] * ia; this.d[i + 2] = c[2] * a + this.d[i + 2] * ia;
    this.d[i + 3] = Math.min(255, this.d[i + 3] + c[3]);
  }
  get(x: number, y: number): RGBA {
    const i = ((y | 0) * this.w + (x | 0)) * 4;
    return [this.d[i], this.d[i + 1], this.d[i + 2], this.d[i + 3]];
  }
  rect(x: number, y: number, w: number, h: number, c: RGBA) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); }
  /** Vertical banded gradient through palette stops with ordered dithering between bands. */
  vgrad(y0: number, y1: number, raw: RGBA[], x0 = 0, x1 = this.w) {
    // insert midpoints so each dithered step is a small, quiet change
    const stops: RGBA[] = [];
    raw.forEach((c, i) => { stops.push(c); if (i < raw.length - 1) stops.push(mix(c, raw[i + 1], 0.5)); });
    const span = Math.max(1, y1 - y0);
    for (let y = y0; y < y1; y++) {
      const p = ((y - y0) / span) * (stops.length - 1);
      const i = Math.min(stops.length - 2, Math.floor(p));
      const f = Math.min(1, Math.max(0, (p - i - 0.5) / 0.3 + 0.5));
      for (let x = x0; x < x1; x++) this.set(x, y, f > bayer(x, y) ? stops[i + 1] : stops[i]);
    }
  }
  /** Filled disc with optional dithered halo. */
  disc(cx: number, cy: number, r: number, c: RGBA, halo?: { r: number; c: RGBA; strength?: number }) {
    if (halo) {
      for (let y = Math.floor(cy - halo.r); y <= cy + halo.r; y++)
        for (let x = Math.floor(cx - halo.r); x <= cx + halo.r; x++) {
          const d = Math.hypot(x - cx, y - cy);
          if (d > halo.r || d < r) continue;
          const f = (1 - (d - r) / (halo.r - r)) * (halo.strength ?? 0.6);
          if (f > bayer(x, y)) this.set(x, y, halo.c);
        }
    }
    for (let y = Math.floor(cy - r); y <= cy + r; y++)
      for (let x = Math.floor(cx - r); x <= cx + r; x++) if (Math.hypot(x - cx + 0.5, y - cy + 0.5) <= r) this.set(x, y, c);
  }
  commit() { this.canvas.getContext('2d')!.putImageData(this.img, 0, 0); return this.canvas; }
}

/** 1D value noise with smooth interpolation + fbm. */
export function noise1(seed: number, n = 256) {
  const r = rng(seed);
  const lat = Array.from({ length: n }, () => r());
  const at = (x: number) => {
    const i = Math.floor(x), f = x - i;
    const a = lat[((i % n) + n) % n], b = lat[(((i + 1) % n) + n) % n];
    const s = f * f * (3 - 2 * f);
    return a + (b - a) * s;
  };
  return (x: number, oct = 4) => {
    let v = 0, amp = 0.5, fr = 1, tot = 0;
    for (let o = 0; o < oct; o++) { v += at(x * fr + o * 17.3) * amp; tot += amp; amp *= 0.5; fr *= 2.03; }
    return v / tot;
  };
}

/** Mountain ridge: fills from the noise line down to `bottom`. Returns the height map. */
export function ridge(L: Layer, o: { seed: number; base: number; amp: number; freq: number; color: RGBA; edge?: RGBA; snow?: { c: RGBA; above: number; shade?: RGBA }; bottom?: number; oct?: number; shade?: RGBA; peak?: boolean }) {
  const nz = noise1(o.seed);
  const tops: number[] = [];
  for (let x = 0; x < L.w; x++) {
    let v = nz(x * o.freq, o.oct ?? 5);
    if (o.peak) v = Math.pow(1 - Math.abs(2 * nz(x * o.freq * 0.7 + 50, 3) - 1), 1.6) * 0.75 + v * 0.35;
    const top = Math.round(o.base - v * o.amp);
    tops.push(top);
  }
  for (let x = 0; x < L.w; x++) {
    const top = tops[x];
    const slope = (tops[x + 1] ?? top) - (tops[x - 1] ?? top);
    for (let y = top; y < (o.bottom ?? L.h); y++) {
      let c = o.color;
      // dithered shading on one face of each slope gives a lit/unlit look
      if (o.shade && slope > 0 && y - top < 2 + slope * 2 && bayer(x, y) < 0.5) c = o.shade;
      if (o.snow && y < o.snow.above + Math.sin(x * 0.7) * 2 + (bayer(x, y) - 0.5) * 3) c = slope > 1 && o.snow.shade ? o.snow.shade : o.snow.c;
      L.set(x, y, c);
    }
    if (o.edge) L.set(x, top, o.edge);
  }
  return tops;
}

/** A tiered pixel pine. `snow` lightens the upper-left edge of each tier. */
export function pine(L: Layer, cx: number, baseY: number, h: number, c: RGBA, o: { snow?: RGBA; light?: RGBA; trunk?: RGBA } = {}) {
  const tiers = h > 18 ? 4 : h > 10 ? 3 : 2;
  const trunkH = Math.max(1, Math.round(h * 0.12));
  const top = baseY - h;
  const canopyH = h - trunkH;
  const tierH = canopyH / tiers;
  const maxW = Math.max(2, h * 0.36);
  for (let y = 0; y < canopyH; y++) {
    const t = Math.floor(y / tierH);
    const inTier = (y - t * tierH) / tierH;
    const hw = Math.round(0.5 + (0.35 + 0.65 * ((t + inTier) / tiers)) * maxW * (0.45 + 0.55 * inTier));
    for (let x = -hw; x <= hw; x++) {
      let col = c;
      if (o.snow && inTier < 0.45 && x < 0 && x > -hw + (y % 2)) col = o.snow;
      else if (o.light && x === -hw) col = o.light;
      L.set(cx + x, top + y, col);
    }
  }
  L.rect(cx - (h > 16 ? 1 : 0), baseY - trunkH, h > 16 ? 2 : 1, trunkH, o.trunk ?? c);
}

/** Puffy pixel cloud made of overlapping discs. */
export function cloud(L: Layer, x: number, y: number, w: number, c: RGBA, shade: RGBA, seed: number) {
  const r = rng(seed);
  const n = Math.max(3, Math.round(w / 6));
  for (let i = 0; i < n; i++) {
    const cx = x + (i / (n - 1)) * w;
    const rad = 3 + r() * (w / 6) * (1 - Math.abs(i / (n - 1) - 0.5));
    L.disc(cx, y - rad * 0.5, rad, c);
  }
  for (let i = 0; i <= w; i++) L.set(x + i, Math.round(y + 1), shade);
}
