import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/** Static output only: this is a design exploration with no backend. */
export default {
  preprocess: vitePreprocess(),
  kit: { adapter: adapter({ fallback: '200.html' }) }
};
