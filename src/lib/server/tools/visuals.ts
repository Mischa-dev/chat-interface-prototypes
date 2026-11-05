import { z } from 'zod';
import { DOMParser } from '@xmldom/xmldom';
import { sql } from '../db';
import { newId } from '../crypto';
import { sanitizeHtml } from './html-safety';
import { registerPromptSnippet } from '../context';
import { registerTool, type ToolContext } from './registry';
import { VisualInput, type Visual } from '$lib/ui/visuals/schema';
import { sanitizeSvgRoot } from '$lib/ui/visuals/safety';

registerPromptSnippet('visuals', 'Use make_visual when a diagram, chart, table or bounded calculator makes a comparison, process, data or “help me understand” answer clearer. Prefer plain text for simple answers. Choose mermaid, vega-lite (inline data only), table, svg, or calc; always provide a useful title and complete plain-text equivalent in text_alt. Never include external URLs or executable code. Use update_visual with the artifactId to revise a visual in this conversation; provide the complete replacement payload. Calc expressions reference input names only; optional chart uses label/value fields from outputs.');

const Id = z.string().regex(/^[\w-]{3,64}$/);
const NativeVisual = z.union(VisualInput.options.slice(0, -1));
const HtmlVisual = VisualInput.options[5];
const Update = z.object({ artifactId: Id, visual: NativeVisual }).strict();
function validate(input: unknown): Visual {
  if (JSON.stringify(input).length > 500_000) throw new Error('Visual exceeds 500 kB');
  const v = VisualInput.parse(input);
  if (v.kind === 'svg') {
    if (/<!DOCTYPE|<!ENTITY/i.test(v.spec.source)) throw new Error('SVG entities and doctypes are disabled');
    const doc = new DOMParser({ errorHandler: { warning: () => { throw new Error('Malformed SVG'); }, error: () => { throw new Error('Malformed SVG'); }, fatalError: () => { throw new Error('Malformed SVG'); } } }).parseFromString(v.spec.source, 'image/svg+xml');
    v.spec.source = sanitizeSvgRoot(doc.documentElement);
  }
  if (v.kind === 'html') v.spec.source = sanitizeHtml(v.spec.source);
  return v;
}
async function save(v: Visual, ctx: ToolContext, artifactId?: string) {
  if (v.kind === 'html' && !await htmlAllowed(ctx.workspaceId)) throw new Error('Interactive HTML is disabled');
  ctx.signal.throwIfAborted();
  const id = artifactId ?? newId('art');
  const row = await sql.begin(async tx => {
    // Same conversation lock as the executor: no artifact can be written by a stopped run.
    const [conv] = await tx`select id from conversations where id = ${ctx.conversationId} and workspace_id = ${ctx.workspaceId} and deleted_at is null for no key update`;
    if (!conv) throw new Error('Conversation not found');
    const [run] = await tx`select id from runs where id = ${ctx.runId} and workspace_id = ${ctx.workspaceId} and conversation_id = ${ctx.conversationId} and output_message_id = ${ctx.messageId} and status = 'running'`;
    ctx.signal.throwIfAborted();
    if (!run) throw new Error('Run is no longer active');
    let version = 1;
    if (artifactId) {
      const [previous] = await tx`select version, kind from artifacts where id = ${id} and workspace_id = ${ctx.workspaceId} and conversation_id = ${ctx.conversationId} for update`;
      if (!previous) throw new Error('Artifact not found in this conversation');
      if (previous.kind !== v.kind) throw new Error('An update must keep the artifact kind');
      version = previous.version + 1;
      await tx`update artifacts set title = ${v.title}, text_alt = ${v.text_alt}, spec = ${tx.json(v.spec as never)}, version = ${version}, message_id = ${ctx.messageId}, updated_at = now()
        where id = ${id} and workspace_id = ${ctx.workspaceId} and conversation_id = ${ctx.conversationId}`;
    } else {
      await tx`insert into artifacts (id, workspace_id, conversation_id, message_id, kind, title, text_alt, spec)
        values (${id}, ${ctx.workspaceId}, ${ctx.conversationId}, ${ctx.messageId}, ${v.kind}, ${v.title}, ${v.text_alt}, ${tx.json(v.spec as never)})`;
    }
    await tx`insert into artifact_versions (workspace_id, artifact_id, version, conversation_id, message_id, kind, title, text_alt, spec)
      values (${ctx.workspaceId}, ${id}, ${version}, ${ctx.conversationId}, ${ctx.messageId}, ${v.kind}, ${v.title}, ${v.text_alt}, ${tx.json(v.spec as never)})`;
    return { id, version };
  });
  // Emitted only after both head and version have committed.
  if (!ctx.signal.aborted) ctx.addPart({ type: 'artifact', artifactId: id, kind: v.kind, title: v.title, version: row.version });
  return { content: `Saved ${v.kind} visual "${v.title}"; artifactId=${id}, version=${row.version}. The visual is displayed in the reply.`, summary: `${v.title} · v${row.version}` };
}
registerTool({
  name: 'make_visual', label: 'Making a visual',
  description: 'Create a native diagram, chart, table, SVG or calculator. Spec shapes: mermaid/svg {source}; table {columns:[{key,label}],rows:[{key:value}]}; vega-lite is the chart spec with inline data.values; calc {inputs:[{name,label,min,max,step,default,control:"slider"|"number"}],outputs:[{name,label,expression,unit?,digits?}],chart?:vegaLiteSpec}. Calc chart plots output label/value rows. No URLs, HTML, scripts or Vega expressions. Always include title and text_alt.',
  inputSchema: z.toJSONSchema(NativeVisual) as Record<string, unknown>,
  async run(input, ctx) { const v = validate(input); if (v.kind === 'html') throw new Error('Use make_html_visual for interactive HTML'); return save(v, ctx); }
});
registerTool({
  name: 'update_visual', label: 'Updating a visual',
  description: 'Save a new immutable version of an existing visual in this conversation. Keep its kind and supply artifactId plus visual containing the full replacement {kind,title,text_alt,spec}.',
  inputSchema: z.toJSONSchema(Update) as Record<string, unknown>,
  async run(input, ctx) { const u = Update.parse(input); return save(validate(u.visual), ctx, u.artifactId); }
});

