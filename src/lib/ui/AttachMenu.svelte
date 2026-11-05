<!--
  "Add content": smart suggestions first (clipboard, recent photos, recent files),
  then plain browse actions. Photos multi-select; everything else adds instantly.
-->
<script lang="ts">
  import Icon from './Icon.svelte';
  import { chat } from '../core/chat.svelte';
  import { snapshot } from '../scenes/snapshot';
  import { uid } from '../core/util';
  import { toast } from '../core/toast.svelte';
  import { ui } from './ui.svelte';
  import type { Attachment } from '../core/types';

  const photos = [
    { id: 'ph1', scene: 'sakura', seed: 3, name: 'IMG_4102.heic', ago: '2m' },
    { id: 'ph2', scene: 'tide', seed: 9, name: 'IMG_4101.heic', ago: '1h' },
    { id: 'ph3', scene: 'aurora', seed: 4, name: 'IMG_4099.heic', ago: '3h' },
    { id: 'ph4', scene: 'dusk', seed: 12, name: 'IMG_4093.heic', ago: 'Yesterday' },
    { id: 'ph5', scene: 'rain', seed: 2, name: 'IMG_4090.heic', ago: 'Yesterday' },
    { id: 'ph6', scene: 'ember', seed: 5, name: 'IMG_4088.heic', ago: 'Mon' }
  ].map((p) => ({ ...p, src: snapshot(p.scene, p.seed, 120, 120) }));
  const clip = { name: 'Screenshot 2026-11-05 at 21.14', src: snapshot('drift', 1, 160, 100), ago: 'Copied 1 min ago' };
  const files = [
    { name: 'launch-plan.pdf', meta: 'PDF · 1.2 MB · Downloads', icon: 'file' },
    { name: 'palette.aseprite', meta: 'Aseprite · 48 KB · Desktop', icon: 'image' },
    { name: 'notes.md', meta: 'Markdown · 3 KB · edited 10m ago', icon: 'list' }
  ];

  let picked = $state<string[]>([]);
  let more = $state(false);
  let photoInput: HTMLInputElement, fileInput: HTMLInputElement, camInput: HTMLInputElement;

  const add = (a: Omit<Attachment, 'id'>) => chat.addPending({ id: uid('a'), ...a });
  function addClip() { add({ kind: 'image', name: clip.name, meta: 'From clipboard', thumb: `url(${clip.src})` }); ui.close(); }
  function addFile(f: (typeof files)[number]) { add({ kind: 'file', name: f.name, meta: f.meta.split(' · ').slice(0, 2).join(' · ') }); ui.close(); }
  function toggle(id: string) { picked = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]; }
  function addPicked() {
    for (const p of photos.filter((x) => picked.includes(x.id))) add({ kind: 'image', name: p.name, meta: 'Photo', thumb: `url(${p.src})` });
    ui.close();
  }
  function fromInput(e: Event) {
    const list = (e.currentTarget as HTMLInputElement).files;
    if (!list?.length) return;
    if (chat.remote) { chat.remote.upload(Array.from(list)); (e.currentTarget as HTMLInputElement).value = ''; ui.close(); return; }
    for (const f of Array.from(list)) {
      const img = f.type.startsWith('image/');
      add({ kind: img ? 'image' : 'file', name: f.name, meta: `${(f.size / 1024).toFixed(0)} KB`, thumb: img ? `url(${URL.createObjectURL(f)})` : undefined });
    }
    ui.close();
  }
  function link() {
    const u = prompt('Paste a link');
    if (u) { add({ kind: 'link', name: u.replace(/^https?:\/\//, '').slice(0, 40), meta: 'Link' }); ui.close(); }
  }
  const actions = [
    { id: 'photos', icon: 'image', label: 'Photos', run: () => photoInput.click() },
    { id: 'files', icon: 'file', label: 'Files', run: () => fileInput.click() },
    { id: 'camera', icon: 'camera', label: 'Camera', run: () => camInput.click() },
    { id: 'shot', icon: 'scan', label: 'Screenshot', run: () => { add({ kind: 'image', name: 'Screen capture', meta: 'Just now', thumb: `url(${snapshot('dusk', 30, 160, 100)})` }); ui.close(); } },
    { id: 'link', icon: 'link', label: 'Link', run: link },
    { id: 'agent', icon: 'agent', label: 'From agent', run: () => { toast('Agent outputs will appear here (mock)'); } }
  ];
</script>

<div class="am">
  <div class="body scroll-thin" data-scroll>
    {#if ui.mobile}<h2 class="ttl">Add to message</h2>{/if}
    {#if !chat.remote}
    <button class="clip" type="button" onclick={addClip}>
      <span class="cthumb" style:background-image="url({clip.src})"></span>
      <span class="ct"><b>Paste screenshot</b><small>From clipboard · {clip.ago.replace('Copied ', '')}</small></span>
      <Icon name="plus" size={18} />
    </button>

    <span class="lbl">Recent photos</span>
    <div class="photos" data-nodrag>
      {#each photos as p (p.id)}
        <button type="button" class="ph" aria-pressed={picked.includes(p.id)} aria-label="Photo {p.name}, {p.ago}" onclick={() => toggle(p.id)}>
          <img src={p.src} alt="" />
          <span class="sel">{#if picked.includes(p.id)}<Icon name="check" size={12} stroke={3} />{/if}</span>
        </button>
      {/each}
    </div>

    {/if}
    <div class="primary">
      {#each actions.slice(0, 3) as a (a.id)}
        <button type="button" class="act" onclick={a.run}><Icon name={a.icon} size={20} /><span>{a.label}</span></button>
      {/each}
    </div>

    {#if !chat.remote}
    <button type="button" class="more" aria-expanded={more} onclick={() => (more = !more)}>
      <span>More</span><span class="chev"><Icon name="down" size={16} /></span>
    </button>
    {#if more}
      <div class="morelist">
        {#each actions.slice(3) as a (a.id)}
          <button type="button" class="row" onclick={a.run}><Icon name={a.icon} size={18} /><span>{a.label}</span></button>
        {/each}
        {#each files as f (f.name)}
          <button type="button" class="row" onclick={() => addFile(f)}><Icon name={f.icon} size={18} /><span class="ct"><b>{f.name}</b><small>{f.meta}</small></span></button>
        {/each}
      </div>
    {/if}
    {/if}
  </div>
  {#if picked.length}
    <div class="foot">
      <button type="button" class="addbtn" onclick={addPicked}>Add {picked.length} photo{picked.length > 1 ? 's' : ''}</button>
    </div>
  {/if}
  <input bind:this={photoInput} type="file" accept="image/*" multiple hidden onchange={fromInput} />
  <input bind:this={fileInput} type="file" multiple hidden onchange={fromInput} />
  <input bind:this={camInput} type="file" accept="image/*" capture="environment" hidden onchange={fromInput} />
</div>

<style>
  .am { display: flex; flex-direction: column; min-height: 0; max-height: inherit; }
  .body { overflow-y: auto; padding: 8px 12px 12px; overscroll-behavior: contain; }
  .ttl { margin: 0; padding: 0 4px 12px; font: 600 14px/24px var(--mono); }
  .lbl { display: block; margin: 16px 4px 8px; font: 500 11.5px var(--mono); color: var(--fg-3); text-transform: lowercase; }
  .clip { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 56px; padding: 8px 12px 8px 8px; border-radius: 12px; background: var(--hl); text-align: left; color: var(--fg-2); transition: background var(--t1); }
  .clip:hover { background: var(--hl-2); }
  .cthumb { width: 52px; height: 36px; border-radius: 8px; background-size: cover; image-rendering: pixelated; box-shadow: 0 0 0 1px var(--line); flex: none; }
  .ct { flex: 1; display: flex; flex-direction: column; min-width: 0; color: var(--fg); }
  .ct b { font-weight: 550; font-size: var(--t-label); line-height: 20px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .ct small { font-size: var(--t-sec); line-height: 18px; color: var(--fg-3); }
  .photos { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; scroll-snap-type: x mandatory; margin: 0 -12px; padding: 0 12px; }
  .ph { position: relative; flex: none; width: 76px; height: 76px; border-radius: 10px; overflow: hidden; scroll-snap-align: start; transition: transform var(--t2) var(--ease-out); }
  .ph img { width: 100%; height: 100%; object-fit: cover; image-rendering: pixelated; display: block; transition: filter var(--t2); }
  .ph[aria-pressed='true'] img { filter: brightness(0.7); }
  .ph[aria-pressed='true'] { transform: scale(0.94); }
  .sel { position: absolute; top: 6px; right: 6px; width: 20px; height: 20px; border-radius: 50%; border: 1.5px solid rgb(255 255 255 / 0.9); display: grid; place-items: center; background: rgb(0 0 0 / 0.2); color: #111; }
  [aria-pressed='true'] .sel { background: white; }
  .primary { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 16px; }
  .act { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; height: 72px; border-radius: 12px; background: var(--hl); font-size: var(--t-sec); color: var(--fg-2); transition: background var(--t1), transform var(--t2) var(--ease-out); }
  .act :global(svg) { color: var(--fg); }
  .act:hover { background: var(--hl-2); }
  .act:active { transform: scale(0.97); }
  .more { display: flex; align-items: center; justify-content: space-between; width: 100%; min-height: 44px; margin-top: 8px; padding: 0 6px; font-size: var(--t-sec); color: var(--fg-2); }
  .chev { display: grid; transition: transform var(--t2) var(--ease-out); }
  .more[aria-expanded='true'] .chev { transform: rotate(180deg); }
  .morelist { display: flex; flex-direction: column; }
  .row { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 6px 8px; border-radius: 10px; text-align: left; font-size: var(--t-label); color: var(--fg); transition: background var(--t1); }
  .row :global(svg) { color: var(--fg-2); flex: none; }
  .row:hover { background: var(--hl); }
  .foot { padding: 10px 12px; border-top: 1px solid var(--line); }
  .addbtn { width: 100%; height: 48px; border-radius: 12px; background: var(--fg); color: var(--ink); font-weight: 600; font-size: 15px; }
</style>
