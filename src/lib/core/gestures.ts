/**
 * Headless gesture + behaviour actions shared by all designs.
 * Each one only writes CSS custom properties / data-attributes, so every
 * design decides what the motion *looks* like.
 */
import type { Action } from 'svelte/action';
import { clamp, haptic } from './util';

// ---------------------------------------------------------------- swipe ----
export interface SwipeOpts {
  /** px past which release commits */
  threshold?: number;
  /** max visual travel */
  max?: number;
  left?: boolean;  // allow dragging toward the left (negative dx)
  right?: boolean; // allow dragging toward the right
  mouse?: boolean; // also react to mouse drags (off by default so text selection works)
  onCommit?: (dir: 'left' | 'right') => void;
  disabled?: boolean;
}

/**
 * Horizontal swipe. Sets on the node:
 *   --swipe-x  (px, rubber-banded)   --swipe-p (0..1 toward threshold)
 *   data-swiping="true|false"        data-armed="true|false"   data-dir="left|right"
 * Pair with `touch-action: pan-y` so vertical scrolling stays native.
 */
export const swipe: Action<HTMLElement, SwipeOpts> = (node, initial = {}) => {
  let o = initial;
  let id = -1, sx = 0, sy = 0, locked: 'x' | 'y' | null = null, armed = false, dx = 0;

  const set = (x: number) => {
    const t = o.threshold ?? 72, max = o.max ?? 120;
    const sign = Math.sign(x);
    if ((sign < 0 && !o.left) || (sign > 0 && !o.right)) x = 0;
    const a = Math.abs(x);
    const eased = a <= t ? a : t + (a - t) * 0.35;
    const v = Math.min(eased, max) * Math.sign(x);
    node.style.setProperty('--swipe-x', `${v}px`);
    node.style.setProperty('--swipe-p', String(clamp(a / t, 0, 1)));
    node.dataset.dir = x < 0 ? 'left' : 'right';
    const nowArmed = a >= t;
    if (nowArmed !== armed) { armed = nowArmed; node.dataset.armed = String(armed); if (armed) haptic(10); }
    dx = x;
  };
  const reset = () => {
    node.dataset.swiping = 'false';
    node.dataset.armed = 'false';
    node.style.setProperty('--swipe-x', '0px');
    node.style.setProperty('--swipe-p', '0');
    armed = false; dx = 0; locked = null; id = -1;
  };
  reset();

  const down = (e: PointerEvent) => {
    if (o.disabled || id !== -1) return;
    if (e.pointerType === 'mouse' && !o.mouse) return;
    if (e.button !== 0) return;
    id = e.pointerId; sx = e.clientX; sy = e.clientY; locked = null;
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    const mx = e.clientX - sx, my = e.clientY - sy;
    if (!locked) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      locked = Math.abs(mx) > Math.abs(my) * 1.2 ? 'x' : 'y';
      if (locked === 'x') { try { node.setPointerCapture(id); } catch { /* synthetic pointers */ } node.dataset.swiping = 'true'; } else { id = -1; return; }
    }
    set(mx);
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    const commit = armed && locked === 'x';
    const dir = dx < 0 ? 'left' : 'right';
    try { node.releasePointerCapture(id); } catch { /* noop */ }
    reset();
    if (commit) o.onCommit?.(dir);
  };
  // swallow the click that follows a drag
  const click = (e: MouseEvent) => { if (node.dataset.justSwiped === 'true') { e.stopPropagation(); e.preventDefault(); } };
  const markSwiped = () => { if (locked === 'x') { node.dataset.justSwiped = 'true'; setTimeout(() => delete node.dataset.justSwiped, 60); } };

  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', (e) => { markSwiped(); up(e); });
  node.addEventListener('pointercancel', up);
  node.addEventListener('click', click, true);
  return {
    update(n) { o = n; },
    destroy() { node.removeEventListener('pointerdown', down); node.removeEventListener('pointermove', move); node.removeEventListener('click', click, true); }
  };
};

// ------------------------------------------------------------ longpress ----
export interface LongPressOpts {
  delay?: number;
  /** fires for long-press (touch/pen) AND right-click / contextmenu (desktop) */
  onLongPress: (p: { x: number; y: number; source: 'touch' | 'contextmenu' | 'keyboard' }) => void;
  disabled?: boolean;
}

