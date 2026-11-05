export type Scope = 'personal' | 'project' | 'conversation';
export type Kind = 'fact' | 'preference' | 'decision';
export interface Memory {
  id: string; workspace_id: string; scope: Scope; project_key: string | null; conversation_id: string | null;
  kind: Kind; text: string; explicit: boolean; pinned: boolean; sources: string[];
  valid_from: Date | string; valid_until: Date | string | null; superseded_by: string | null;
  created_at: Date | string; updated_at: Date | string; deleted_at: Date | string | null;
}
export interface Recall { conversationId?: string; projectKey?: string | null; query?: string; budget?: number }
export interface WriteMemory { text: string; scope?: Scope; projectKey?: string | null; kind?: Kind; explicit?: boolean; pinned?: boolean; sources?: string[]; conversationId?: string }
/** A tool's write fence, checked in the same transaction as its mutation. */
export interface MemoryWriteGuard {
  signal: AbortSignal;
  assertRunActive(tx: import('../db').Tx): Promise<void>;
}
export interface MemoryStore {
  list(workspaceId: string, recall?: Recall): Promise<Memory[]>;
  remember(workspaceId: string, input: WriteMemory, guard?: MemoryWriteGuard): Promise<Memory>;
  revise(workspaceId: string, id: string, input: WriteMemory, guard?: MemoryWriteGuard): Promise<Memory>;
  forget(workspaceId: string, id: string, guard?: MemoryWriteGuard): Promise<void>;
}
