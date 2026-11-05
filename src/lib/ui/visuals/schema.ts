import { z } from 'zod';
import { compileExpression } from './expression';
import { validateChart, validateDiagram } from './safety';
const name = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,31}$/).refine(v => !['constructor', 'prototype', '__proto__', 'min', 'max', 'round', 'abs', 'sqrt', 'pow', 'log'].includes(v), 'Reserved name');
const cell = z.union([z.string().max(4000), z.number().finite(), z.boolean(), z.null()]);
const chart = z.record(z.string(), z.unknown()).superRefine((v, ctx) => { try { validateChart(v); } catch (e) { ctx.addIssue({ code: 'custom', message: (e as Error).message }); } });
const calc = z.object({
  inputs: z.array(z.object({ name, label: z.string().min(1).max(80), min: z.number().finite().gte(-1e12), max: z.number().finite().lte(1e12), step: z.number().positive().finite(), default: z.number().finite(), control: z.enum(['number', 'slider']).default('slider') }).strict()).min(1).max(6),
  outputs: z.array(z.object({ name, label: z.string().min(1).max(80), expression: z.string().min(1).max(500), unit: z.string().max(20).optional(), digits: z.number().int().min(0).max(8).default(2) }).strict()).min(1).max(8),
  // A bar/line/point chart of the current outputs, using fields "label" and "value".
  chart: chart.optional()
}).strict().superRefine((v, ctx) => {
  try {
    const names = v.inputs.map(i => i.name);
    if (new Set([...names, ...v.outputs.map(o => o.name)]).size !== names.length + v.outputs.length) throw new Error('Input and output names must be unique');
    for (const i of v.inputs) if (i.min >= i.max || i.default < i.min || i.default > i.max || i.step > i.max - i.min || (i.max - i.min) / i.step > 1e7) throw new Error('Invalid numeric input bounds');
    const values = Object.fromEntries(v.inputs.map(i => [i.name, i.default]));
    for (const o of v.outputs) compileExpression(o.expression, names)(values);
    if (v.chart && (v.chart.layer || v.chart.hconcat || v.chart.vconcat || v.chart.concat || v.chart.facet || v.chart.repeat)) throw new Error('Calc charts must be a single view');
  } catch (e) { ctx.addIssue({ code: 'custom', message: (e as Error).message }); }
});
const common = { title: z.string().trim().min(1).max(160), text_alt: z.string().trim().min(1).max(12_000) };
export const VisualInput = z.discriminatedUnion('kind', [
  z.object({ ...common, kind: z.literal('mermaid'), spec: z.object({ source: z.string().min(1).max(30_000).superRefine((s, ctx) => { try { validateDiagram(s); } catch (e) { ctx.addIssue({ code: 'custom', message: (e as Error).message }); } }) }).strict() }).strict(),
  z.object({ ...common, kind: z.literal('vega-lite'), spec: chart }).strict(),
  z.object({ ...common, kind: z.literal('table'), spec: z.object({ columns: z.array(z.object({ key: name, label: z.string().min(1).max(120) }).strict()).min(1).max(40), rows: z.array(z.record(z.string(), cell)).max(5000) }).strict().superRefine((v, ctx) => { const keys = v.columns.map(c => c.key); if (new Set(keys).size !== keys.length || v.rows.some(r => Object.keys(r).some(k => !keys.includes(k)))) ctx.addIssue({ code: 'custom', message: 'Table columns must be unique and match row keys' }); }) }).strict(),
  z.object({ ...common, kind: z.literal('svg'), spec: z.object({ source: z.string().min(1).max(150_000) }).strict() }).strict(),
  z.object({ ...common, kind: z.literal('calc'), spec: calc }).strict(),
  z.object({ ...common, kind: z.literal('html'), spec: z.object({ source: z.string().min(1).max(100_000) }).strict() }).strict()
]);
export type Visual = z.infer<typeof VisualInput>;
export type CalcSpec = Extract<Visual, { kind: 'calc' }>['spec'];
export type TableSpec = Extract<Visual, { kind: 'table' }>['spec'];
export type Artifact = Visual & { id: string; conversation_id: string; message_id: string; version: number; created_at: string; updated_at: string };
