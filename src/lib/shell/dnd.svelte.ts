/* Structural drag-and-drop for tiled widgets in edit mode.
 * Drop on another widget: an edge places it beside (splitting if needed), the centre swaps the two.
 * Desktop also offers a "float" target. Floats keep free movement (FloatLayer) and dock at the stage edges. */
import { shell, type DropZone } from './shell.svelte';

type Target = { id: string; zone: DropZone; name: string; rect: { x: number; y: number; w: number; h: number } } | null;

class Dnd {
  active = $state(false);
  name = $state('');
  src = $state('');
  x = $state(0);
  y = $state(0);
  target = $state<Target>(null);
  floatHover = $state(false);
  phone = $state(false);
  /** set right after a drag ends so the click that follows doesn't select the widget */
  #swallow = false;

  consumed() { const s = this.#swallow; this.#swallow = false; return s; }

  start(e: PointerEvent, id: string, name: string, phone: boolean, threshold = 6) {
    if (e.button !== 0 || this.active) return;
    if (e.pointerType === 'mouse') e.preventDefault();
    const pid = e.pointerId, sx = e.clientX, sy = e.clientY;
    const scroller = (e.target as HTMLElement).closest('.page') as HTMLElement | null;
    let raf = 0;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      if (!this.active) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < threshold) return;
        this.active = true; this.name = name; this.src = id; this.phone = phone;
        shell.selected = null;
        document.documentElement.classList.add('dragging');
      }
      ev.preventDefault();
      this.x = ev.clientX; this.y = ev.clientY;
      this.#hitTest(id, ev.clientX, ev.clientY);
      // phone pages scroll: nudge when the finger nears an edge
      if (scroller && !raf) {
        const r = scroller.getBoundingClientRect();
        const d = ev.clientY < r.top + 70 ? -10 : ev.clientY > r.bottom - 150 ? 10 : 0;
        if (d) raf = requestAnimationFrame(() => { raf = 0; scroller.scrollBy(0, d); });
      }
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      cleanup();
      if (!this.active) return;
      const t = this.target, fl = this.floatHover;
      this.#reset();
      this.#swallow = true;
      setTimeout(() => (this.#swallow = false), 0);
      if (ev.type === 'pointercancel') return;
      if (t) shell.dropOn(id, t.id, t.zone, phone);
      else if (fl) shell.float(id);
    };
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape' && this.active) { ev.stopPropagation(); cleanup(); this.#reset(); } };
    const cleanup = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); removeEventListener('keydown', key, true);
      cancelAnimationFrame(raf);
    };
    addEventListener('pointermove', move, { passive: false });
    addEventListener('pointerup', end);
    addEventListener('pointercancel', end);
    addEventListener('keydown', key, true);
  }

  #reset() {
    this.active = false; this.src = ''; this.target = null; this.floatHover = false;
    document.documentElement.classList.remove('dragging');
  }

  #hitTest(src: string, x: number, y: number) {
    const els = document.elementsFromPoint(x, y);
    this.floatHover = els.some((e) => (e as HTMLElement).dataset?.dropFloat != null);
    if (this.floatHover) { this.target = null; return; }
    // floats are see-through for targeting: aim at the tiled widget underneath
    const fr = els.find((e) => (e as HTMLElement).dataset?.tiled != null) as HTMLElement | undefined;
    const id = fr?.dataset.wid;
    if (!fr || !id || id === src) { this.target = null; return; }
    const r = fr.getBoundingClientRect();
    const nx = (x - r.left) / r.width, ny = (y - r.top) / r.height;
    let zone: DropZone;
    if (this.phone) zone = ny < 0.3 ? 'top' : ny > 0.7 ? 'bottom' : 'center';
    else {
      const e = { left: nx, right: 1 - nx, top: ny, bottom: 1 - ny };
      const [k, v] = (Object.entries(e) as [DropZone, number][]).sort((a, b) => a[1] - b[1])[0];
      zone = v > 0.28 ? 'center' : k;
    }
    const h = { x: r.left, y: r.top, w: r.width, h: r.height };
    const rect = zone === 'left' ? { ...h, w: h.w / 2 } : zone === 'right' ? { ...h, x: h.x + h.w / 2, w: h.w / 2 }
      : zone === 'top' ? { ...h, h: h.h / 2 } : zone === 'bottom' ? { ...h, y: h.y + h.h / 2, h: h.h / 2 } : h;
    this.target = { id, zone, name: fr.dataset.name ?? 'widget', rect };
  }
}

export const dnd = new Dnd();
