<!-- One tool call inside a reply: quiet mono chip, spinner while running. -->
<script lang="ts">
  import type { PartProps } from './registry';
  let { part }: PartProps = $props();
  const status = $derived(String(part.status ?? 'done'));
  const label = $derived(String(part.label ?? part.name ?? 'tool'));
  const summary = $derived(part.summary ? String(part.summary) : '');
</script>

<span class="chip" data-status={status} title={String(part.name ?? '')}>
  <i class="dot" aria-hidden="true"></i>
  <span class="l">{label}</span>{#if summary}<span class="s">· {summary}</span>{/if}
  <span class="sr">{status === 'running' ? 'running' : status === 'error' ? 'failed' : 'done'}</span>
</span>

<style>
  .chip { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding: 3px 9px 3px 7px; border-radius: 6px; border: 1px solid var(--line); background: var(--hl); font: 500 11px var(--mono); color: var(--fg-3); }
  .l { color: var(--fg-2); white-space: nowrap; }
  .s { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--ok); flex: none; }
  .chip[data-status='running'] .dot { background: var(--accent); animation: pulse 1s ease-in-out infinite; }
  .chip[data-status='error'] .dot { background: var(--danger); }
  .chip[data-status='error'] .s { color: color-mix(in srgb, var(--danger) 80%, var(--fg-2)); }
  @keyframes pulse { 50% { opacity: 0.3; } }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
</style>
