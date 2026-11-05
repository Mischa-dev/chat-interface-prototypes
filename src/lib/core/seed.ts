import type { Agent, Thread } from './types';

export const seedAgents = (): Agent[] => [
  { id: 'hermes', name: 'Hermes', handle: '@hermes', avatar: { kind: 'glyph', ch: 'H', hue: 255 }, hue: 265, role: 'Personal agent', bio: 'Runs errands across your tools: inbox, calendar, repos. Asks before anything irreversible.', modelId: 'opus', canCall: true, status: 'online', voice: 'brisk', tools: ['Calendar', 'Mail', 'GitHub', 'Files'] },
  { id: 'juniper', name: 'Juniper', handle: '@juniper', avatar: { kind: 'glyph', ch: 'J', hue: 150 }, hue: 140, role: 'Writing companion', bio: 'Edits gently, argues kindly. Remembers your style guide.', modelId: 'sonnet', canCall: true, status: 'idle', voice: 'warm', tools: ['Docs', 'Notes'] },
  { id: 'atlas', name: 'Atlas', handle: '@atlas', avatar: { kind: 'glyph', ch: 'A', hue: 205 }, hue: 205, role: 'Code agent', bio: 'Reads the codebase before it talks. Opens PRs, never merges them.', modelId: 'sol61', canCall: false, status: 'busy', voice: 'terse', tools: ['Terminal', 'GitHub', 'MCP'] },
  { id: 'moth', name: 'Moth', handle: '@moth', avatar: { kind: 'glyph', ch: 'M', hue: 30 }, hue: 35, role: 'Night-shift researcher', bio: 'Reads papers while you sleep. Leaves notes in the morning.', modelId: 'gem-pro', canCall: false, status: 'idle', voice: 'curious', tools: ['Web', 'Library'] }
];

const min = 60_000, hr = 60 * min, day = 24 * hr;

