/* Widget registry: metadata + settings schema. Components are mapped in WidgetHost.svelte.
 * Adding a widget = add an entry here + a component in src/lib/widgets (extension point). */
import type { WidgetType, FrameStyle } from './layout';

export type Setting =
  | { key: string; label: string; kind: 'toggle' }
  | { key: string; label: string; kind: 'select'; options: { v: string; l: string }[]; default?: string }
  | { key: string; label: string; kind: 'text'; placeholder?: string }
  | { key: string; label: string; kind: 'items'; options: { v: string; l: string }[] };

export interface WidgetMeta {
  type: WidgetType;
  name: string;
  icon: string;
  desc: string;
  frame: FrameStyle;
  /** at most one per layout (e.g. composer) */
  single?: boolean;
  settings: Setting[];
  float: { w: number; h: number };
  /** minimum px size so content never clips (floats + dividers respect it) */
  min?: { w: number; h: number };
}

const statusItems = [
  { v: 'menu', l: 'Menu' }, { v: 'workspaces', l: 'Workspaces' }, { v: 'crumb', l: 'Thread' }, { v: 'spacer', l: '— spacer —' },
  { v: 'model', l: 'Model' }, { v: 'ctx', l: 'Context %' }, { v: 'rate', l: 'Tokens/s' }, { v: 'agents', l: 'Agents' },
  { v: 'queue', l: 'Queue' }, { v: 'scene', l: 'Scene' }, { v: 'clock', l: 'Clock' }, { v: 'readouts', l: 'Readouts (panel)' }, { v: 'new', l: 'New chat' }
];

