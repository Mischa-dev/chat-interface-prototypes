/* Canned replies for the mock backend, picked by keyword. */
import type { Artifact } from './types';

export interface Plan { text: string; thoughts: string[]; artifact?: Omit<Artifact, 'id' | 'progress'> }

const generic: Plan[] = [
  { thoughts: ['Figuring out what you actually need', 'Keeping it short'], text: `Good question. Short version: start with the smallest thing that could work, look at it, then decide.\n\nIf you tell me a bit more about the constraints, like time, budget or who it's for, I can be more specific.` },
  { thoughts: ['Listing the options', 'Ranking them by effort'], text: `Three ways to go about it:\n\n1. **Quick:** do it by hand once and see if it matters.\n2. **Solid:** write a tiny script and keep it in the repo.\n3. **Fancy:** build it into the app properly with settings.\n\nI'd start with the first one and only move up when it starts to hurt.` },
  { thoughts: ['Checking what I know about this', 'Separating facts from guesses'], text: `Here's how I'd think about it:\n\n- What do you *expect* to happen?\n- What *actually* happens?\n- What changed most recently?\n\nThe answer is almost always hiding in the third question.` }
];

const keyed: [RegExp, Plan][] = [
  [/palette|colou?r/i, { thoughts: ['Pulling colours from the current scene', 'Balancing light and dark'], artifact: { kind: 'palette', title: 'Scene palette' }, text: `I built you a little palette tool. It pulls a ramp from the current scene, and you can click any swatch to copy it.\n\nIt's live, so change the scene and open it again.` }],
  [/timer|pomodoro|focus/i, { thoughts: ['A focus timer needs one big number', 'Keep the controls obvious'], artifact: { kind: 'timer', title: 'Focus timer' }, text: `Here's a focus timer: 25 minutes, with a soft chime when it ends. Start it and I'll stay out of your way.` }],
  [/todo|checklist|plan|steps/i, { thoughts: ['Breaking it into small steps', 'Putting the scary one first'], artifact: { kind: 'checklist', title: 'Launch checklist' }, text: `I turned that into a checklist you can tick off. The hardest item is first on purpose: do it while you have the most energy.` }],
  [/code|bug|error|build|test/i, { thoughts: ['Reading the error carefully', 'Thinking about what changed'], text: `Let's narrow it down:\n\n\`\`\`bash\ngit bisect start\ngit bisect bad HEAD\ngit bisect good v1.4.0\n\`\`\`\n\nRun your failing test at each step. It's boring, but it finds the culprit in about log₂(n) tries.` }],
  [/hello|hey|hi\b|yo\b/i, { thoughts: ['Saying hi back'], text: `Hey! What are we making today?` }]
];

let g = 0;
export function planFor(prompt: string): Plan {
  for (const [re, p] of keyed) if (re.test(prompt)) return p;
  return generic[g++ % generic.length];
}

const personaLines: Record<string, string[]> = {
  hermes: ['On it. I will report back here when it is done.', 'Done. Anything else while I have your calendar open?', 'Queued that for tomorrow morning so it does not interrupt you tonight.'],
  juniper: ['Mm, I like where this is going. Can I push on one word?', 'Try reading it out loud. The rhythm will tell you where it sags.', 'Cut the first sentence. It is scaffolding.'],
  atlas: ['Checked the repo. Two call sites, both safe to change. PR incoming.', 'Repro is green locally. I will add a regression test before touching anything.', 'The diff is 14 lines. Want me to open it as a draft?'],
  moth: ['Found three papers on that. The 2024 one is the most careful; the others overclaim.', 'Interesting! The short answer is "it depends on the season", and I can show you why.', 'Leaving a longer note for the morning, with sources.']
};
const pc: Record<string, number> = {};
export function personaReply(agentId: string): Plan {
  const lines = personaLines[agentId] ?? generic.map((x) => x.text);
  const i = (pc[agentId] = ((pc[agentId] ?? -1) + 1) % lines.length);
  return { thoughts: [], text: lines[i] };
}

export const steerAcks = ['Got it, adjusting.', 'Okay, switching direction.', 'Noted, folding that in.'];