/** Long-press (default 420ms) with contextmenu + Shift+F10/ContextMenu key fallbacks. Sets data-pressing while held. */
export const longpress: Action<HTMLElement, LongPressOpts> = (node, initial) => {
  let o = initial;
  let timer = 0, sx = 0, sy = 0, fired = false;
  const cancel = () => { clearTimeout(timer); node.dataset.pressing = 'false'; };
  const down = (e: PointerEvent) => {
    if (o.disabled || e.pointerType === 'mouse' || e.button !== 0) return;
    fired = false; sx = e.clientX; sy = e.clientY; node.dataset.pressing = 'true';
    timer = window.setTimeout(() => { fired = true; node.dataset.pressing = 'false'; haptic(14); o.onLongPress({ x: sx, y: sy, source: 'touch' }); }, o.delay ?? 420);
  };
  const move = (e: PointerEvent) => { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 10) cancel(); };
  const ctx = (e: MouseEvent) => {
    if (o.disabled) return;
    e.preventDefault();
    if (fired) { fired = false; return; }
    o.onLongPress({ x: e.clientX, y: e.clientY, source: 'contextmenu' });
  };
  const key = (e: KeyboardEvent) => {
    if (o.disabled) return;
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault();
      const r = node.getBoundingClientRect();
      o.onLongPress({ x: r.left + r.width / 2, y: r.top + r.height / 2, source: 'keyboard' });
    }
  };
  node.dataset.pressing = 'false';
  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', cancel);
  node.addEventListener('pointercancel', cancel);
  node.addEventListener('contextmenu', ctx);
  node.addEventListener('keydown', key);
  return {
    update(n) { o = n; },
    destroy() {
      cancel();
      node.removeEventListener('pointerdown', down); node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', cancel); node.removeEventListener('pointercancel', cancel);
      node.removeEventListener('contextmenu', ctx); node.removeEventListener('keydown', key);
    }
  };
};

// ------------------------------------------------------------ doubletap ----
/** Double-tap (touch) / double-click (mouse). */
export const doubletap: Action<HTMLElement, (e: PointerEvent | MouseEvent) => void> = (node, fn) => {
  let last = 0, lx = 0, ly = 0;
  const handler = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    const now = performance.now();
    if (now - last < 320 && Math.hypot(e.clientX - lx, e.clientY - ly) < 24) { last = 0; fn?.(e); } else { last = now; lx = e.clientX; ly = e.clientY; }
  };
  const dbl = (e: MouseEvent) => fn?.(e);
  node.addEventListener('pointerup', handler);
  node.addEventListener('dblclick', dbl);
  return { update(n) { fn = n; }, destroy() { node.removeEventListener('pointerup', handler); node.removeEventListener('dblclick', dbl); } };
};

// ------------------------------------------------------------ dragSheet ----
export interface SheetOpts { onClose: () => void; /** selector for the grabber; default: whole node's [data-grab] or the node */ grab?: string; threshold?: number }

/**
 * Drag a bottom sheet down to dismiss. Sets --sheet-y (px) and data-dragging.
 * Only the grab handle (`[data-grab]`) starts the drag so inner scrolling stays free.
 */
export const dragSheet: Action<HTMLElement, SheetOpts> = (node, initial) => {
  let o = initial;
  let id = -1, sy = 0, dy = 0, t0 = 0;
  const handle = () => node.querySelector<HTMLElement>(o.grab ?? '[data-grab]') ?? node;
  let h = handle();
  const down = (e: PointerEvent) => { if (e.pointerType === 'mouse' && e.button !== 0) return; id = e.pointerId; sy = e.clientY; t0 = performance.now(); dy = 0; try { h.setPointerCapture(id); } catch { /* noop */ } node.dataset.dragging = 'true'; };
  const move = (e: PointerEvent) => { if (e.pointerId !== id) return; dy = Math.max(0, e.clientY - sy); node.style.setProperty('--sheet-y', `${dy}px`); };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    const v = dy / Math.max(1, performance.now() - t0);
    id = -1; node.dataset.dragging = 'false';
    const close = dy > (o.threshold ?? 110) || v > 0.6;
    if (close) o.onClose(); else node.style.setProperty('--sheet-y', '0px');
    if (close) setTimeout(() => node.style.setProperty('--sheet-y', '0px'), 300);
  };
  node.style.setProperty('--sheet-y', '0px');
  h.style.touchAction = 'none';
  h.addEventListener('pointerdown', down); h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
  return {
    update(n) { o = n; },
    destroy() { h.removeEventListener('pointerdown', down); h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); }
  };
};

