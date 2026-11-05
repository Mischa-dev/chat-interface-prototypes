<script lang="ts">
  import { onMount } from 'svelte';
  import { boundedState, htmlDocument, parseHtmlMessage } from './html-protocol';
  let { source, title, stateKey }: { source: string; title: string; stateKey: string } = $props();
  let allowed = $state(false), running = $state(false), generation = $state(0), height = $state(280), status = $state('');
  let frame = $state<HTMLIFrameElement>();
  let port: MessagePort | undefined;
  let savedState: unknown = null;
  let nonce = '', messages = 0, windowStart = 0;
  const doc = $derived(htmlDocument(source));
  onMount(() => {
    void fetch('/api/settings').then(r => r.ok ? r.json() : {}).then(s => { allowed = (s as { allowInteractiveHtml?: boolean }).allowInteractiveHtml === true; }).catch(() => {});
    try { const saved = JSON.parse(localStorage.getItem(`nook.html.${stateKey}`) ?? 'null'); if (boundedState(saved)) savedState = saved; } catch { /* no saved state */ }
    return () => port?.close();
  });
  function stop() { port?.close(); port = undefined; running = false; status = 'Stopped'; }
  function start() { stop(); nonce = crypto.randomUUID(); generation++; height = 280; status = ''; running = true; }
  function connect() {
    // Any subsequent load (including self-navigation) revokes the bridge and removes the frame.
    if (port) { stop(); status = 'Frame navigated; stopped'; return; }
    const channel = new MessageChannel();
    port = channel.port1; messages = 0; windowStart = Date.now();
    port.onmessage = event => {
      if (Date.now() - windowStart > 1000) { messages = 0; windowStart = Date.now(); }
      if (++messages > 60) { stop(); status = 'Too many messages; stopped'; return; }
      const message = parseHtmlMessage(event.data, nonce);
      if (!message) return;
      if (message.type === 'resize') height = message.height;
      else { savedState = message.state; try { localStorage.setItem(`nook.html.${stateKey}`, JSON.stringify(savedState)); } catch { status = 'State could not be saved'; } }
    };
    port.start();
    frame?.contentWindow?.postMessage({ type: 'nook-init', nonce }, '*', [channel.port2]);
    port.postMessage({ type: 'state', nonce, state: savedState });
  }
</script>
<div class="html-visual">
  <div class="controls"><span class="badge">interactive · sandboxed</span>
    {#if allowed}<button type="button" onclick={start}>{running ? 'Reload' : 'Run widget'}</button><button type="button" onclick={stop} disabled={!running}>Stop</button>{/if}
  </div>
  {#if running}{#key generation}<iframe bind:this={frame} title={title} sandbox="allow-scripts" allow="camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'; fullscreen 'none'" referrerpolicy="no-referrer" srcdoc={doc} style:height="{height}px" onload={connect}></iframe>{/key}
  {:else}<p>{status || (allowed ? 'Model-written code. Run only if you trust this widget; do not enter secrets. Code can navigate itself or freeze this tab.' : 'Interactive HTML is disabled. Enable it in Customize → Chat.')}</p>{/if}
</div>
<style>
  .controls { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:10px; }
  .badge { color:var(--accent); font:10px var(--mono); margin-right:auto; }
  button { font:11px var(--mono); color:var(--fg); background:var(--glass); border:1px solid var(--line); border-radius:4px; min-height:36px; padding:6px 12px; cursor:pointer; }
  button:disabled { opacity:.4; cursor:default; }
  iframe { width:100%; border:1px solid var(--line); border-radius:6px; background:#171321; }
  p { font:11px/1.7 var(--mono); color:var(--fg-3); }
  @media(max-width:600px) { button { min-height:44px; } }
</style>
