import type { Adapter, ConnectionKind } from './types';
import { anthropic } from './anthropic';
import { openai } from './openai';
import { openaiCompatible } from './openai-compatible';
import { mock } from './mock';

export const adapters: Partial<Record<ConnectionKind, Adapter>> = { anthropic, openai, mock, 'openai-compatible': openaiCompatible };
export const adapterFor = (kind: ConnectionKind) => {
  const a = adapters[kind];
  if (!a) throw new Error(`No adapter for ${kind} yet`);
  return a;
};
export type * from './types';
