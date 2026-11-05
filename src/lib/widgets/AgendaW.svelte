<script lang="ts">
  const items = [
    { t: '09:30', l: 'standup', who: 'hermes', now: false },
    { t: '11:00', l: 'review theming PR', who: 'atlas', now: true },
    { t: '14:00', l: 'release window', who: 'hermes', now: false },
    { t: '17:30', l: 'write the one-sentence pitch', who: 'juniper', now: false }
  ];
</script>
<div class="w"><div class="w-body">
  {#each items as e (e.t)}
    <div class="ev" class:now={e.now}><span class="tm">{e.t}</span><span class="bar"></span><span class="tx">{e.l}<small>via {e.who}</small></span></div>
  {/each}
</div></div>
<style>
  .ev { display: grid; grid-template-columns: 44px 2px 1fr; gap: 10px; padding: 6px 0; font-size: 13px; }
  .tm { font: 11.5px var(--mono); color: var(--fg-3); padding-top: 1px; }
  .bar { background: var(--line-2); border-radius: 2px; }
  .now .bar { background: var(--accent); } .now .tm { color: var(--accent); }
  .tx { display: flex; flex-direction: column; line-height: 1.35; }
  small { font: 10.5px var(--mono); color: var(--fg-3); }
</style>
