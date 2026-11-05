/** Mermaid is syntax only: native themes supply styles; no HTML, images, links or configuration. */
export function validateDiagram(source: string) {
  if (source.length > 30_000 || /%%\{|^\s*---|\bclick\b|\bhref\b|<[a-z/!]|(?:https?|ftp|file|data|javascript):|\/\/|url\s*\(|\b(?:img|icon|style)\s*:|\bclassDef\b|\blinkStyle\b|(?:^|[;\n])\s*style\b/im.test(source)) throw new Error('Mermaid HTML, directives, links, images and custom styles are disabled');
}

/** Shared network-free chart boundary; rerun on the client before handing data to Vega. */
export function validateChart(spec: unknown): asserts spec is Record<string, unknown> {
  let nodes = 0, rows = 0;
  function visit(value: unknown, depth: number, inValues = false) {
    if (++nodes > 100_000 || depth > 24) throw new Error('Chart is too complex');
    if (value === null || typeof value === 'boolean') return;
    if (typeof value === 'number') { if (!Number.isFinite(value)) throw new Error('Non-finite chart value'); return; }
    if (typeof value === 'string') {
      if (value.length > 10_000 || /(?:https?:|data:|javascript:|file:|url\s*\()/i.test(value)) throw new Error('Chart URLs are disabled');
      return;
    }
    if (Array.isArray(value)) { for (const v of value) visit(v, depth + 1, inValues); return; }
    if (!value || typeof value !== 'object') throw new Error('Invalid chart value');
    for (const [key, v] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('Unsafe chart key');
      if (!inValues && ['url', 'href', 'expr', 'signal', 'calculate', 'params', 'datasets', 'usermeta', 'config'].includes(key)) throw new Error(`Chart ${key} is disabled`);
      if (!inValues && key === 'mark' && (v === 'image' || (v as { type?: string })?.type === 'image')) throw new Error('Image marks are disabled');
      if (!inValues && key === 'data') {
        if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).some(k => k !== 'values') || !Array.isArray((v as { values?: unknown }).values)) throw new Error('Chart data must be inline {values: [...]}');
        rows += (v as { values: unknown[] }).values.length;
        if (rows > 5000) throw new Error('Charts allow at most 5000 rows');
      }
      if (!inValues && key === '$schema') { if (v !== 'https://vega.github.io/schema/vega-lite/v6.json' && v !== 'https://vega.github.io/schema/vega-lite/v5.json') throw new Error('Invalid chart schema'); continue; }
      visit(v, depth + 1, inValues || key === 'values');
    }
  }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new Error('Chart must be an object');
  if (JSON.stringify(spec).length > 400_000) throw new Error('Chart is too large');
  visit(spec, 0);
}

// Deliberately small SVG vocabulary: no CSS, links, images, foreignObject, animation or filters.
const tags = new Set('svg g path rect circle ellipse line polyline polygon text tspan title desc defs linearGradient radialGradient stop clipPath marker'.split(' '));
const attrs = new Set('viewBox width height x y x1 y1 x2 y2 cx cy r rx ry d points fill stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray opacity fill-opacity stroke-opacity transform font-size font-family font-weight text-anchor dominant-baseline dx dy id offset stop-color stop-opacity gradientUnits gradientTransform clip-path marker-start marker-mid marker-end markerWidth markerHeight refX refY orient preserveAspectRatio'.split(' '));
interface XmlNode {
  nodeType: number; nodeName: string; nodeValue: string | null;
  childNodes: { length: number; item(index: number): XmlNode | null };
  attributes?: { length: number; item(index: number): { name: string; value: string } | null };
}
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export function sanitizeSvgRoot(root: XmlNode): string {
  if (root.nodeName !== 'svg') throw new Error('Expected an SVG root');
  let count = 0;
  function walk(node: XmlNode, depth: number): string {
    if (++count > 6000 || depth > 40) throw new Error('SVG is too complex');
    if (node.nodeType === 3) return escape(node.nodeValue ?? '');
    if (node.nodeType !== 1 || !tags.has(node.nodeName)) return '';
    let a = node.nodeName === 'svg' ? ' xmlns="http://www.w3.org/2000/svg"' : '';
    for (let i = 0; i < (node.attributes?.length ?? 0); i++) {
      const attr = node.attributes!.item(i)!;
      if (!attrs.has(attr.name) || attr.value.length > 30_000) continue;
      // URLs are only ever local paint/marker/clip references; no entity-obfuscated URLs survive parsing.
      const v = attr.value;
      if (/(?:url|:|@|\\|[<>])/i.test(v) && !(/^url\(#[a-zA-Z_][\w-]*\)$/.test(v) && ['fill', 'stroke', 'clip-path', 'marker-start', 'marker-mid', 'marker-end'].includes(attr.name))) continue;
      if (attr.name === 'id' && !/^[a-zA-Z_][\w-]*$/.test(v)) continue;
      a += ` ${attr.name}="${escape(v)}"`;
    }
    let children = '';
    for (let i = 0; i < node.childNodes.length; i++) children += walk(node.childNodes.item(i)!, depth + 1);
    return `<${node.nodeName}${a}>${children}</${node.nodeName}>`;
  }
  return walk(root, 0);
}
export function sanitizeSvgClient(source: string): string {
  if (source.length > 150_000 || /<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('Invalid SVG');
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  if (doc.querySelector('parsererror')) throw new Error('Invalid SVG');
  return sanitizeSvgRoot(doc.documentElement);
}
