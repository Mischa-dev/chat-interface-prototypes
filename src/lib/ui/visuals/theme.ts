export function palette(el: HTMLElement) {
  const css = getComputedStyle(el);
  // Resolve color-mix / modern CSS colors to RGB: Mermaid's color parser expects legacy colors.
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const color = (name: string, fallback: string) => { ctx.fillStyle = fallback; ctx.fillStyle = css.getPropertyValue(name).trim() || fallback; return ctx.fillStyle; };
  return { fg: color('--fg', '#dadada'), muted: color('--fg-2', '#aaaaaa'), quiet: color('--fg-3', '#777777'), accent: color('--accent', '#b4a7ee'), second: color('--acc2', '#8fcac4'), line: color('--line', '#454545'), bg: color('--ink', '#17171c'), font: css.getPropertyValue('--mono').trim() || 'monospace' };
}
