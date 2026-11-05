<!-- Server mode: provider accounts (API keys) and the two model roles (default + small). -->
<script lang="ts">
  import CodingSettings from './t3/Settings.svelte';
  import { onMount } from 'svelte';
  import { api } from '../core/remote';
  import { models } from '../core/models';
  import { chat } from '../core/chat.svelte';
  import { toast } from '../core/toast.svelte';

  type Conn = { id: string; kind: string; label: string; hint: string | null; models: number };
  let conns = $state<Conn[]>([]);
  let kind = $state<'anthropic' | 'openai' | 'openai-compatible'>('anthropic');
  let key = $state('');
  let baseUrl = $state('');
  let label = $state('');
  let manual = $state('');
  let vision = $state(false);
  let busy = $state(false);
  let settings = $state<{ defaultModel?: string; smallModel?: string }>({});
  const list = $derived(models.filter((m) => m.id));

  async function refresh() {
    [conns, settings] = await Promise.all([api<Conn[]>('/api/connections'), api<{ defaultModel?: string; smallModel?: string }>('/api/settings')]);
  }
  onMount(() => { refresh().catch((e) => toast(e.message)); });

  async function add(e: SubmitEvent) {
    e.preventDefault();
    if ((kind !== 'openai-compatible' && !key.trim()) || busy) return;
    busy = true;
    try {
      await api('/api/connections', { method: 'POST', body: { kind, apiKey: key.trim(), label: label.trim() || undefined, ...(kind === 'openai-compatible' ? { baseUrl: baseUrl.trim(), manualModels: manual.split(',').map((id) => id.trim()).filter(Boolean).map((id) => ({ id, vision })) } : {}) }, retries: 0 });
      key = '';
      toast(kind === 'openai-compatible' ? 'Connection saved' : 'Key saved and verified');
      await refresh();
      await chat.remote?.loadModels();
    } catch (err) { toast((err as Error).message); } finally { busy = false; }
  }
  async function remove(c: Conn) {
    if (!confirm(`Remove ${c.label} (${c.hint})? Chats keep their history.`)) return;
    try { await api(`/api/connections/${c.id}`, { method: 'DELETE' }); await refresh(); await chat.remote?.loadModels(); } catch (err) { toast((err as Error).message); }
  }
  async function setRole(role: 'defaultModel' | 'smallModel', v: string) {
    try {
      settings = await api('/api/settings', { method: 'PATCH', body: { [role]: v } });
      if (role === 'defaultModel') chat.setModel(v);
    } catch (err) { toast((err as Error).message); }
  }
</script>

<h3>Connections</h3>
<div class="conns">
  {#each conns as c (c.id)}
    <div class="conn">
      <b>{c.label}</b><span class="d">{c.kind === 'mock' ? 'local test model' : c.hint}</span><span class="d">{c.models} model{c.models === 1 ? '' : 's'}</span>
      {#if c.kind !== 'mock'}<button type="button" class="x" aria-label="Remove {c.label}" onclick={() => remove(c)}>remove</button>{/if}
    </div>
  {:else}
    <p class="d">No connections yet. Add an API key to start chatting.</p>
  {/each}
</div>
<form class="add" onsubmit={add}>
  <select bind:value={kind} aria-label="Provider">
    <option value="anthropic">Anthropic</option>
    <option value="openai">OpenAI</option>
    <option value="openai-compatible">OpenAI compatible</option>
  </select>
  {#if kind === 'openai-compatible'}
    <input type="url" placeholder="Base URL · http://localhost:11434/v1" aria-label="Base URL" bind:value={baseUrl} required />
    <input placeholder="Label · local models" aria-label="Connection label" bind:value={label} />
    <input placeholder="Manual model ids, comma separated" aria-label="Manual model ids" bind:value={manual} />
    <label class="vision"><input type="checkbox" bind:checked={vision} /> Manual models support images</label>
  {/if}
  <input type="password" autocomplete="off" spellcheck="false" placeholder={kind === 'openai-compatible' ? 'API key (optional)' : 'API key'} bind:value={key} aria-label="API key" />
  <button type="submit" disabled={busy || (kind === 'openai-compatible' ? !baseUrl.trim() : !key.trim())}>{busy ? 'checking…' : 'add'}</button>
</form>
{#if kind === 'openai-compatible'}<p class="note">Owner endpoints may reach private/LAN services. Metadata, link-local and IPv6 ULA addresses are blocked. Discovered models default to text only; add a manual id and enable images to opt in.</p>{/if}
<p class="note">Keys are stored encrypted on the server. Manual-only endpoints are tested on their first generation.</p>

<h3>Models</h3>
<label class="role"><span>Default model<small>new chats start here</small></span>
  <select value={settings.defaultModel ?? ''} onchange={(e) => setRole('defaultModel', e.currentTarget.value)}>
    <option value="" disabled>choose…</option>
    {#each list as m (m.id)}<option value={m.id}>{m.name}</option>{/each}
  </select>
</label>
<label class="role"><span>Small model<small>titles, summaries, background jobs</small></span>
  <select value={settings.smallModel ?? ''} onchange={(e) => setRole('smallModel', e.currentTarget.value)}>
    <option value="" disabled>choose…</option>
    {#each list as m (m.id)}<option value={m.id}>{m.name}</option>{/each}
  </select>
</label>

<CodingSettings />

<style>
  h3 { margin: 24px 0 10px; font: 500 11.5px var(--mono); color: var(--fg-3); text-transform: lowercase; }
  h3:first-child { margin-top: 8px; }
  .d { color: var(--fg-3); font: 11.5px var(--mono); }
  .conns { display: flex; flex-direction: column; gap: 4px; }
  .conn { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; min-height: 40px; padding: 0 10px; border: 1px solid var(--line); border-radius: 8px; }
  .conn b { font-weight: 550; overflow-wrap: anywhere; }
  .conn .x { margin-left: auto; font: 11.5px var(--mono); color: var(--fg-3); padding: 6px 8px; border-radius: 6px; }
  .conn .x:hover { color: var(--danger); background: var(--hl); }
  .add { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .vision { display: flex; align-items: center; gap: 8px; font-size: 12px; }
  .vision input { height: auto; flex: none; }
  .add > input, .add > select, .add > .vision { flex: 1 1 100%; width: 100%; min-width: 0; }
  select, input { height: 38px; padding: 0 10px; border-radius: 8px; border: 1px solid var(--line-2); background: var(--hl); color: var(--fg); font: 13px var(--mono); }
  @media (pointer: coarse) { select, input { height: 44px; font-size: 16px; } }
  .add button { min-height: 38px; padding: 0 14px; border-radius: 8px; background: var(--accent); color: var(--accent-fg); font: 600 12.5px var(--mono); }
  @media (pointer: coarse) { .add button { min-height: 44px; } }
  .add button:disabled { opacity: 0.45; }
  .note { margin: 6px 0 0; font-size: 11.5px; color: var(--fg-3); }
  .role { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
  .role span { display: flex; flex-direction: column; font-size: 13px; }
  .role small { color: var(--fg-3); font-size: 11.5px; }
  .role select { max-width: 58%; }
</style>