// --------------------------------------------------------- drawerSwipe ----
export interface DrawerOpts {
  open: boolean;
  setOpen: (v: boolean) => void;
  /** drawer width in px (distance of a full swipe) */
  width: number;
  /** px from the screen edge where an opening swipe may start (0 = disabled) */
  edge?: number;
  side?: 'left' | 'right';
  disabled?: boolean;
}

/**
 * Edge-swipe to open / swipe-back to close a drawer.
 * Put on the app root. Sets --drawer-drag (0..1) and data-dragging on the root;
 * your CSS maps (open ? 1 : 0) or --drawer-drag to a transform.
 * NOTE: iOS Safari reserves the left edge for Back; keep an on-screen button too.
 */
export const drawerSwipe: Action<HTMLElement, DrawerOpts> = (node, initial) => {
  let o = initial;
  let id = -1, sx = 0, sy = 0, locked: 'x' | 'y' | null = null, p = 0, started = false;
  const dirSign = () => (o.side === 'right' ? -1 : 1);
  const down = (e: PointerEvent) => {
    if (o.disabled || e.pointerType === 'mouse' || id !== -1) return;
    const fromEdge = o.side === 'right' ? window.innerWidth - e.clientX : e.clientX;
    if (!o.open && !(o.edge && fromEdge <= o.edge)) return;
    if (o.open && fromEdge < 0) return;
    id = e.pointerId; sx = e.clientX; sy = e.clientY; locked = null; started = false;
  };
  const move = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    const mx = (e.clientX - sx) * dirSign(), my = e.clientY - sy;
    if (!locked) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      locked = Math.abs(mx) > Math.abs(my) * 1.4 ? 'x' : 'y';
      if (locked === 'y') { id = -1; return; }
      if ((!o.open && mx < 0) || (o.open && mx > 0)) { id = -1; return; }
      started = true; node.dataset.dragging = 'true';
      try { node.setPointerCapture(e.pointerId); } catch { /* noop */ }
    }
    p = clamp((o.open ? 1 : 0) + mx / o.width, 0, 1);
    node.style.setProperty('--drawer-drag', String(p));
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = -1;
    if (!started) return;
    node.dataset.dragging = 'false';
    const mx = (e.clientX - sx) * dirSign();
    const next = Math.abs(mx) > 12 && (mx > 0) ? p > 0.35 : Math.abs(mx) > 12 ? p > 0.65 : o.open;
    node.style.removeProperty('--drawer-drag');
    if (next !== o.open) haptic(8);
    o.setOpen(next);
  };
  node.dataset.dragging = 'false';
  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', up);
  node.addEventListener('pointercancel', up);
  return {
    update(n) { o = n; },
    destroy() { node.removeEventListener('pointerdown', down); node.removeEventListener('pointermove', move); node.removeEventListener('pointerup', up); node.removeEventListener('pointercancel', up); }
  };
};

// -------------------------------------------------------- stickToBottom ----
export interface StickOpts { onChange?: (atBottom: boolean) => void; slack?: number }

/**
 * Keeps a scroll container pinned to the newest content while the user is at the
 * bottom (streaming), and leaves it alone once they scroll away.
 * Call node.scrollToBottom(smooth) (added to the element) to jump.
 */
