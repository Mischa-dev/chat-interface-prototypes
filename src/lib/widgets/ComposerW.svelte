<script lang="ts">
  import Composer from '../ui/Composer.svelte';
  let { props, phone = false }: { props: Record<string, unknown>; phone?: boolean } = $props();
</script>
<div class="cw" style:--bw={props.column ? undefined : '100%'}>
  <Composer variant={(props.variant as 'line' | 'box' | 'pill') ?? 'line'} hints={!!props.hints && !phone} prompt={(props.prompt as string) || '›'} model={props.variant === 'pill' || !!props.model} />
</div>
<style>
  .cw { padding: 6px 0 max(8px, env(safe-area-inset-bottom, 0px)); }
  :global(.frame:not([data-style='none'])) > .cw { padding: 0; }
</style>
