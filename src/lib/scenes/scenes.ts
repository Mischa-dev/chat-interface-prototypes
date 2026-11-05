/* Built-in animated scenes. Pixel scenes render at a tiny resolution and are
 * upscaled with `image-rendering: pixelated`; smooth scenes render tinier still
 * and let the browser's bilinear upscale do the blurring for free. */
import { rng } from '../core/util';
import { Layer, rgb, css, mix, ridge, pine, cloud, bayer, type RGBA } from './pixel';

export interface SceneCtx { ctx: CanvasRenderingContext2D; w: number; h: number; seed: number }
export interface SceneRun { frame(t: number): void }
export interface SceneDef {
  id: string;
  name: string;
  blurb: string;
  kind: 'pixel' | 'smooth' | 'none';
  /** native scene brightness: lets the theme pick a matching mode */
  tone: 'dark' | 'light';
  /** suggested accent per scene ("match scene" colour mode) */
  accent: string;
  /** solid colour shown before the first frame / behind transparent scenes */
  base: string;
  fps: number;
  setup(c: SceneCtx): SceneRun;
}

const P = (...hex: string[]) => hex.map((h) => rgb(h));
const wob = (t: number, s: number) => Math.sin(t * s);

/* ------------------------------------------------------------ Dusk Grove */
const dusk: SceneDef = {
  id: 'dusk', name: 'Dusk Grove', blurb: 'Fireflies over a violet valley', kind: 'pixel', tone: 'dark',
  accent: '#f4a259', base: '#2a1f45', fps: 20,
  setup({ ctx, w, h, seed }) {
    const r = rng(seed);
    const back = new Layer(w, h), front = new Layer(w, h);
    back.vgrad(0, Math.round(h * 0.78), P('#1b1736', '#2a2050', '#46295f', '#6f3466', '#a4475f', '#d9695a', '#f2955c', '#f8c27a'));
    const sun = { x: Math.round(w * 0.66), y: Math.round(h * 0.47), r: Math.max(6, Math.round(h * 0.075)) };
    back.disc(sun.x, sun.y, sun.r * 1.9, rgb('#f6a86a', 70));
    back.disc(sun.x, sun.y, sun.r * 1.35, rgb('#f9b978', 90));
    back.disc(sun.x, sun.y, sun.r, rgb('#ffe2a1'));
    // sun bands (classic synth-sun stripes)
    for (let i = 0; i < 3; i++) back.rect(sun.x - sun.r, sun.y + Math.round(sun.r * 0.3) + i * 3, sun.r * 2 + 1, 1 + (i > 1 ? 1 : 0), rgb('#f6b170'));
    ridge(front, { seed: seed + 1, base: h * 0.62, amp: h * 0.2, freq: 0.018, color: rgb('#7a3e6c'), edge: rgb('#a3566f'), shade: rgb('#6a3562') });
    ridge(front, { seed: seed + 2, base: h * 0.72, amp: h * 0.16, freq: 0.026, color: rgb('#4c2a5c'), edge: rgb('#6a3a68'), shade: rgb('#41244f') });
    ridge(front, { seed: seed + 3, base: h * 0.82, amp: h * 0.08, freq: 0.04, color: rgb('#2c1b3f') });
    // forest band with pines of varying height
    const forest = rgb('#170f27'), light = rgb('#2a1a3d');
    for (let x = -4; x < w + 4; x += 3 + Math.floor(r() * 4)) pine(front, x, Math.round(h * 0.86 + r() * 3), Math.round(h * (0.07 + r() * 0.07)), rgb('#22163a'), { light: rgb('#2e1f48') });
    for (let x = -4; x < w + 4; x += 2 + Math.floor(r() * 4)) pine(front, x, Math.round(h * 0.92 + r() * 3), Math.round(h * (0.08 + r() * 0.08)), forest, { light });
    front.rect(0, Math.round(h * 0.92), w, h, forest);
    for (let x = 0; x < w; x += 9 + Math.floor(r() * 16)) pine(front, x, h + 2, Math.round(h * (0.14 + r() * 0.1)), rgb('#0e0a1a'));
    back.commit(); front.commit();

    const flies = Array.from({ length: Math.round(w / 14) }, () => ({ x: r() * w, y: h * (0.62 + r() * 0.36), p: r() * 6.28, s: 0.4 + r() * 0.8 }));
    const streaks = Array.from({ length: 5 }, (_, i) => ({ x: r() * w, y: h * (0.12 + i * 0.07), l: 14 + r() * 30, v: 0.6 + r() * 1.2 }));
    const birds = { x: -20, y: h * 0.3, next: 6 };
    return {
      frame(t) {
        ctx.drawImage(back.canvas, 0, 0);
        for (const s of streaks) {
          const x = Math.round(((s.x + t * s.v) % (w + s.l)) - s.l);
          ctx.fillStyle = 'rgba(255,170,150,0.28)';
          ctx.fillRect(x, Math.round(s.y), Math.round(s.l), 1);
          ctx.fillRect(x + 4, Math.round(s.y) + 1, Math.round(s.l * 0.6), 1);
        }
        // a small flock every so often
        if (t > birds.next) {
          birds.x = ((t - birds.next) * 9) - 12;
          if (birds.x > w + 12) { birds.next = t + 25 + r() * 30; birds.y = h * (0.18 + r() * 0.2); }
          ctx.fillStyle = 'rgba(40,20,50,0.75)';
          for (let i = 0; i < 3; i++) {
            const bx = Math.round(birds.x - i * 6), by = Math.round(birds.y + i * 2 + (Math.sin(t * 6 + i) > 0 ? 0 : 1));
            ctx.fillRect(bx - 1, by - 1, 1, 1); ctx.fillRect(bx, by, 1, 1); ctx.fillRect(bx + 1, by - 1, 1, 1);
          }
        }
        ctx.drawImage(front.canvas, 0, 0);
        for (const f of flies) {
          const x = Math.round(f.x + Math.sin(t * 0.3 * f.s + f.p) * 8);
          const y = Math.round(f.y + Math.cos(t * 0.23 * f.s + f.p * 2) * 4);
          const glow = (Math.sin(t * 1.6 * f.s + f.p) + 1) / 2;
          if (glow < 0.25) continue;
          ctx.fillStyle = `rgba(255,224,140,${0.22 * glow})`;
          ctx.fillRect(x - 1, y, 3, 1); ctx.fillRect(x, y - 1, 1, 3);
          ctx.fillStyle = `rgba(255,240,170,${0.55 + 0.45 * glow})`;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    };
  }
};

/* ------------------------------------------------------------- Rain Lake */
const rain: SceneDef = {
  id: 'rain', name: 'Rain Lake', blurb: 'A lit cabin across a rainy lake', kind: 'pixel', tone: 'dark',
  accent: '#8fb4ff', base: '#121a2c', fps: 24,
  setup({ ctx, w, h, seed }) {
    const r = rng(seed);
    const horizon = Math.round(h * 0.6);
    const back = new Layer(w, h), front = new Layer(w, h);
    back.vgrad(0, horizon, P('#090d1a', '#0f1628', '#16203a', '#1f2c4a', '#2a3a5c'));
    const moon = { x: Math.round(w * 0.22), y: Math.round(h * 0.2), r: Math.max(4, Math.round(h * 0.05)) };
    back.disc(moon.x, moon.y, moon.r, rgb('#d9e2f2'), { r: moon.r * 3.2, c: rgb('#3a4d72'), strength: 0.7 });
    back.disc(moon.x + 2, moon.y - 1, moon.r - 1, rgb('#eef3fb'));
    // water: darker mirrored sky
    back.vgrad(horizon, h, P('#1c2844', '#141d33', '#0d1426', '#0a0f1d'));
    ridge(front, { seed: seed + 5, base: horizon - 2, amp: h * 0.2, freq: 0.02, color: rgb('#1a2540'), edge: rgb('#24324f'), bottom: horizon });
    ridge(front, { seed: seed + 6, base: horizon, amp: h * 0.08, freq: 0.05, color: rgb('#111a2e'), bottom: horizon + 1 });
    for (let x = 0; x < w; x += 2 + Math.floor(r() * 4)) pine(front, x, horizon + 1, Math.round(h * (0.04 + r() * 0.07)), rgb('#0b1222'));
    // cabin with warm window, on the far shore
    const cx = Math.round(w * 0.7), cy = horizon;
    front.rect(cx, cy - 7, 12, 7, rgb('#0b1020'));
    for (let i = 0; i < 8; i++) front.rect(cx - 1 + i, cy - 8 - i * 0.6, 14 - i * 2, 1, rgb('#0b1020'));
    front.rect(cx + 3, cy - 5, 2, 2, rgb('#ffc56e'));
    front.rect(cx + 8, cy - 5, 2, 2, rgb('#ffb04e'));
    front.rect(cx + 14, cy - 12, 1, 4, rgb('#0b1020'));
    front.commit(); back.commit();

    const drops = Array.from({ length: Math.round((w * h) / 260) }, () => ({ x: r() * w, y: r() * h, v: 70 + r() * 60, l: 2 + Math.round(r() * 3) }));
    const rings: { x: number; y: number; t: number }[] = [];
    let last = 0;
    return {
      frame(t) {
        const dt = Math.min(0.1, t - last); last = t;
        ctx.drawImage(back.canvas, 0, 0);
        // shimmering moon + window reflections
        for (let y = horizon + 2; y < h; y += 2) {
          const k = (y - horizon) / (h - horizon);
          const wv = Math.round(Math.sin(y * 0.9 + t * 2.2) * (1 + k * 3));
          const len = Math.round((4 + k * 10) * (0.6 + 0.4 * Math.sin(y * 1.7 + t * 3)));
          ctx.fillStyle = `rgba(220,230,250,${0.35 * (1 - k * 0.6)})`;
          ctx.fillRect(moon.x - len / 2 + wv, y, len, 1);
          if (y < horizon + h * 0.22 && (y & 3) === 0) {
            ctx.fillStyle = `rgba(255,190,100,${0.4 * (1 - k)})`;
            ctx.fillRect(cx + 3 + wv, y, 2 + (y % 3), 1);
          }
        }
        ctx.drawImage(front.canvas, 0, 0);
        ctx.fillStyle = 'rgba(160,185,230,0.38)';
        for (const d of drops) {
          d.y += d.v * dt; d.x -= d.v * dt * 0.18;
          if (d.y > h) {
            if (d.x > 0 && rings.length < 40 && r() < 0.5) rings.push({ x: d.x, y: horizon + 2 + r() * (h - horizon - 2), t });
            d.y = -4; d.x = r() * (w + 20);
          }
          if (d.x < -2) d.x += w + 4;
          const x = Math.round(d.x), y = Math.round(d.y);
          ctx.fillRect(x, y, 1, d.l);
        }
        for (let i = rings.length - 1; i >= 0; i--) {
          const g = rings[i], age = t - g.t;
          if (age > 0.7) { rings.splice(i, 1); continue; }
          const rad = Math.round(1 + age * 5);
          ctx.fillStyle = `rgba(170,195,235,${0.45 * (1 - age / 0.7)})`;
          ctx.fillRect(Math.round(g.x - rad), Math.round(g.y), 1, 1);
          ctx.fillRect(Math.round(g.x + rad), Math.round(g.y), 1, 1);
        }
      }
    };
  }
};

/* ---------------------------------------------------------- Aurora Peaks */
const aurora: SceneDef = {
  id: 'aurora', name: 'Aurora Peaks', blurb: 'Northern lights over snowy pines', kind: 'pixel', tone: 'dark',
  accent: '#6ff0b8', base: '#07122a', fps: 20,
  setup({ ctx, w, h, seed }) {
    const r = rng(seed);
    const back = new Layer(w, h), front = new Layer(w, h);
    back.vgrad(0, h, P('#040816', '#081127', '#0c1a36', '#122544', '#1a3352'));
    const stars = Array.from({ length: Math.round(w * h / 160) }, () => ({ x: Math.floor(r() * w), y: Math.floor(r() * h * 0.6), p: r() * 6.28, b: r() }));
    for (const s of stars) if (s.b > 0.85) back.set(s.x, s.y, rgb('#9fb3d9', 160));
    ridge(front, { seed: seed + 11, base: h * 0.7, amp: h * 0.42, freq: 0.012, peak: true, color: rgb('#1d3456'), snow: { c: rgb('#d5e2f4'), shade: rgb('#9fb4d4'), above: h * 0.42 }, shade: rgb('#172c4a') });
    ridge(front, { seed: seed + 12, base: h * 0.8, amp: h * 0.24, freq: 0.02, peak: true, color: rgb('#132640'), snow: { c: rgb('#a9bedc'), shade: rgb('#7f97bb'), above: h * 0.64 }, shade: rgb('#0f2038') });
    front.rect(0, Math.round(h * 0.88), w, h, rgb('#dbe6f5'));
    for (let x = 0; x < w; x++) if (bayer(x, 0) > 0.6) front.set(x, Math.round(h * 0.88) - 1, rgb('#c3d2e8'));
    for (let x = -3; x < w + 3; x += 4 + Math.floor(r() * 7)) pine(front, x, Math.round(h * 0.9 + r() * 4), Math.round(h * (0.08 + r() * 0.14)), rgb('#0d1d2e'), { snow: r() < 0.45 ? rgb('#8fa6c4') : undefined, light: rgb('#16283e'), trunk: rgb('#1a1612') });
    back.commit(); front.commit();

    const flakes = Array.from({ length: Math.round(w / 5) }, () => ({ x: r() * w, y: r() * h, v: 4 + r() * 8, p: r() * 6.28 }));
    let last = 0;
    return {
      frame(t) {
        const dt = Math.min(0.1, t - last); last = t;
        ctx.drawImage(back.canvas, 0, 0);
        for (const s of stars) {
          if (s.b > 0.85) continue;
          const tw = (Math.sin(t * (0.8 + s.b) + s.p) + 1) / 2;
          if (tw < 0.55) continue;
          ctx.fillStyle = `rgba(210,225,255,${(tw - 0.5) * 1.6})`;
          ctx.fillRect(s.x, s.y, 1, 1);
        }
        // two aurora ribbons: vertical dithered curtains along a moving sine path
        for (let k = 0; k < 2; k++) {
          const base = h * (0.16 + k * 0.1);
          for (let x = 0; x < w; x++) {
            const y = base + Math.sin(x * 0.03 + t * 0.12 + k * 2) * h * 0.06 + Math.sin(x * 0.011 - t * 0.06 + k) * h * 0.05;
            const strength = 0.5 + 0.5 * Math.sin(x * 0.05 - t * 0.25 + k * 3);
            const len = Math.round(h * (0.08 + 0.1 * strength));
            for (let j = 0; j < len; j += 1) {
              const f = 1 - j / len;
              if (f * strength * 0.75 < bayer(x, j)) continue;
              const c = j < 2 ? 'rgba(170,255,210,0.34)' : k ? 'rgba(80,200,220,0.16)' : 'rgba(90,240,160,0.2)';
              ctx.fillStyle = c;
              ctx.fillRect(x, Math.round(y + j), 1, 1);
            }
          }
        }
        ctx.drawImage(front.canvas, 0, 0);
        ctx.fillStyle = 'rgba(235,242,255,0.85)';
        for (const f of flakes) {
          f.y += f.v * dt; f.x += Math.sin(t * 0.8 + f.p) * 0.12;
          if (f.y > h) { f.y = -2; f.x = r() * w; }
          ctx.fillRect(Math.round(f.x), Math.round(f.y), 1, 1);
        }
      }
    };
  }
};

/* --------------------------------------------------------- Sakura Meadow */
const sakura: SceneDef = {
  id: 'sakura', name: 'Sakura Meadow', blurb: 'Petals drifting on a spring afternoon', kind: 'pixel', tone: 'light',
  accent: '#e0628c', base: '#cfe7f3', fps: 20,
  setup({ ctx, w, h, seed }) {
    const r = rng(seed);
    const back = new Layer(w, h), front = new Layer(w, h);
    back.vgrad(0, Math.round(h * 0.8), P('#8ec9ea', '#a5d5ee', '#bfe1f2', '#d8ecf4', '#efeef2'));
    ridge(front, { seed: seed + 21, base: h * 0.64, amp: h * 0.12, freq: 0.02, color: rgb('#a8cfc0'), edge: rgb('#bcdccf') });
    ridge(front, { seed: seed + 22, base: h * 0.76, amp: h * 0.08, freq: 0.028, color: rgb('#86bf8f'), edge: rgb('#9fd0a2'), shade: rgb('#7ab485') });
    ridge(front, { seed: seed + 23, base: h * 0.88, amp: h * 0.05, freq: 0.04, color: rgb('#69a873'), edge: rgb('#84bd84') });
    // grass tufts
    for (let x = 0; x < w; x += 1 + Math.floor(r() * 3)) {
      const y = Math.round(h * 0.9 + r() * h * 0.1);
      front.set(x, y, rgb('#4f8f5d')); front.set(x, y - 1, rgb('#5e9d68'));
      if (r() < 0.06) { front.set(x, y - 2, rgb('#fff6fa')); front.set(x + 1, y - 2, rgb('#ffd6e4')); }
    }
    // sakura tree on the right: trunk with two limbs, one connected canopy, light from top-left
    const tx = Math.round(w * 0.8), ty = Math.round(h * 0.86), th = Math.round(h * 0.4);
    const bark = rgb('#5d4037'), barkL = rgb('#7b5a4a');
    for (let i = 0; i < th * 0.7; i++) {
      const x = tx + Math.round(Math.sin(i * 0.05) * 1.5);
      const wd = i < th * 0.15 ? 4 : 3;
      front.rect(x - 1, ty - i, wd, 1, bark);
      if (i % 7 === 3) front.set(x - 1, ty - i, barkL);
    }
    for (let i = 0; i < th * 0.35; i++) { front.rect(tx - 1 - Math.round(i * 0.9), ty - th * 0.5 - i * 0.7, 2, 1, bark); front.rect(tx + 1 + Math.round(i * 0.8), ty - th * 0.55 - i * 0.75, 2, 1, bark); }
    const cx0 = tx, cy0 = ty - th * 0.9, rx = th * 0.62, ry = th * 0.32;
    const masses = [[-0.55, 0.15, 0.55], [0.55, 0.2, 0.55], [-0.15, -0.35, 0.6], [0.3, -0.3, 0.55], [0, 0.25, 0.65], [-0.8, 0.45, 0.35], [0.85, 0.5, 0.35]];
    const blob = (dx: number, dy: number, c: RGBA, sc = 1) => { for (const [mx, my, ms] of masses) front.disc(cx0 + mx * rx + dx, cy0 + my * ry * 1.6 + dy, ms * ry * 1.25 * sc, c); };
    blob(1, 2, rgb('#c97892'));           // shadow underside
    blob(0, 0, rgb('#eea2b8'), 0.96);     // body
    for (const [mx, my, ms] of masses) if (my < 0.3) front.disc(cx0 + mx * rx - ms * ry * 0.35, cy0 + my * ry * 1.6 - ms * ry * 0.45, ms * ry * 0.75, rgb('#f6b8ca'));
    for (let i = 0; i < 40; i++) front.set(cx0 + (r() - 0.5) * rx * 2, cy0 + (r() - 0.5) * ry * 2, rgb(r() < 0.5 ? '#fff3f6' : '#d9879f'));
    for (let i = -th * 0.5; i < th * 0.5; i++) if (bayer(i, 0) < 0.5) front.set(tx + i, ty + 1, rgb('#5f9a69'));
    // fallen petals on the grass
    for (let i = 0; i < w / 4; i++) front.set(tx + (r() - 0.5) * th * 1.6, ty + 1 + r() * (h - ty), rgb(r() < 0.5 ? '#f4a9bf' : '#ffd6e2'));
    front.commit(); back.commit();

    const clouds = Array.from({ length: Math.max(3, Math.round(w / 90)) }, (_, i) => {
      const cw = 22 + Math.round(r() * 26);
      const L = new Layer(cw + 16, 24);
      cloud(L, 6, 18, cw, rgb('#ffffff'), rgb('#dfeef7'), seed + i);
      L.commit();
      return { c: L.canvas, x: r() * w, y: h * (0.06 + r() * 0.3), v: 1 + r() * 2, w: cw + 16 };
    });
    const petals = Array.from({ length: Math.round(w / 9) }, () => ({ x: r() * w, y: r() * h, v: 6 + r() * 8, p: r() * 6.28, c: r() < 0.5 ? '#f4a9bf' : '#ffd1df' }));
    let last = 0;
    return {
      frame(t) {
        const dt = Math.min(0.1, t - last); last = t;
        ctx.drawImage(back.canvas, 0, 0);
        for (const c of clouds) ctx.drawImage(c.c, Math.round(((c.x + t * c.v) % (w + c.w)) - c.w), Math.round(c.y));
        ctx.drawImage(front.canvas, 0, 0);
        for (const p of petals) {
          p.y += p.v * dt; p.x += (Math.sin(t * 1.2 + p.p) * 6 - 4) * dt;
          if (p.y > h || p.x < -3) { p.y = -3; p.x = r() * (w + 30); }
          ctx.fillStyle = p.c;
          const x = Math.round(p.x), y = Math.round(p.y);
          ctx.fillRect(x, y, 1, 1);
          if (wob(t * 2, 1 + p.p) > 0) ctx.fillRect(x + 1, y, 1, 1); else ctx.fillRect(x, y + 1, 1, 1);
        }
      }
    };
  }
};

/* ------------------------------------------------------------------ Tide */
const tide: SceneDef = {
  id: 'tide', name: 'Low Tide', blurb: 'Sunset sparkle on a slow ocean', kind: 'pixel', tone: 'dark',
  accent: '#ff8f6b', base: '#3a2350', fps: 16,
  setup({ ctx, w, h, seed }) {
    const r = rng(seed);
    const horizon = Math.round(h * 0.56);
    const back = new Layer(w, h);
    back.vgrad(0, horizon, P('#241640', '#3b1f55', '#632b68', '#9c3d6c', '#d65e66', '#f28a5f', '#f9b874'));
    const sun = { x: Math.round(w * 0.38), r: Math.max(8, Math.round(h * 0.13)) };
    back.disc(sun.x, horizon, sun.r, rgb('#ffd98e'), { r: sun.r * 2.2, c: rgb('#ffb877'), strength: 0.5 });
    back.vgrad(horizon, h, P('#3a2453', '#2c1c47', '#22173b', '#1a1230'));
    // distant island
    const ix = Math.round(w * 0.78);
    for (let i = 0; i < 26; i++) back.rect(ix - 13 + i, horizon - Math.round(Math.sin((i / 26) * Math.PI) * 5), 1, Math.round(Math.sin((i / 26) * Math.PI) * 5), rgb('#3a1f4a'));
    back.rect(ix + 3, horizon - 12, 1, 8, rgb('#2c1838'));
    for (let i = -4; i <= 4; i++) back.set(ix + 3 + i, horizon - 12 + Math.abs(i) / 2, rgb('#2c1838'));
    back.commit();
    const streaks = Array.from({ length: 4 }, (_, i) => ({ x: r() * w, y: h * (0.1 + i * 0.07), l: 18 + r() * 40, v: 0.5 + r() }));
    const waves = Array.from({ length: Math.round((h - horizon) / 3) }, (_, i) => ({ y: horizon + 3 + i * 3 + Math.floor(r() * 2), p: r() * 100, v: 1.5 + i * 0.6 }));
    return {
      frame(t) {
        ctx.drawImage(back.canvas, 0, 0);
        for (const s of streaks) {
          ctx.fillStyle = 'rgba(255,190,170,0.32)';
          ctx.fillRect(Math.round(((s.x + t * s.v) % (w + s.l)) - s.l), Math.round(s.y), Math.round(s.l), 1);
        }
        // wave crests: dashed highlight lines drifting
        for (const wv of waves) {
          const k = (wv.y - horizon) / (h - horizon);
          ctx.fillStyle = `rgba(150,110,190,${0.22 + k * 0.2})`;
          const step = Math.round(10 + k * 18);
          const off = Math.round((t * wv.v + wv.p) % step);
          for (let x = -step + off; x < w; x += step) ctx.fillRect(x, wv.y, Math.round(3 + k * 6), 1);
        }
        // sun glitter column
        const tick = Math.floor(t * 2.5);
        for (let y = horizon + 1; y < h; y += 2) {
          const k = (y - horizon) / (h - horizon);
          const spread = sun.r * (0.45 + k * 0.7);
          const n = 1 + Math.round(k * 2);
          for (let i = 0; i < n; i++) {
            const s = Math.sin(y * 12.9898 + i * 78.233 + tick * 3.7) * 43758.5453;
            const f = s - Math.floor(s);
            ctx.fillStyle = f > 0.5 ? 'rgba(255,214,140,0.7)' : 'rgba(255,160,110,0.45)';
            ctx.fillRect(Math.round(sun.x + (f - 0.5) * spread * 2), y, 2 + Math.round(f * 3), 1);
          }
        }
      }
    };
  }
};

/* ------------------------------------------------------------- Ember Camp */
const ember: SceneDef = {
  id: 'ember', name: 'Ember Camp', blurb: 'A campfire under a quiet sky', kind: 'pixel', tone: 'dark',
  accent: '#ffa04d', base: '#0c1018', fps: 14,
  setup({ ctx, w, h, seed }) {
    const r = rng(seed);
    const back = new Layer(w, h), front = new Layer(w, h);
    back.vgrad(0, h, P('#06080f', '#0a0e19', '#0f1524', '#141c2c', '#18202a'));
    for (let i = 0; i < w * h / 220; i++) {
      const x = Math.floor(r() * w), y = Math.floor(r() * h * 0.55);
      back.set(x, y, rgb(r() < 0.2 ? '#ffe8c4' : '#a9b8d6', 60 + Math.floor(r() * 150)));
    }
    // milky band
    for (let x = 0; x < w; x++) for (let y = 0; y < h * 0.5; y++) {
      const d = Math.abs(y - (h * 0.42 - x * 0.35 * (h / w)));
      if (d < h * 0.07 && r() < 0.07 * (1 - d / (h * 0.07))) back.set(x, y, rgb('#c8d2ec', 90));
    }
    const ground = Math.round(h * 0.7);
    ridge(front, { seed: seed + 31, base: ground - 4, amp: h * 0.06, freq: 0.05, color: rgb('#121c17') });
    front.rect(0, ground, w, h, rgb('#162119'));
    for (let x = -4; x < w + 4; x += 2 + Math.floor(r() * 4)) {
      const edge = Math.min(x, w - x) / w; // taller trees at the frame edges
      const hh = Math.round(h * (0.14 + (1 - Math.min(1, edge * 3)) * 0.4 + r() * 0.08));
      pine(front, x, ground + 2, hh, rgb('#070b0a'));
    }
    const fx = Math.round(w * 0.56), fy = ground + Math.round(h * 0.07);
    const moon = { x: Math.round(w * 0.78), y: Math.round(h * 0.16), r: Math.max(3, Math.round(h * 0.035)) };
    back.disc(moon.x, moon.y, moon.r * 2.4, rgb('#1d2740', 120));
    back.disc(moon.x, moon.y, moon.r, rgb('#e8e4d0'));
    back.disc(moon.x + 1.5, moon.y - 1, moon.r, rgb('#0f1524'));
    // logs + stones
    front.rect(fx - 8, fy, 16, 2, rgb('#3a2418')); front.rect(fx - 6, fy - 1, 12, 1, rgb('#5a3624'));
    for (const dx of [-8, -6, 6, 8]) front.rect(fx + dx, fy + 1, 2, 2, rgb('#2a2f36'));
    // tent
    const tx = Math.round(w * 0.32), ty = fy + 1;
    for (let i = 0; i < 12; i++) front.rect(tx - i, ty - 12 + i, i * 2 + 1, 1, i < 2 ? rgb('#3a3348') : rgb('#2a2536'));
    front.rect(tx - 1, ty - 6, 3, 6, rgb('#120f18'));
    back.commit(); front.commit();

    const sparks = Array.from({ length: 22 }, () => ({ x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1 }));
    const respawn = (s: (typeof sparks)[number]) => { s.x = fx + (r() - 0.5) * 6; s.y = fy - 4; s.vx = (r() - 0.5) * 3; s.vy = -(8 + r() * 14); s.life = 0; s.max = 1.2 + r() * 2.2; };
    sparks.forEach((s) => { respawn(s); s.life = r() * s.max; });
    let last = 0;
    return {
      frame(t) {
        const dt = Math.min(0.12, t - last); last = t;
        ctx.drawImage(back.canvas, 0, 0);
        ctx.drawImage(front.canvas, 0, 0);
        // dithered firelight glow on the ground, flickering
        const fl = 0.75 + 0.25 * Math.sin(t * 9) * Math.sin(t * 5.3 + 1);
        const R = Math.round(h * 0.3 * fl);
        for (let y = fy - R; y <= fy + R * 0.5; y++) for (let x = fx - R * 2; x <= fx + R * 2; x++) {
          const d = Math.hypot((x - fx) / 2, y - fy) / R;
          if (d > 1 || (1 - d) * 0.55 < bayer(x, y)) continue;
          ctx.fillStyle = d < 0.45 ? 'rgba(255,150,70,0.16)' : 'rgba(255,130,60,0.09)';
          ctx.fillRect(x, y, 1, 1);
        }
        // flame: stacked rows whose width wobbles
        const rows = Math.max(9, Math.round(h * 0.07));
        for (let i = 0; i < rows; i++) {
          const k = i / rows;
          const wd = Math.max(1, Math.round((1 - k) * rows * 0.5 * (0.8 + 0.4 * Math.sin(t * 13 + i * 1.7))));
          const sx = Math.round(fx + Math.sin(t * 7 + i * 0.8) * k * 2);
          ctx.fillStyle = k < 0.3 ? '#ffe28a' : k < 0.6 ? '#ffa94d' : '#ff6a3d';
          ctx.fillRect(sx - wd, fy - 1 - i, wd * 2, 1);
        }
        for (const s of sparks) {
          s.life += dt; s.x += s.vx * dt + Math.sin(t * 3 + s.max) * 0.1; s.y += s.vy * dt;
          if (s.life > s.max) respawn(s);
          const a = 1 - s.life / s.max;
          ctx.fillStyle = `rgba(255,${150 + Math.round(a * 80)},80,${a})`;
          ctx.fillRect(Math.round(s.x), Math.round(s.y), 1, 1);
        }
      }
    };
  }
};

/* --------------------------------------------------------- Smooth: Drift */
const drift: SceneDef = {
  id: 'drift', name: 'Drift', blurb: 'Soft colour fields, no pixels', kind: 'smooth', tone: 'dark',
  accent: '#a78bfa', base: '#141225', fps: 30,
  setup({ ctx, w, h }) {
    const blobs = [
      { c: '#5b3fd6', x: 0.2, y: 0.3, r: 0.55, s: 0.05 },
      { c: '#d94f8c', x: 0.8, y: 0.25, r: 0.5, s: 0.04 },
      { c: '#2aa5a0', x: 0.6, y: 0.85, r: 0.6, s: 0.03 },
      { c: '#e89a4f', x: 0.15, y: 0.9, r: 0.4, s: 0.06 }
    ];
    return {
      frame(t) {
        ctx.fillStyle = '#141225';
        ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = 'lighter';
        for (const [i, b] of blobs.entries()) {
          const x = (b.x + Math.sin(t * b.s + i) * 0.12) * w, y = (b.y + Math.cos(t * b.s * 1.3 + i * 2) * 0.1) * h;
          const g = ctx.createRadialGradient(x, y, 0, x, y, b.r * Math.max(w, h));
          g.addColorStop(0, b.c + '88'); g.addColorStop(1, b.c + '00');
          ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        }
        ctx.globalCompositeOperation = 'source-over';
      }
    };
  }
};

/* --------------------------------------------------------- Smooth: Dawn */
const dawn: SceneDef = {
  id: 'dawn', name: 'Paper Dawn', blurb: 'Warm light gradients for light mode', kind: 'smooth', tone: 'light',
  accent: '#d9653b', base: '#f4efe8', fps: 30,
  setup({ ctx, w, h }) {
    const blobs = [
      { c: '#ffc9a8', x: 0.15, y: 0.15, r: 0.6, s: 0.04 },
      { c: '#ffe7b0', x: 0.85, y: 0.3, r: 0.55, s: 0.05 },
      { c: '#cfe3ff', x: 0.55, y: 0.95, r: 0.7, s: 0.03 }
    ];
    return {
      frame(t) {
        ctx.fillStyle = '#f6f1ea'; ctx.fillRect(0, 0, w, h);
        for (const [i, b] of blobs.entries()) {
          const x = (b.x + Math.sin(t * b.s + i) * 0.1) * w, y = (b.y + Math.cos(t * b.s + i * 2) * 0.08) * h;
          const g = ctx.createRadialGradient(x, y, 0, x, y, b.r * Math.max(w, h));
          g.addColorStop(0, b.c + 'cc'); g.addColorStop(1, b.c + '00');
          ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
        }
      }
    };
  }
};

const none: SceneDef = {
  id: 'none', name: 'Plain', blurb: 'Just your theme colour', kind: 'none', tone: 'dark',
  accent: '#8b9cff', base: 'transparent', fps: 0,
  setup() { return { frame() {} }; }
};

export const scenes: SceneDef[] = [dusk, rain, aurora, sakura, tide, ember, drift, dawn, none];
export const sceneById = (id: string) => scenes.find((s) => s.id === id) ?? scenes[0];
export { css, mix };
export type { RGBA };
