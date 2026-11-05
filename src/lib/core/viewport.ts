/**
 * iOS keyboard / visual viewport handling.
 * Publishes --vv-h (visual viewport height), --vv-top (offset) and --kb (keyboard inset)
 * on <html>. `.app-viewport` (app.css) consumes them so the composer rides above the keyboard.
 */
export function initViewport() {
  const root = document.documentElement;
  const vv = window.visualViewport;
  const update = () => {
    const h = vv ? vv.height : window.innerHeight;
    const top = vv ? vv.offsetTop : 0;
    root.style.setProperty('--vv-h', `${h}px`);
    root.style.setProperty('--vv-top', `${top}px`);
    const kb = Math.max(0, window.innerHeight - h - top);
    root.style.setProperty('--kb', `${kb}px`);
    root.dataset.keyboard = kb > 80 ? 'open' : 'closed';
    // iOS may scroll the layout viewport when the keyboard opens; undo that.
    if (top > 0 && window.scrollY !== 0) window.scrollTo(0, 0);
  };
  update();
  vv?.addEventListener('resize', update);
  vv?.addEventListener('scroll', update);
  window.addEventListener('resize', update);
  window.addEventListener('orientationchange', update);
  return () => {
    vv?.removeEventListener('resize', update);
    vv?.removeEventListener('scroll', update);
    window.removeEventListener('resize', update);
    window.removeEventListener('orientationchange', update);
  };
}
