/* Colour schemes, ricer-style. A theme sets the reading veil, text, accents and role colours.
 * Palettes follow the public Tokyo Night / Catppuccin / Gruvbox / Rosé Pine / Nord / Everforest / Kanagawa specs. */
export interface Theme {
  id: string;
  name: string;
  tone: 'dark' | 'light';
  bg: string;      // veil / surfaces tint
  fg: string;      // primary text
  muted: string;   // secondary text
  accent: string;  // prompt, cursor, selection
  accent2: string; // assistant / agent names
  ok: string;
  warn: string;
  danger: string;
  /** suggested scene when picked from a preset */
  scene?: string;
}

export const themes: Theme[] = [
  { id: 'nook', name: 'nook', tone: 'dark', bg: '#0a0b12', fg: '#e8e6ef', muted: '#8b88a0', accent: '#f4a259', accent2: '#a9b4ff', ok: '#7ee787', warn: '#f2cc60', danger: '#ff6b6b' },
  { id: 'tokyo', name: 'Tokyo Night', tone: 'dark', bg: '#16161e', fg: '#c0caf5', muted: '#737aa2', accent: '#7aa2f7', accent2: '#bb9af7', ok: '#9ece6a', warn: '#e0af68', danger: '#f7768e', scene: 'rain' },
  { id: 'mocha', name: 'Catppuccin Mocha', tone: 'dark', bg: '#181825', fg: '#cdd6f4', muted: '#7f849c', accent: '#cba6f7', accent2: '#89b4fa', ok: '#a6e3a1', warn: '#f9e2af', danger: '#f38ba8', scene: 'dusk' },
  { id: 'gruvbox', name: 'Gruvbox', tone: 'dark', bg: '#1d2021', fg: '#ebdbb2', muted: '#928374', accent: '#fabd2f', accent2: '#8ec07c', ok: '#b8bb26', warn: '#fe8019', danger: '#fb4934', scene: 'ember' },
  { id: 'rosepine', name: 'Rosé Pine', tone: 'dark', bg: '#191724', fg: '#e0def4', muted: '#6e6a86', accent: '#ebbcba', accent2: '#c4a7e7', ok: '#9ccfd8', warn: '#f6c177', danger: '#eb6f92', scene: 'sakura' },
  { id: 'nord', name: 'Nord', tone: 'dark', bg: '#242933', fg: '#eceff4', muted: '#7b88a1', accent: '#88c0d0', accent2: '#b48ead', ok: '#a3be8c', warn: '#ebcb8b', danger: '#bf616a', scene: 'aurora' },
  { id: 'everforest', name: 'Everforest', tone: 'dark', bg: '#232a2e', fg: '#d3c6aa', muted: '#859289', accent: '#a7c080', accent2: '#7fbbb3', ok: '#a7c080', warn: '#dbbc7f', danger: '#e67e80', scene: 'dusk' },
  { id: 'kanagawa', name: 'Kanagawa', tone: 'dark', bg: '#16161d', fg: '#dcd7ba', muted: '#727169', accent: '#ff9e3b', accent2: '#7e9cd8', ok: '#98bb6c', warn: '#e6c384', danger: '#e82424', scene: 'tide' },
  { id: 'paper', name: 'Paper', tone: 'light', bg: '#f4f0e8', fg: '#2a2622', muted: '#857d72', accent: '#b4552d', accent2: '#3b6ea5', ok: '#4f7a3a', warn: '#a8741a', danger: '#c2372e', scene: 'dawn' },
  { id: 'latte', name: 'Catppuccin Latte', tone: 'light', bg: '#eff1f5', fg: '#4c4f69', muted: '#8c8fa1', accent: '#8839ef', accent2: '#1e66f5', ok: '#40a02b', warn: '#df8e1d', danger: '#d20f39', scene: 'sakura' }
];
export const themeById = (id: string) => themes.find((t) => t.id === id) ?? themes[0];

const hex = (h: string) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
export const rgbTriplet = (h: string) => hex(h).join(' ');
export const rgba = (h: string, a: number) => `rgb(${rgbTriplet(h)} / ${a})`;
