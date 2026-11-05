import { parseFragment, serialize, type DefaultTreeAdapterMap } from 'parse5';
import { HTML_MAX_BYTES } from '$lib/ui/visuals/html-protocol';
type Node = DefaultTreeAdapterMap['node'];
const tags = new Set('a abbr article aside b blockquote br button caption code col colgroup dd details div dl dt em fieldset figcaption figure footer h1 h2 h3 h4 h5 h6 header hr i img input label legend li main mark nav ol optgroup option output p pre progress s section select small span strong style sub summary sup table tbody td textarea th thead time tr u ul script'.split(' '));
const attrs = new Set('id class title role aria-label aria-labelledby aria-describedby aria-live aria-hidden type value min max step name placeholder checked selected disabled multiple rows cols width height colspan rowspan open for tabindex style'.split(' '));
/** Defense in depth, NOT a JavaScript verifier: constructed navigation URLs remain possible. */
export function sanitizeHtml(source: string): string {
  if (Buffer.byteLength(source) > HTML_MAX_BYTES) throw new Error('HTML exceeds 100 KB');
  // Refuse obvious URLs, CSS escapes/imports and markup obfuscation. Runtime CSP is still essential.
  if (/(?:https?:|wss?:|ftp:|javascript:|\/\/|@import|\\)/i.test(source)) throw new Error('HTML must be self-contained; URLs, CSS imports and escapes are disabled');
  const root = parseFragment(source);
  function clean(node: Node) {
    if (!('childNodes' in node)) return;
    node.childNodes = node.childNodes.filter(child => !('tagName' in child) || (child.namespaceURI === 'http://www.w3.org/1999/xhtml' && tags.has(child.tagName)));
    for (const child of node.childNodes) {
      if ('tagName' in child) {
        child.attrs = child.attrs.filter(a => !a.namespace && (attrs.has(a.name) || (child.tagName === 'img' && a.name === 'src' && /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(a.value))));
      }
      clean(child);
    }
  }
  clean(root);
  const result = serialize(root);
  if (Buffer.byteLength(result) > HTML_MAX_BYTES) throw new Error('HTML exceeds 100 KB after validation');
  return result;
}
