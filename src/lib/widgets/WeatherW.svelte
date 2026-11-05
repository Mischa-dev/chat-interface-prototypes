<script lang="ts">
  let { props }: { props: Record<string, unknown> } = $props();
  const place = $derived((props.place as string) || 'Lisbon');
  const f = $derived(!!props.f);
  const t = (c: number) => (f ? Math.round(c * 1.8 + 32) : c);
  const hours = [['now', 17, '☾'], ['21', 16, '☁'], ['00', 14, '☂'], ['03', 13, '☂'], ['06', 13, '☁'], ['09', 16, '☀']] as const;
</script>
<div class="wx">
  <div class="top"><b>{t(17)}°</b><span><em>{place.toLowerCase()}</em>clear, light wind · h {t(19)}° l {t(12)}°</span></div>
  <div class="hrs">{#each hours as [h, c, ic] (h)}<span><i>{h}</i><em>{ic}</em>{t(c)}°</span>{/each}</div>
</div>
<style>
  .wx { height: 100%; display: flex; flex-direction: column; justify-content: space-between; padding: 12px; font-family: var(--mono); }
  .top { display: flex; align-items: center; gap: 12px; }
  b { font-size: 34px; font-weight: 300; letter-spacing: -0.04em; color: var(--fg); }
  .top span { display: flex; flex-direction: column; font-size: 11.5px; color: var(--fg-3); }
  .top em { font-style: normal; color: var(--fg); font-size: 12.5px; }
  .hrs { display: flex; justify-content: space-between; font-size: 11px; color: var(--fg-2); margin-top: 10px; }
  .hrs span { display: flex; flex-direction: column; align-items: center; gap: 2px; }
  .hrs i { font-style: normal; color: var(--fg-3); } .hrs em { font-style: normal; color: var(--accent); }
</style>
