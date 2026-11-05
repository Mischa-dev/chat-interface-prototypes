/* Spring physics → easing functions (for Svelte transitions) and CSS `linear()`
 * strings (for CSS transitions), so JS and CSS motion share one feel. */
import { cubicOut } from 'svelte/easing';
import type { TransitionConfig } from 'svelte/transition';

export interface SpringCurve { ease: (t: number) => number; css: string; ms: number }

export function spring(stiffness: number, damping: number, mass = 1): SpringCurve {
  const w0 = Math.sqrt(stiffness / mass);
  const zeta = damping / (2 * Math.sqrt(stiffness * mass));
  // exact step response for under-, critically- and over-damped springs
  const x = (s: number): number => {
    if (zeta < 1) {
      const wd = w0 * Math.sqrt(1 - zeta * zeta);
      return 1 - Math.exp(-zeta * w0 * s) * (Math.cos(wd * s) + ((zeta * w0) / wd) * Math.sin(wd * s));
    }
    if (zeta === 1) return 1 - Math.exp(-w0 * s) * (1 + w0 * s);
    const r = Math.sqrt(zeta * zeta - 1);
    const r1 = -w0 * (zeta - r), r2 = -w0 * (zeta + r);
    return 1 + (r2 * Math.exp(r1 * s) - r1 * Math.exp(r2 * s)) / (r1 - r2);
  };
  // settle = last time the response is more than 0.1% away from rest
  let settle = 0.05;
  for (let t = 0; t < 3; t += 0.002) if (Math.abs(1 - x(t)) > 0.001) settle = t;
  settle = Math.min(1.6, settle + 0.002);
  const ease = (t: number) => (t >= 1 ? 1 : t <= 0 ? 0 : x(t * settle));
  const pts: string[] = [];
  const N = 48;
  for (let i = 0; i <= N; i++) pts.push((i === N ? 1 : ease(i / N)).toFixed(4));
  return { ease, css: `linear(${pts.join(', ')})`, ms: Math.round(settle * 1000) };
}

export const springs = {
  snappy: spring(520, 46),
  bouncy: spring(380, 32),
  gentle: spring(140, 22),
  sheet: spring(380, 38)
};

/** Global motion scale (1 = full, 0.6 = calm, 0 = off). Set by the app shell. */
export const motionScale = { v: 1 };
const dur = (ms: number) => Math.round(ms * motionScale.v);

/** Pop in from a transform-origin, with a spring on scale and a quick fade. */
export function pop(node: Element, o: { origin?: string; from?: number; y?: number; x?: number; delay?: number; blur?: boolean; curve?: SpringCurve } = {}): TransitionConfig {
  const c = o.curve ?? springs.bouncy;
  const from = o.from ?? 0.86;
  if (o.origin) (node as HTMLElement).style.transformOrigin = o.origin;
  return {
    delay: dur(o.delay ?? 0),
    duration: dur(Math.min(c.ms, 620)),
    css: (t, u) => {
      const e = c.ease(t);
      const s = from + (1 - from) * e;
      const op = Math.min(1, t * 3);
      return `opacity:${op};transform:translate(${(o.x ?? 0) * u}px,${(o.y ?? 0) * (1 - e)}px) scale(${s});${o.blur ? `filter:blur(${(u * 6).toFixed(2)}px);` : ''}`;
    }
  };
}

/** Exit counterpart: quick, no bounce. */
export function popOut(node: Element, o: { y?: number; to?: number; ms?: number } = {}): TransitionConfig {
  return {
    duration: dur(o.ms ?? 160),
    easing: cubicOut,
    css: (t, u) => `opacity:${t};transform:translateY(${(o.y ?? 0) * u}px) scale(${1 - (1 - (o.to ?? 0.94)) * u})`
  };
}

/** Sheet/drawer slide on an axis using the sheet spring. */
export function slide(node: Element, o: { axis?: 'x' | 'y'; dist?: number | string; delay?: number } = {}): TransitionConfig {
  const c = { ease: (t: number) => 1 - Math.pow(1 - t, 3.4), ms: 240 };
  const d = o.dist ?? '100%';
  return {
    delay: dur(o.delay ?? 0),
    duration: dur(Math.min(560, c.ms)),
    css: (t) => {
      const e = 1 - c.ease(t);
      const v = typeof d === 'number' ? `${d * e}px` : `calc(${d} * ${e})`;
      return `transform:translate${o.axis === 'x' ? 'X' : 'Y'}(${v})`;
    }
  };
}

export function fade(node: Element, o: { ms?: number; delay?: number } = {}): TransitionConfig {
  return { delay: dur(o.delay ?? 0), duration: dur(o.ms ?? 200), css: (t) => `opacity:${t}` };
}

/** Rise + fade for list items, with stagger via delay. */
export function rise(node: Element, o: { delay?: number; y?: number } = {}): TransitionConfig {
  const c = springs.snappy;
  return {
    delay: dur(o.delay ?? 0),
    duration: dur(Math.min(520, c.ms)),
    css: (t) => `opacity:${Math.min(1, t * 2.2)};transform:translateY(${(o.y ?? 10) * (1 - c.ease(t))}px)`
  };
}
