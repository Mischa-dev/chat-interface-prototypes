export const ssr = false;
export const prerender = false;

import { chat } from '$lib/core/chat.svelte';
import { detectServer } from '$lib/core/remote';

/** pick the mode before anything renders: a nook server (real models) or the local mock demo */
export const load = async () => {
  const s = await detectServer();
  if (s === 'unauthorized') return { mode: 'signed-out' as const };
  if (s) {
    try {
      await chat.bootRemote(s);
      return { mode: 'server' as const };
    } catch (e) {
      return { mode: 'error' as const, error: (e as Error).message };
    }
  }
  chat.bootMock();
  return { mode: 'mock' as const };
};