async function htmlAllowed(workspaceId: string) {
  const [row] = await sql`select data from settings where workspace_id = ${workspaceId}`;
  return row?.data?.allowInteractiveHtml === true;
}
registerTool({
  name: 'make_html_visual', label: 'Making an interactive widget',
  description: 'Create an opt-in self-contained HTML/CSS/JS widget: {kind:"html", title, text_alt, spec:{source}}. Max 100 KB. Inline scripts/styles only; no external URLs or imports. Never include secrets or copy private conversation data automatically. The user must click Run. Direct storage/connect APIs, forms, popups and top navigation are blocked; self-navigation is still possible. Optional window.nook.resize(height:120..800), nook.saveState(JSON <=8KB), nook.onState(callback). Only bounded widget state is restored. Prefer native make_visual when possible.',
  inputSchema: z.toJSONSchema(HtmlVisual) as Record<string, unknown>,
  available: ({ workspaceId }) => htmlAllowed(workspaceId),
  async run(input, ctx) { return save(validate(HtmlVisual.parse(input)), ctx); }
});

registerTool({
  name: 'update_html_visual', label: 'Updating an interactive widget',
  description: 'Replace an existing HTML visual with a complete validated version. Same sandbox restrictions as make_html_visual. Supply artifactId and visual {kind:"html",title,text_alt,spec:{source}}.',
  inputSchema: z.toJSONSchema(z.object({artifactId: Id, visual: HtmlVisual}).strict()) as Record<string, unknown>,
  available: ({workspaceId}) => htmlAllowed(workspaceId),
  async run(input, ctx) { const u = z.object({artifactId: Id, visual: HtmlVisual}).strict().parse(input); return save(validate(u.visual), ctx, u.artifactId); }
});
