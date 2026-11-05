/** Node 24: node scripts/visuals-safety.mjs */
import assert from 'node:assert/strict';
import { DOMParser } from '@xmldom/xmldom';
import { compileExpression } from '../src/lib/ui/visuals/expression.ts';
import { validateChart, validateDiagram, sanitizeSvgRoot } from '../src/lib/ui/visuals/safety.ts';
for (const [expression, expected] of [
  ['2 + 3 * 4', 14], ['(2 + 3) * 4', 20], ['2^3^2', 512], ['-2^2', -4], ['2^-2', .25],
  ['min(2, max(3, 5), 1)', 1], ['round(abs(-3.8))+sqrt(9)+pow(2,3)+log(1)', 15],
  ['.5 + 1e2', 100.5], ['price * count', 12]
]) assert.equal(compileExpression(expression, ['price', 'count'])({ price: 3, count: 4 }), expected, expression);
for (const expression of ['process.exit()', 'globalThis', 'price.constructor', 'constructor(1)', 'price=1', '1;2', '1/0', 'sqrt(-1)', 'pow(2)', 'min()', '2 3', '1e999', '('.repeat(40) + '1' + ')'.repeat(40)]) {
  assert.throws(() => compileExpression(expression, ['price'])({ price: 3 }), undefined, expression);
}
console.log('PASS safe arithmetic: precedence, exponent associativity, all functions, variable access, syntax/injection/domain/depth rejection');
validateChart({ data: { values: [{ x: 1 }] }, mark: 'bar', encoding: { x: { field: 'x', type: 'quantitative' } } });
for (const spec of [
  { data: { url: '//example.com' } }, { data: { name: 'external' } }, { datasets: {} },
  { mark: 'image' }, { mark: { type: 'image' } }, { encoding: { href: { field: 'x' } } },
  { transform: [{ calculate: 'datum.x + 1', as: 'y' }] }, { params: [{ name: 'x' }] },
  { data: { values: Array.from({ length: 5001 }, () => ({})) } },
  { data: { values: [{ x: 'data:image/svg+xml,x' }] } }
]) assert.throws(() => validateChart(spec));
console.log('PASS chart boundary: URL/named data, href, image marks, expressions, params and row limits');
const source = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script><foreignObject>bad</foreignObject><style>@import "https://example.com"</style><image href="https://example.com"/><a href="javascript:alert(1)"><text>bad</text></a><rect x="1" width="10" fill="url(https://example.com)"/><path d="M0 0L10 10" stroke="currentColor"/><text>safe &amp; sound</text><g style="background:url(//example.com)"/><circle fill="url(&#104;ttps://example.com)"/></svg>';
const clean = sanitizeSvgRoot(new DOMParser().parseFromString(source, 'image/svg+xml').documentElement);
assert.doesNotMatch(clean, /script|foreignObject|onload|style|image|href|https|javascript|url\(/);
assert.match(clean, /safe &amp; sound/);
assert.match(clean, /stroke="currentColor"/);
console.log('PASS server SVG allowlist: scripts, HTML, events, CSS, external refs and entity-obfuscated URLs stripped');

validateDiagram('sequenceDiagram\nAlice->>Bob: Hello\nBob-->>Alice: Answer');
for (const source of ['flowchart LR\nA[<img src=x>]', 'flowchart LR\nA@{ img: "//example.com/a" }', 'flowchart LR\nA-->B\nstyle A fill:red', '%%{init:{}}%%\nflowchart LR\nA-->B', '---\nconfig: {}\n---\nflowchart LR\nA-->B']) assert.throws(() => validateDiagram(source));
console.log('PASS Mermaid boundary: sequence arrows accepted; HTML, directives, external images, frontmatter and custom CSS rejected');
