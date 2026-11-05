<script lang="ts">
  import { parseMarkdown } from './markdown';
  import { copyText, haptic } from './util';
  import { toast } from './toast.svelte';

  let { text, streaming = false }: { text: string; streaming?: boolean } = $props();
  const blocks = $derived(parseMarkdown(text));
  const lastIdx = $derived(blocks.length - 1);
  const caret = '<span class="md-caret" aria-hidden="true"></span>';

  async function copy(code: string, e: MouseEvent) {
    const btn = e.currentTarget as HTMLButtonElement;
    const ok = await copyText(code);
    haptic();
    toast(ok ? 'Code copied' : 'Copy failed');
    btn.dataset.done = 'true';
    setTimeout(() => delete btn.dataset.done, 1400);
  }
</script>

<!-- Themeable through CSS variables: --md-font --md-gap --md-code-bg --md-code-fg --md-code-border --md-accent --md-quote --md-radius -->
<div class="md">
  {#each blocks as b, i (i)}
    {#if b.t === 'p'}
      <p>{@html b.html}{#if streaming && i === lastIdx}{@html caret}{/if}</p>
    {:else if b.t === 'h'}
      {#if b.level === 3}<h3>{@html b.html}</h3>{:else}<h4>{@html b.html}</h4>{/if}
    {:else if b.t === 'ul'}
      <ul>{#each b.items as it, j (j)}<li>{@html it}{#if streaming && i === lastIdx && j === b.items.length - 1}{@html caret}{/if}</li>{/each}</ul>
    {:else if b.t === 'ol'}
      <ol>{#each b.items as it, j (j)}<li>{@html it}{#if streaming && i === lastIdx && j === b.items.length - 1}{@html caret}{/if}</li>{/each}</ol>
    {:else if b.t === 'quote'}
      <blockquote>{@html b.html}</blockquote>
    {:else if b.t === 'code'}
      <figure class="md-code">
        <figcaption>
          <span>{b.lang}</span>
          <button type="button" class="md-copy" onclick={(e) => copy(b.code, e)} aria-label="Copy code">
            <span class="idle">Copy</span><span class="done">Copied</span>
          </button>
        </figcaption>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
        <pre tabindex="0"><code>{b.code}{#if streaming && i === lastIdx}<span class="md-caret" aria-hidden="true"></span>{/if}</code></pre>
      </figure>
    {/if}
  {/each}
  {#if streaming && blocks.length === 0}<p>{@html caret}</p>{/if}
</div>

<style>
  .md { font-family: var(--md-font, inherit); line-height: var(--md-lh, 1.6); overflow-wrap: anywhere; }
  .md :global(> *:first-child) { margin-top: 0; }
  .md :global(> *:last-child) { margin-bottom: 0; }
  .md :global(p), .md :global(ul), .md :global(ol), .md :global(blockquote), .md :global(figure) { margin: 0 0 var(--md-gap, 0.8em); }
  .md :global(h3), .md :global(h4) { margin: calc(var(--md-gap, 0.8em) * 1.3) 0 calc(var(--md-gap, 0.8em) * 0.5); line-height: 1.25; font-size: var(--md-h-size, 1.02em); font-weight: var(--md-h-weight, 650); letter-spacing: var(--md-h-tracking, 0); }
  .md :global(h4) { font-size: 0.95em; opacity: 0.85; }
  .md :global(ul), .md :global(ol) { padding-left: 1.3em; }
  .md :global(li) { margin: 0.25em 0; padding-left: 0.15em; }
  .md :global(li::marker) { color: var(--md-marker, var(--md-accent, currentColor)); }
  .md :global(strong) { font-weight: var(--md-strong, 650); }
  .md :global(a) { color: var(--md-accent, inherit); text-underline-offset: 3px; }
  .md :global(:not(pre) > code) { font-family: var(--md-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 0.88em; padding: 0.12em 0.4em; border-radius: 6px; background: var(--md-inline-bg, color-mix(in srgb, currentColor 9%, transparent)); }
  .md :global(blockquote) { padding: 0.1em 0 0.1em 1em; border-left: 2px solid var(--md-quote, var(--md-accent, currentColor)); color: var(--md-quote-fg, inherit); font-style: var(--md-quote-style, normal); }

  .md-code { border-radius: var(--md-radius, 12px); background: var(--md-code-bg, #0f1115); color: var(--md-code-fg, #e8eaf0); border: 1px solid var(--md-code-border, transparent); overflow: hidden; }
  .md-code figcaption { display: flex; justify-content: space-between; align-items: center; padding: 0 6px 0 14px; min-height: 36px; font: 600 11px/1 var(--md-mono, ui-monospace, monospace); letter-spacing: 0.06em; text-transform: uppercase; opacity: 0.8; }
  .md-copy { position: relative; min-width: 44px; min-height: 36px; padding: 0 10px; border: 0; border-radius: 8px; background: transparent; color: inherit; font: inherit; cursor: pointer; letter-spacing: inherit; text-transform: inherit; }
  .md-copy:hover { background: color-mix(in srgb, currentColor 12%, transparent); }
  .md-copy:focus-visible { outline: 2px solid var(--md-accent, currentColor); outline-offset: -2px; }
  .md-copy .done { display: none; }
  .md-copy:global([data-done='true']) .idle { display: none; }
  .md-copy:global([data-done='true']) .done { display: inline; }
  .md-code pre { margin: 0; padding: 4px 14px 14px; overflow-x: auto; font: 13px/1.6 var(--md-mono, ui-monospace, SFMono-Regular, Menlo, monospace); tab-size: 2; -webkit-overflow-scrolling: touch; }
  .md-code pre:focus-visible { outline: 2px solid var(--md-accent, currentColor); outline-offset: -2px; }

  .md :global(.md-caret), .md-code :global(.md-caret) { display: inline-block; width: 0.5em; height: 1.05em; margin-left: 2px; vertical-align: -0.18em; border-radius: 2px; background: var(--md-caret, currentColor); opacity: 0.7; animation: md-blink 1.05s steps(2, start) infinite; }
  @keyframes md-blink { to { visibility: hidden; } }
  @media (prefers-reduced-motion: reduce) { .md :global(.md-caret), .md-code :global(.md-caret) { animation: none; } }
  :global(html[data-motion='reduce']) .md :global(.md-caret), :global(html[data-motion='reduce']) .md-code :global(.md-caret) { animation: none; }
</style>
