import type { Memory, Recall } from './types';
import { words } from './policy';
/** Pure ranker, also used by the key-free recall eval. Bytes are a conservative token upper bound. */
export function rankMemories(rows: Memory[], r: Recall = {}): Memory[] {
  const now = Date.now(), q = words(r.query ?? '');
  const match = (m: Memory) => m.scope === 'conversation' ? 3 : m.scope === 'project' ? 2 : 1;
  const relevance = (m: Memory) => q.filter(w => words(m.text).includes(w)).length;
  const candidates = rows.filter(m => !m.deleted_at && !m.superseded_by && (!m.valid_until || +new Date(m.valid_until) > now) && +new Date(m.valid_from) <= now
    && (m.scope === 'personal' || (m.scope === 'project' && m.project_key === r.projectKey) || (m.scope === 'conversation' && m.conversation_id === r.conversationId)));
  candidates.sort((a,b) => match(b)-match(a) || Number(b.explicit)-Number(a.explicit) || relevance(b)-relevance(a) || Number(b.pinned)-Number(a.pinned) || +new Date(b.updated_at)-+new Date(a.updated_at) || a.id.localeCompare(b.id));
  let remaining = Math.min(6144, Math.max(0, r.budget ?? 6144));
  return candidates.filter(m => { const size = Buffer.byteLength(JSON.stringify({ id: m.id, kind: m.kind, scope: m.scope, text: m.text, sources: m.sources })) + 2; if (size > remaining) return false; remaining -= size; return true; });
}
