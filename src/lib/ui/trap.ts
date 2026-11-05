/** Keep Tab inside a modal surface and give focus back to the opener on close. */
const FOCUSABLE = 'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';
/** open modal surfaces, newest last: only the top one traps Tab */
const stack: HTMLElement[] = [];
export function trap(node: HTMLElement) {
  const prev = document.activeElement as HTMLElement | null;
  stack.push(node);
  const key = (e: KeyboardEvent) => {
    if (e.key !== 'Tab' || stack[stack.length - 1] !== node) return;
    const f = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0], last = f[f.length - 1];
    const a = document.activeElement;
    if (e.shiftKey && (a === first || !node.contains(a))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (a === last || !node.contains(a))) { e.preventDefault(); first.focus(); }
  };
  document.addEventListener('keydown', key, true);
  return {
    destroy() {
      document.removeEventListener('keydown', key, true);
      const i = stack.lastIndexOf(node);
      if (i >= 0) stack.splice(i, 1);
      // only hand focus back if nothing else deliberately took it (e.g. Reply focusing the composer)
      queueMicrotask(() => {
        const a = document.activeElement;
        if (prev && prev.isConnected && prev !== document.body && (!a || a === document.body || node.contains(a))) prev.focus({ preventScroll: true });
      });
    }
  };
}

/** Non-modal panel entry: focus its first control when opened from the keyboard, give focus back on close. */
export function entry(node: HTMLElement) {
  const prev = document.activeElement as HTMLElement | null;
  const fromKeyboard = !matchMedia('(pointer: coarse)').matches;
  if (fromKeyboard) queueMicrotask(() => node.querySelector<HTMLElement>('[data-entry], button')?.focus({ preventScroll: true }));
  return {
    destroy() {
      queueMicrotask(() => {
        const a = document.activeElement;
        if (prev && prev.isConnected && prev !== document.body && (!a || a === document.body || node.contains(a))) prev.focus({ preventScroll: true });
      });
    }
  };
}
