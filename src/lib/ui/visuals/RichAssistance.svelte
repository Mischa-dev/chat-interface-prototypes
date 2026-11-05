<script lang="ts">
  import { onMount } from 'svelte';
  import { api } from '$lib/core/remote';
  let html = $state(false), push = $state(false), subscribed = $state(false), busy = $state(false), message = $state(''), supported = $state(false);
  let registration: ServiceWorkerRegistration | undefined;
  onMount(() => {
    supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && isSecureContext;
    void api<{ allowInteractiveHtml?: boolean; webPushEnabled?: boolean }>('/api/settings').then(s => { html = s.allowInteractiveHtml === true; push = s.webPushEnabled === true; }).catch(e => { message = e.message; });
    if (supported) void navigator.serviceWorker.getRegistration('/').then(async r => { registration = r; subscribed = !!await r?.pushManager.getSubscription(); }).catch(() => {});
  });
  async function setting(key: 'allowInteractiveHtml' | 'webPushEnabled', value: boolean) {
    busy = true; message = '';
    try { await api('/api/settings', { method: 'PATCH', body: { [key]: value } }); if (key === 'allowInteractiveHtml') html = value; else push = value; }
    catch (e) { message = (e as Error).message; } finally { busy = false; }
  }
  async function subscribe() {
    busy = true; message = '';
    try {
      // Permission request stays in the direct click gesture (required on iOS).
      if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications are blocked. Allow them in browser settings.');
      registration = await navigator.serviceWorker.register('/push-sw.js', { scope: '/', updateViaCache: 'none' });
      // No caching worker. First install must become active before PushManager.subscribe.
      if (!registration.active) await new Promise<void>((resolve, reject) => {
        const worker = registration!.installing ?? registration!.waiting;
        if (!worker) { reject(new Error('Worker not available. Reopen nook after signing in.')); return; }
        const timer = setTimeout(() => reject(new Error('Worker activation timed out. Reopen nook after signing in.')), 15000);
        const check = () => { if (worker.state === 'activated') { clearTimeout(timer); resolve(); } if (worker.state === 'redundant') { clearTimeout(timer); reject(new Error('Worker install failed')); } };
        worker.addEventListener('statechange', check); check();
      });
      const keys = await api<{ publicKey: string }>('/api/push');
      const bytes = Uint8Array.from(atob(keys.publicKey.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      const sub = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes });
      await api('/api/push', { method: 'POST', body: sub.toJSON() });
      subscribed = true; push = true; message = 'This device is subscribed. Notifications show a private, generic update.';
    } catch (e) { message = (e as Error).message; } finally { busy = false; }
  }
  async function unsubscribe() {
    busy = true; message = '';
    try {
      const sub = await registration?.pushManager.getSubscription();
      if (sub) { await api('/api/push', { method: 'DELETE', body: { endpoint: sub.endpoint } }); await sub.unsubscribe(); }
      subscribed = false; message = 'This device is unsubscribed.';
    } catch (e) { message = (e as Error).message; } finally { busy = false; }
  }
</script>
<section aria-label="Richer assistance settings">
  <h3>Interactive visuals</h3>
  <label><input type="checkbox" checked={html} disabled={busy} onchange={e => setting('allowInteractiveHtml', e.currentTarget.checked)} />Allow interactive HTML visuals</label>
  <p>Off by default. Enables model-written code in an opaque sandbox. Each widget needs a Run click. Do not enter secrets; a widget can navigate itself or freeze this tab.</p>
  <h3>Notifications</h3>
  <label><input type="checkbox" checked={push} disabled={busy} onchange={e => setting('webPushEnabled', e.currentTarget.checked)} />Web Push for this workspace</label>
  <p>iPhone / iPad: Add to Home Screen first, then open nook there to subscribe. Requires iOS 16.4 or later.</p>
  {#if supported}<button type="button" disabled={busy} onclick={subscribed ? unsubscribe : subscribe}>{subscribed ? 'Unsubscribe this device' : 'Subscribe this device'}</button>
  {:else}<p>This browser does not offer Web Push here. Use HTTPS and a supported browser or home-screen app.</p>{/if}
  {#if message}<p role="status">{message}</p>{/if}
</section>
<style>
  section { margin:20px 0; color:var(--fg); font:11px/1.6 var(--mono); }
  h3 { color:var(--fg-2); font:11px var(--mono); margin:20px 0 12px; }
  label { display:flex; gap:10px; align-items:center; min-height:36px; }
  p { color:var(--fg-3); font-size:10px; }
  button { color:var(--fg); border:1px solid var(--line); border-radius:5px; padding:10px; min-height:44px; background:var(--glass); font:11px var(--mono); cursor:pointer; }
</style>
