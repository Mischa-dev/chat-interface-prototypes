<script lang="ts">
  import type { CalcSpec } from './schema';
  import { compileExpression } from './expression';
  import Chart from './Chart.svelte';
  let { spec, onerror, values = $bindable<Record<string, number>>({}) }: { spec: CalcSpec; onerror: (error: string) => void; values?: Record<string, number> } = $props();
  const outputs = $derived.by(() => spec.outputs.map(o => {
    try { return { ...o, value: compileExpression(o.expression, spec.inputs.map(i => i.name))(values), error: '' }; }
    catch (e) { return { ...o, value: null, error: (e as Error).message }; }
  }));
  const chart = $derived(spec.chart ? { ...spec.chart, data: { values: outputs.filter(o => o.value !== null).map(o => ({ label: o.label, value: o.value })) } } : null);
  function change(name: string, raw: string) {
    const input = spec.inputs.find(i => i.name === name)!;
    const n = Number(raw);
    if (!raw.trim() || !Number.isFinite(n)) return;
    const stepped = input.min + Math.round((n - input.min) / input.step) * input.step;
    values[name] = Math.max(input.min, Math.min(input.max, Number(stepped.toPrecision(14))));
  }
</script>
<div class="calculator">
  <div class="inputs">
    {#each spec.inputs as input}
      <label><span>{input.label}<small>{input.min} – {input.max}</small></span>
        <div class="control">
          {#if input.control === 'slider'}<input aria-label={input.label} type="range" min={input.min} max={input.max} step={input.step} value={values[input.name] ?? input.default} oninput={e => change(input.name, e.currentTarget.value)} />{/if}
          <input aria-label="{input.label} value" type="number" min={input.min} max={input.max} step={input.step} value={values[input.name] ?? input.default} onchange={e => { change(input.name, e.currentTarget.value); e.currentTarget.value = String(values[input.name]); }} />
        </div>
      </label>
    {/each}
  </div>
  <div class="outputs" aria-live="polite">{#each outputs as o}<div><span>{o.label}</span><output title={o.error}>{o.value === null ? 'Outside range' : o.value.toLocaleString(undefined, { maximumFractionDigits: o.digits })}{#if o.value !== null && o.unit}<small>{o.unit}</small>{/if}</output></div>{/each}</div>
  {#if chart}<Chart spec={chart} {onerror} />{/if}
  <button type="button" class="reset" onclick={() => { values = Object.fromEntries(spec.inputs.map(i => [i.name, i.default])); }}>Reset inputs</button>
</div>
<style>
  .calculator { font: 12px/1.5 var(--mono); }
  .inputs { display: grid; gap: 18px; }
  label > span { color: var(--fg-2); display: flex; justify-content: space-between; gap: 8px; }
  small { font-size: 10px; color: var(--fg-3); }
  .control { display: flex; align-items: center; gap: 16px; margin-top: 6px; }
  input[type='range'] { accent-color: var(--accent); flex: 1; width: 0; min-height: 44px; }
  input[type='number'] { width: 100px; max-width: 100%; border: 1px solid var(--line); border-radius: 4px; color: var(--fg); background: var(--hl); font: inherit; padding: 10px; min-height: 44px; box-sizing: border-box; }
  .outputs { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 16px; border-top: 1px solid var(--line); margin-top: 18px; padding-top: 18px; }
  .outputs span { display: block; color: var(--fg-3); }
  output { color: var(--accent); font-size: 21px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  output small { margin-left: 6px; }
  .reset { border: 0; background: none; color: var(--fg-3); font: inherit; padding: 12px 0 0; cursor: pointer; min-height: 44px; }
  .reset:hover { color: var(--fg); }
</style>
