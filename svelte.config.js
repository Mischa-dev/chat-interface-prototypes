import adapterNode from '@sveltejs/adapter-node';
import adapterStatic from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** Default: a Node server (UI + API). NOOK_STATIC=1 builds the old mock-only static demo. */
const adapter = process.env.NOOK_STATIC === '1' ? adapterStatic({ fallback: '200.html' }) : adapterNode({ out: 'build' });

export default {
  preprocess: vitePreprocess(),
  kit: { adapter }
};
