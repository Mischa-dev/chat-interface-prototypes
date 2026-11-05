<script lang="ts">
  import App from '$lib/ui/App.svelte';
  let { data } = $props();
</script>

<svelte:head><title>nook</title></svelte:head>
{#if data.mode === 'signed-out' || data.mode === 'error'}
  <main class="gate">
    <p class="t">{data.mode === 'signed-out' ? 'Signed out' : 'Can’t reach nook'}</p>
    <p class="d">{data.mode === 'signed-out' ? 'Your session ended. Reload to sign in again.' : data.error}</p>
    <button type="button" onclick={() => location.reload()}>Reload</button>
  </main>
{:else}
  <App />
{/if}

<style>
  .gate { position: fixed; inset: 0; display: grid; place-content: center; gap: 10px; text-align: center; background: #0a0b12; color: #e8e6ef; font: 14px ui-monospace, monospace; }
  .t { font-size: 15px; margin: 0; }
  .d { color: #8b88a0; margin: 0 0 8px; max-width: 34ch; }
  button { justify-self: center; padding: 10px 18px; border-radius: 8px; border: 1px solid #ffffff2e; background: none; color: inherit; font: inherit; }
</style>
