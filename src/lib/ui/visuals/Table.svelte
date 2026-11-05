<script lang="ts">
  import type { TableSpec } from './schema';
  let { spec }: { spec: TableSpec } = $props();
  let key = $state(''), reverse = $state(false);
  const rows = $derived.by(() => {
    if (!key) return spec.rows;
    return [...spec.rows].sort((a, b) => {
      const x = a[key], y = b[key];
      const result = x == null ? (y == null ? 0 : -1) : y == null ? 1 : typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
      return reverse ? -result : result;
    });
  });
  function sort(k: string) { if (key === k) reverse = !reverse; else { key = k; reverse = false; } }
</script>
<!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard scrolling for wide tables.) -->
<div class="scroll" tabindex="0" role="region" aria-label="Scrollable data table">
  <table>
    <thead><tr>{#each spec.columns as col}<th aria-sort={key === col.key ? (reverse ? 'descending' : 'ascending') : 'none'}><button type="button" onclick={() => sort(col.key)}>{col.label}<span aria-hidden="true">{key === col.key ? (reverse ? '↓' : '↑') : '↕'}</span></button></th>{/each}</tr></thead>
    <tbody>{#each rows as row}<tr>{#each spec.columns as col}<td class:num={typeof row[col.key] === 'number'}>{row[col.key] ?? '—'}</td>{/each}</tr>{/each}</tbody>
  </table>
</div>
<style>
  .scroll { overflow: auto; max-height: 420px; width: 100%; scrollbar-width: thin; }
  table { border-collapse: collapse; font: 12px/1.6 var(--mono); width: 100%; text-align: left; }
  th { position: sticky; top: 0; background: var(--ink); color: var(--fg-2); font-weight: 500; border-bottom: 1px solid var(--line); }
  th button { font: inherit; color: inherit; display: flex; gap: 18px; align-items: center; background: none; border: 0; width: 100%; padding: 10px 12px; text-align: left; cursor: pointer; white-space: nowrap; min-height: 44px; }
  th span { color: var(--accent); margin-left: auto; }
  td { padding: 10px 12px; color: var(--fg-2); border-bottom: 1px solid var(--line); white-space: nowrap; max-width: 420px; overflow: hidden; text-overflow: ellipsis; }
  .num { font-variant-numeric: tabular-nums; text-align: right; color: var(--fg); }
  tbody tr:hover { background: var(--hl); }
</style>
