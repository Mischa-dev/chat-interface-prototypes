<script lang="ts">
  import { snapshot } from '../scenes/snapshot';
  let { props }: { props: Record<string, unknown> } = $props();
  const src = $derived(snapshot((props.scene as string) || 'sakura', 5, 160, 120));
</script>
<div class="im"><img {src} alt="" /></div>
<style>
  .im { height: 100%; padding: 8px; } img { width: 100%; height: 100%; object-fit: cover; image-rendering: pixelated; border-radius: 3px; display: block; }
</style>