export const stickToBottom: Action<HTMLElement, StickOpts> = (node, opts = {}) => {
  let o = opts;
  let atBottom = true;
  const slack = () => o?.slack ?? 56;
  const measure = () => node.scrollHeight - node.scrollTop - node.clientHeight <= slack();
  const onScroll = () => { const b = measure(); if (b !== atBottom) { atBottom = b; o?.onChange?.(b); } };
  const toBottom = (smooth = false) => node.scrollTo({ top: node.scrollHeight, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' });
  (node as HTMLElement & { scrollToBottom?: (s?: boolean) => void }).scrollToBottom = toBottom;
  const ro = new ResizeObserver(() => { if (atBottom) toBottom(false); });
  const watchChildren = () => { ro.disconnect(); ro.observe(node); for (const c of Array.from(node.children)) ro.observe(c); };
  const mo = new MutationObserver(() => { watchChildren(); if (atBottom) toBottom(false); });
  mo.observe(node, { childList: true });
  watchChildren();
  node.addEventListener('scroll', onScroll, { passive: true });
  requestAnimationFrame(() => toBottom(false));
  return { update(n) { o = n; }, destroy() { ro.disconnect(); mo.disconnect(); node.removeEventListener('scroll', onScroll); } };
};

export function scrollToBottom(node: HTMLElement | null | undefined, smooth = true) {
  (node as (HTMLElement & { scrollToBottom?: (s?: boolean) => void }) | null | undefined)?.scrollToBottom?.(smooth);
}

// ------------------------------------------------------------- autosize ----
/** Auto-growing textarea (max rows via --composer-max-h or `max` px). */
export const autosize: Action<HTMLTextAreaElement, { max?: number; value: string }> = (node, opts) => {
  let o = opts;
  const fit = () => {
    node.style.height = 'auto';
    const max = o?.max ?? 168;
    node.style.height = `${Math.min(node.scrollHeight, max)}px`;
    node.style.overflowY = node.scrollHeight > max ? 'auto' : 'hidden';
  };
  fit();
  return { update(n) { o = n; fit(); } };
};

// --------------------------------------------------------------- dialog ----
export interface DialogOpts { onClose: () => void; /** keep focus on return element */ restore?: boolean; initialFocus?: string }

const FOCUSABLE = 'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

/** Modal behaviour: focus first control, trap Tab, Esc closes, restore focus on destroy. */
export const dialog: Action<HTMLElement, DialogOpts> = (node, initial) => {
  let o = initial;
  const prev = document.activeElement as HTMLElement | null;
  const items = () => Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null || el === document.activeElement);
  queueMicrotask(() => {
    const target = (o.initialFocus && node.querySelector<HTMLElement>(o.initialFocus)) || items()[0] || node;
    if (!node.hasAttribute('tabindex')) node.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: true });
  });
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); o.onClose(); return; }
    if (e.key !== 'Tab') return;
    const f = items();
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || document.activeElement === node)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  node.addEventListener('keydown', key);
  return {
    update(n) { o = n; },
    destroy() { node.removeEventListener('keydown', key); if (o.restore !== false) prev?.focus?.({ preventScroll: true }); }
  };
};

/** Closes on pointerdown outside `node` (for popovers). */
export const clickOutside: Action<HTMLElement, () => void> = (node, fn) => {
  const h = (e: PointerEvent) => { if (!node.contains(e.target as Node)) fn?.(); };
  setTimeout(() => document.addEventListener('pointerdown', h, true));
  return { update(n) { fn = n; }, destroy() { document.removeEventListener('pointerdown', h, true); } };
};

/** Roving-arrow-key navigation inside a listbox/menu container. Items = [role=option|menuitem|menuitemradio]. */
export const arrowNav: Action<HTMLElement, string | undefined> = (node, selector = '[role="menuitem"],[role="menuitemradio"],[role="option"]') => {
  const key = (e: KeyboardEvent) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const list = Array.from(node.querySelectorAll<HTMLElement>(selector));
    if (!list.length) return;
    e.preventDefault();
    const i = list.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : e.key === 'ArrowDown' ? (i + 1) % list.length : (i - 1 + list.length) % list.length;
    list[next].focus();
  };
  node.addEventListener('keydown', key);
  return { destroy() { node.removeEventListener('keydown', key); } };
};

/** Mobile composer submit rule: Enter sends on desktop, inserts newline on touch keyboards. */
export function composerKey(e: KeyboardEvent, send: () => void, stop?: () => void) {
  if (e.key === 'Escape' && stop) { stop(); return; }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    const coarse = matchMedia('(pointer: coarse)').matches;
    if (!coarse || e.metaKey || e.ctrlKey) { e.preventDefault(); send(); }
  }
}
