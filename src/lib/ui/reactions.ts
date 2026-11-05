/* Message reactions. Values stay the emoji (portable, already in saved chats);
 * the UI paints them as monochrome line icons so they match the rest of the chrome. */
import type { IconName } from './Icon.svelte';

export const REACTIONS: { v: string; icon: IconName; label: string }[] = [
  { v: '❤️', icon: 'heart', label: 'Love' },
  { v: '👍', icon: 'thumb', label: 'Like' },
  { v: '😂', icon: 'laugh', label: 'Funny' },
  { v: '🔥', icon: 'flame', label: 'Fire' },
  { v: '✨', icon: 'spark', label: 'Sparkle' },
  { v: '🤔', icon: 'think', label: 'Hmm' }
];
const BY = new Map(REACTIONS.map((r) => [r.v, r]));
export const reaction = (v: string) => BY.get(v);