export const registry: Record<WidgetType, WidgetMeta> = {
  log: { min: { w: 320, h: 200 }, type: 'log', name: 'Conversation', icon: 'list', desc: 'The chat log.', frame: 'none', float: { w: 40, h: 60 }, settings: [
    { key: 'thread', label: 'Thread', kind: 'select', options: [{ v: 'active', l: 'Active thread' }] },
    { key: 'style', label: 'Style', kind: 'select', options: [{ v: '', l: 'Follow theme' }, { v: 'log', l: 'Log' }, { v: 'minimal', l: 'Minimal' }, { v: 'bubbles', l: 'Bubbles' }, { v: 'terminal', l: 'Terminal' }, { v: 'cards', l: 'Cards' }] },
    { key: 'column', label: 'Centered column', kind: 'toggle' }
  ] },
  composer: { min: { w: 320, h: 56 }, type: 'composer', name: 'Command line', icon: 'send', desc: 'Where you type. Send, steer, queue, voice, attach.', frame: 'none', single: true, float: { w: 40, h: 12 }, settings: [
    { key: 'variant', label: 'Shape', kind: 'select', options: [{ v: 'line', l: 'Line ›' }, { v: 'box', l: 'Box' }, { v: 'pill', l: 'Pill' }] },
    { key: 'prompt', label: 'Prompt glyph', kind: 'text', placeholder: '›' },
    { key: 'hints', label: 'Key hints', kind: 'toggle' },
    { key: 'model', label: 'Model readout', kind: 'toggle' },
    { key: 'column', label: 'Centered column', kind: 'toggle' }
  ] },
  status: { type: 'status', name: 'Status line', icon: 'sliders', desc: 'Thread, model, context, clock… pick the items.', frame: 'none', float: { w: 40, h: 5 }, settings: [
    { key: 'items', label: 'Items', kind: 'items', options: statusItems },
    { key: 'hideEdit', label: 'Hide layout button', kind: 'toggle' }
  ] },
  threads: { min: { w: 220, h: 200 }, type: 'threads', name: 'Threads', icon: 'layers', desc: 'Chats, agents and groups.', frame: 'tile', float: { w: 18, h: 50 }, settings: [{ key: 'numbers', label: 'Number keys', kind: 'toggle' }] },
  inspector: { min: { w: 260, h: 220 }, type: 'inspector', name: 'Inspector', icon: 'sliders', desc: 'Model, effort, speed and context at a glance.', frame: 'tile', float: { w: 20, h: 26 }, settings: [] },
  agents: { min: { w: 220, h: 140 }, type: 'agents', name: 'Agents', icon: 'agent', desc: 'Who is online and what they are doing.', frame: 'tile', float: { w: 20, h: 28 }, settings: [] },
  clock: { type: 'clock', name: 'Clock', icon: 'timer', desc: 'Time and date, big or small.', frame: 'none', float: { w: 18, h: 14 }, settings: [
    { key: 'big', label: 'Big', kind: 'toggle' }, { key: 'seconds', label: 'Seconds', kind: 'toggle' }, { key: 'h24', label: '24-hour', kind: 'toggle' }
  ] },
  fetch: { min: { w: 260, h: 170 }, type: 'fetch', name: 'Fetch', icon: 'keys', desc: 'Neofetch-style system card.', frame: 'glass', float: { w: 22, h: 30 }, settings: [] },
  notes: { type: 'notes', name: 'Notes', icon: 'edit', desc: 'A scratchpad that persists.', frame: 'tile', float: { w: 20, h: 30 }, settings: [{ key: 'title', label: 'Title', kind: 'text', placeholder: 'scratch' }] },
  keys: { type: 'keys', name: 'Key hints', icon: 'keys', desc: 'Your shortcuts, always visible.', frame: 'none', float: { w: 40, h: 5 }, settings: [] },
  scene: { type: 'scene', name: 'Scene', icon: 'mountain', desc: 'Switch the background.', frame: 'tile', float: { w: 22, h: 18 }, settings: [] },
  artifact: { type: 'artifact', name: 'Artifact', icon: 'expand', desc: 'Artifacts open here instead of a panel.', frame: 'tile', single: true, float: { w: 30, h: 50 }, settings: [] },
  queue: { type: 'queue', name: 'Queue', icon: 'queue', desc: 'Queued and steering messages.', frame: 'tile', float: { w: 22, h: 20 }, settings: [] },
  weather: { type: 'weather', name: 'Weather', icon: 'sun', desc: 'Conditions and the next few hours (mock).', frame: 'tile', float: { w: 18, h: 18 }, settings: [{ key: 'place', label: 'Place', kind: 'text', placeholder: 'Lisbon' }, { key: 'f', label: 'Fahrenheit', kind: 'toggle' }] },
  agenda: { type: 'agenda', name: 'Agenda', icon: 'timer', desc: 'Today’s events, synced by your agents (mock).', frame: 'tile', float: { w: 20, h: 26 }, settings: [] },
  tasks: { type: 'tasks', name: 'Tasks', icon: 'check', desc: 'A tiny todo list that persists.', frame: 'tile', float: { w: 20, h: 28 }, settings: [] },
  pomodoro: { type: 'pomodoro', name: 'Pomodoro', icon: 'timer', desc: 'Focus timer with rounds.', frame: 'tile', float: { w: 16, h: 18 }, settings: [{ key: 'mins', label: 'Minutes', kind: 'select', default: '25', options: [{ v: '15', l: '15' }, { v: '25', l: '25' }, { v: '50', l: '50' }] }] },
  usage: { type: 'usage', name: 'Usage', icon: 'wave', desc: 'Tokens over the session, as a sparkline.', frame: 'tile', float: { w: 22, h: 16 }, settings: [] },
  music: { type: 'music', name: 'Now playing', icon: 'play', desc: 'Ricing staple. Mock player.', frame: 'glass', float: { w: 22, h: 14 }, settings: [] },
  quote: { type: 'quote', name: 'Quote', icon: 'spark', desc: 'A line to start the day.', frame: 'none', float: { w: 24, h: 12 }, settings: [] },
  image: { type: 'image', name: 'Picture', icon: 'image', desc: 'A framed picture or scene snapshot.', frame: 'tile', float: { w: 18, h: 22 }, settings: [{ key: 'scene', label: 'Scene', kind: 'select', options: [{ v: 'sakura', l: 'Sakura' }, { v: 'tide', l: 'Tide' }, { v: 'aurora', l: 'Aurora' }, { v: 'rain', l: 'Rain' }, { v: 'ember', l: 'Ember' }, { v: 'dusk', l: 'Dusk' }] }] },
  launcher: { type: 'launcher', name: 'Launcher', icon: 'spark', desc: 'Buttons that run commands.', frame: 'tile', float: { w: 20, h: 16 }, settings: [] },
  calendar: { min: { w: 200, h: 200 }, type: 'calendar', name: 'Calendar', icon: 'list', desc: 'This month at a glance.', frame: 'tile', float: { w: 18, h: 26 }, settings: [] },
  spacer: { type: 'spacer', name: 'Empty', icon: 'plus', desc: 'Space. Pick a widget in edit mode.', frame: 'none', float: { w: 10, h: 10 }, settings: [] }
};
export const widgetTypes = (Object.keys(registry) as WidgetType[]).filter((t) => t !== 'spacer');
