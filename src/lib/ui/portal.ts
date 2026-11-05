/** Move a node to the app root so fixed overlays escape transformed/filtered ancestors. */
export function portal(node: HTMLElement) {
  const target = document.querySelector('.app') ?? document.body;
  target.appendChild(node);
  return { destroy() { node.remove(); } };
}
