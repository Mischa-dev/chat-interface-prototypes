/* Renderers for the structured parts of a reply (server mode). Each feature registers the part
 * types it produces; unknown types render nothing (forward compatible). */
import type { Component } from 'svelte';
import type { Msg, MsgPart } from '../../core/types';
import ToolChip from './ToolChip.svelte';

export type PartProps = { part: MsgPart; message: Msg };

export const partRenderers: Record<string, Component<PartProps>> = {
  tool: ToolChip as Component<PartProps>
};

/** parts that group into one row of chips (rendered compactly together) */
export const inlineParts = new Set(['tool']);

import ArtifactPart from './ArtifactPart.svelte'; partRenderers.artifact = ArtifactPart as Component<PartProps>;

import MemoryPart from '../memory/MemoryPart.svelte'; partRenderers.memory = MemoryPart as Component<PartProps>;

import LaunchPart from '../t3/LaunchPart.svelte'; partRenderers.t3_launch = LaunchPart as Component<PartProps>;
