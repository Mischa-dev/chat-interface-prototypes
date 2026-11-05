/* Key combos as strings ("Mod+Shift+O"). Mod = ⌘ on Apple, Ctrl elsewhere. */
export const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const norm = (k: string) => (k.length === 1 ? k.toLowerCase() : k);

export function matchKey(e: KeyboardEvent, combo: string) {
  if (!combo) return false;
  const parts = combo.split('+');
  const key = parts.pop()!;
  const want = { mod: parts.includes('Mod'), shift: parts.includes('Shift'), alt: parts.includes('Alt'), ctrl: parts.includes('Ctrl') };
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (want.mod !== mod) return false;
  if (want.shift !== e.shiftKey || want.alt !== e.altKey) return false;
  if (isMac && want.ctrl !== e.ctrlKey) return false;
  if (norm(e.key) === norm(key) || (key === 'Space' && e.key === ' ')) return true;
  // Alt/Shift change e.key on some layouts: fall back to the physical key
  if (/^[a-z]$/i.test(key)) return e.code === `Key${key.toUpperCase()}`;
  if (/^[0-9]$/.test(key)) return e.code === `Digit${key}`;
  const codes: Record<string, string> = { '/': 'Slash', ',': 'Comma', '.': 'Period', '\\': 'Backslash', '[': 'BracketLeft', ']': 'BracketRight' };
  return codes[key] ? e.code === codes[key] : false;
}

/** Turn a keydown into a combo string (for the shortcut recorder). */
export function comboFrom(e: KeyboardEvent): string | null {
  if (['Shift', 'Meta', 'Control', 'Alt'].includes(e.key)) return null;
  const p: string[] = [];
  if (isMac ? e.metaKey : e.ctrlKey) p.push('Mod');
  if (isMac && e.ctrlKey) p.push('Ctrl');
  if (e.altKey) p.push('Alt');
  if (e.shiftKey) p.push('Shift');
  let k = e.key;
  if (e.altKey && /^Key[A-Z]$/.test(e.code)) k = e.code.slice(3);
  if (k === ' ') k = 'Space';
  p.push(k.length === 1 ? k.toUpperCase() : k);
  return p.join('+');
}

const glyph: Record<string, string> = {
  Mod: isMac ? '⌘' : 'Ctrl', Shift: '⇧', Alt: isMac ? '⌥' : 'Alt', Ctrl: '⌃', Enter: '↵', Escape: 'Esc',
  ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓', Backspace: '⌫', Space: 'Space'
};
export const keyParts = (combo: string) => (combo ? combo.split('+').map((p) => glyph[p] ?? p) : []);
export const fmtKey = (combo: string) => keyParts(combo).join(isMac ? '' : '+');