export function seedThreads(): Thread[] {
  const now = Date.now();
  const t = (ago: number) => now - ago;
  return [
    {
      id: 'new', kind: 'chat', title: 'New chat', members: [], messages: [], pinned: false, updatedAt: now, unread: 0
    },
    {
      id: 'palette', kind: 'chat', title: 'Palettes for a cozy pixel game', members: [], pinned: true, updatedAt: t(40 * min), unread: 0,
      messages: [
        { id: 'p1', author: 'me', text: 'I want a 16-colour palette for a cozy forest game. Dusk vibes, not too saturated.', at: t(44 * min), state: 'done' },
        { id: 'p2', author: 'assistant', modelId: 'opus', at: t(43 * min), state: 'done', thinkingMs: 4200,
          thoughts: ['Cozy usually means warm mids and soft darks', 'Keep two greens for foliage depth', 'Anchor the darkest colour in violet, not black'],
          text: `Here's a dusk palette that stays soft without going muddy.

### Ramp
- **Shadows:** \`#1b1736\` → \`#2a2050\` → \`#46295f\`
- **Foliage:** \`#2c4a3e\`, \`#4f7a5a\`, \`#86b07a\`
- **Warm light:** \`#d9695a\`, \`#f2955c\`, \`#f8c27a\`, \`#ffe2a1\`

A few rules that keep it cozy:
1. Never use pure black. The darkest tone is a violet, so shadows feel like evening rather than void.
2. Hue-shift every ramp: greens lean blue in shadow and yellow in light.
3. Keep saturation highest in the *midtones*. That's where the eye rests.

> If it looks too sweet, desaturate the pinks first.`
        },
        { id: 'p3', author: 'me', text: 'Love it. Can you give me the CSS variables?', at: t(41 * min), state: 'done' },
        { id: 'p4', author: 'assistant', modelId: 'opus', at: t(40 * min), state: 'done', thinkingMs: 900,
          text: `Sure, named by role so you can swap the ramp later:

\`\`\`css
:root {
  --shadow-1: #1b1736;
  --shadow-2: #2a2050;
  --leaf-1: #2c4a3e;
  --leaf-2: #4f7a5a;
  --glow-1: #f2955c;
  --glow-2: #ffe2a1;
}
\`\`\`

Want a matching UI palette for menus and dialogs too?`
        }
      ]
    },
    {
      id: 'flaky', kind: 'chat', title: 'Why is CI flaky on Tuesdays?', members: [], pinned: false, updatedAt: t(5 * hr), unread: 0,
      messages: [
        { id: 'f1', author: 'me', text: 'Our e2e suite fails roughly every Tuesday morning and passes on retry. Ideas?', at: t(5 * hr + 3 * min), state: 'done' },
        { id: 'f2', author: 'assistant', modelId: 'sol61', at: t(5 * hr), state: 'done', thinkingMs: 6100,
          thoughts: ['Weekly cadence points at scheduled jobs', 'Retry passing implies timing, not logic'],
          text: `A weekly pattern almost always means something *scheduled* is fighting your tests.

1. **A cron job** like a backup, vacuum or reindex that runs Monday night and is still going at 9am.
2. **Expiring fixtures**: a token or seeded date that is "7 days old" by Tuesday.
3. **Shared staging data** that another team resets weekly.

Quickest check: compare failing run timestamps against your scheduler logs. If they overlap, pin the suite to a fresh database.`
        }
      ]
    },
    {
      id: 'hermes', kind: 'persona', title: 'Hermes', members: ['hermes'], pinned: true, updatedAt: t(12 * min), unread: 2,
      messages: [
        { id: 'h1', author: 'me', text: 'Can you move my 3pm to tomorrow and let Sam know?', at: t(30 * min), state: 'done' },
        { id: 'h2', author: 'hermes', at: t(29 * min), state: 'done', thinkingMs: 1400, text: 'Done. Moved **Design sync** to tomorrow at 3:00 and sent Sam a short note. I kept the same room.' },
        { id: 'h3', author: 'hermes', at: t(12 * min), state: 'done', text: 'Heads up: your flight on Friday changed gates. I added the new one to your calendar.' },
        { id: 'h4', author: 'hermes', at: t(12 * min - 4000), state: 'done', text: 'Also, the invoice from the print shop is ready to pay. Want me to queue it for Friday?' }
      ]
    },
    {
      id: 'juniper', kind: 'persona', title: 'Juniper', members: ['juniper'], pinned: false, updatedAt: t(3 * hr), unread: 0,
      messages: [
        { id: 'j1', author: 'juniper', at: t(3 * hr + 10 * min), state: 'done', text: 'Morning. I read last night\'s draft. The middle section is lovely, but the opening is hiding its best line in paragraph three.' },
        { id: 'j2', author: 'me', text: 'Ha, which line?', at: t(3 * hr + 6 * min), state: 'done' },
        { id: 'j3', author: 'juniper', at: t(3 * hr), state: 'done', text: '"Every tool I love disappears when I use it." Start there. Everything before it is you clearing your throat.' }
      ]
    },
    {
      id: 'crew', kind: 'group', title: 'Build crew', members: ['hermes', 'atlas', 'juniper'], pinned: false, updatedAt: t(55 * min), unread: 0,
      messages: [
        { id: 'g1', author: 'me', text: 'Can we ship the theming system this week?', at: t(70 * min), state: 'done' },
        { id: 'g2', author: 'atlas', at: t(68 * min), state: 'done', text: 'Code is there. Two open PRs: tokens and the scene renderer. Tests pass, perf is fine below 60fps budget.' },
        { id: 'g3', author: 'juniper', at: t(66 * min), state: 'done', text: 'Docs need one more pass. The "rice" naming is fun but we should explain it in one sentence.' },
        { id: 'g4', author: 'hermes', at: t(55 * min), state: 'done', text: 'I blocked Thursday afternoon for the release and drafted the changelog. Ping me when it is merged.' }
      ]
    },
    {
      id: 'trip', kind: 'group', title: 'Trip council', members: ['juniper', 'moth', 'hermes'], pinned: false, updatedAt: t(2 * day), unread: 0,
      messages: [
        { id: 't1', author: 'me', text: 'Kyoto in April or Lisbon in May?', at: t(2 * day + 20 * min), state: 'done' },
        { id: 't2', author: 'moth', at: t(2 * day + 15 * min), state: 'done', text: 'Kyoto in early April is peak blossom, so it is gorgeous and crowded. Lisbon in May is warm, quieter, and cheaper.' },
        { id: 't3', author: 'juniper', at: t(2 * day + 12 * min), state: 'done', text: 'Which one would you write about afterwards? Pick that one.' },
        { id: 't4', author: 'hermes', at: t(2 * day), state: 'done', text: 'I can hold refundable fares for both until Sunday.' }
      ]
    },
    {
      id: 'shader', kind: 'chat', title: 'Dithering shader notes', members: [], pinned: false, updatedAt: t(4 * day), unread: 0,
      messages: [
        { id: 's1', author: 'me', text: 'Explain ordered dithering like I am five.', at: t(4 * day + 2 * min), state: 'done' },
        { id: 's2', author: 'assistant', modelId: 'haiku', at: t(4 * day), state: 'done', text: 'Imagine you only have black and white crayons but want grey. You colour a checkerboard: from far away it looks grey. Ordered dithering is a fixed, clever checkerboard pattern that decides which dots get which crayon.' }
      ]
    }
  ];
}
