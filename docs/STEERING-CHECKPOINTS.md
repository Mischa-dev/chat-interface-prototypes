# Steering and context checkpoints

Implementation notes for PLAN-v3 §4. No commits or pushes were made for this implementation.

## Steering choices

- A busy `mode: steer` reserves a pending input with `reason: steering`. It drains before ordinary queue items, even when the queue is paused. The database permits one active steer per conversation.
- Repeated steers append with a blank line to the first steer, retaining its original frozen configuration. Their request ledger entries all resolve to the one delivered user message. Upload reservations merge too, subject to the same 8-file / 20 MB combined limit. Text is capped at 100,000 characters.
- Stop converts pending steering into ordinary queued input and pauses the queue. Sending a new message resumes the existing queue behavior.
- During a tool round, steering waits for every call's result. The reply completes with `stop_reason=steered`, saved paired steps, and empty final native content. Anthropic merges the next user text AFTER tool-result blocks; Responses sends function-call outputs before the new user item; compatible Chat Completions sends tool messages before the new user message. Empty compatible final content is omitted.
- Otherwise steering waits for sentence/paragraph punctuation, a 1.5 second deadline, or immediately during thinking. It commits the stopped partial reply before aborting. That reply has `delivery=steered`, no native replay, and portable text. Unknown usage for an aborted provider round remains unknown. UI delivery labels identify both the partial and its follow-up as steered.
- Mock slow streams and slow tool rounds exercise these paths without credentials.

## Checkpoint choices

- Automatic compaction runs before building a provider request, at 420,000 history characters (70% of the 600,000-character history cap), or 280 fresh messages. `NOOK_CHECKPOINT_CHARS` overrides the character trigger for testing. Fewer than four fresh user turns is trivial and skipped.
- Keep the last two user turns and their replies. Summarize the older prefix with workspace `smallModel`; resolution falls back to the workspace default, then the first available model, matching extraction's fallback. Output is limited to 3,000 tokens / 16,000 characters. Incremental compaction summarizes the previous valid checkpoint plus newly covered turns, rather than repeatedly paying for the entire source chat.
- Durable `checkpoints` rows hold workspace/conversation, coverage sequence, summary, model reference, context revision and timestamp. History starts with a labelled user-role `<context source="checkpoint">` data block and then the retained turns.
- Every committed checkpoint advances `conversations.context_revision` and clears existing native replies. The triggering run and subsequent runs belong to the new revision. A database guard fences late native writes from older revisions. Future native content replays unchanged until another invalidation/revision.
- Summaries use source text, attachment descriptors, and immutable artifact IDs, versions, titles and text alternatives. Retrieved memory context and private native thinking are omitted.
- Migration 011 hooks memory-state revision changes: checkpoints are deleted in the same transaction as memory invalidation. In-flight writers compare the memory revision under a nonblocking memory lock. Rebuilds omit forgotten source user/reply pairs and matching forgotten text. Editing, hiding, regenerating or restoring a covered message also invalidates its checkpoint.
- A local job guard plus a durable 45-second claim prevents overlapping jobs. The overall job signal expires at 30 seconds; input is capped at 900,000 characters. Provider calls hold no database locks. Commit checks the claim, memory/context revisions, original source snapshot, prior checkpoint and current run before saving.
- `POST /api/conversations/:id/compact` powers existing `chat.compact()` and `/compact`. Manual compaction requires an idle reply, preserves the client's compacting state, queues new inputs, then drains after completion. It appends a quiet system notice: `Context compacted · N turns → summary`.

## Verification (5 Nov 2026)

All providers were mocked or served by local fake HTTP endpoints; no paid provider requests.
Dedicated databases on 127.0.0.1:5433: `nook_engine_steer_1105` (final clean migration run: `nook_engine_steer_1105_final`), `nook_engine_runs_1105`, `nook_engine_ui_1105`, `nook_engine_t3_1105`. Dev/mock apps on 5301/5302; fake T3/ntfy on 5303. Existing scripts with hardcoded DB/ports were copied under `/tmp/nook-engine-tests` and only their fixture addresses/database names were substituted. Protected ports and databases were not targeted.

| Check | Result |
|---|---|
| `tests/review-steering-checkpoints.mjs` | 13 PASS groups: 3 provider handoffs, 3 provider checkpoint/replay shapes, Stop, text/thinking, durable summary/job guard, forget/edit invalidation, automatic threshold/queue, steer during compaction, 30-second timeout |
| `tests/review-runs.mjs` | All 9 modes: limit-anthropic, limit-openai, proposal-anthropic, visual-stop, usage-stop, usage-shutdown, usage-failure, queue, memory |
| `tests/review-runs-browser.mjs` | Real Composer queue-edit/file-reservation regression passes |
| `tests/review-providers.mjs` | OpenAI replay and compatible empty-response tests (8 subprocesses) pass |
| `tests/step2-uploads.mjs` | Uploads, native replay, compatible tools/security, import pass |
| `evals/memory/integration.mjs` | 39 assertions pass |
| `scripts/t3/step3-{e2e,wakes}.mjs` | Both pass with local fake MCP/websocket/ntfy |
| `/tmp/sol-rereview` race scripts | Re-ran races, launchrace, flush, capacity-ledger, dupe-drain, freeze, regen-retry; JSON evidence inspected and assertions checked |
| `npm run check` | Implementation passed with 0 errors / 0 warnings before unrelated concurrent T3 edits appeared. Final full-tree recheck: 3 errors in `t3service/limits.ts`, `tasks.ts`, `tools.ts` (notifyOwner arity twice; unsupported WakeOptions.defer). See `/tmp/nook-check-final.log`. |
| `npm run build` | Pass (adapter-node) |
| `git diff --check` | Pass |
| Desktop/phone UI | 1440×900 / 390×844, no horizontal overflow or console errors |

Logs: `/tmp/nook-new-tests.log`, `/tmp/nook-check.log`, `/tmp/nook-build.log`, `/tmp/nook-engine-tests/`.
Screenshots: `/tmp/nook-engine-shots/{steering,compaction}-{desktop,phone}.png`, captured with `/tmp/shots/shot.mjs --until load`. Shared T3 preview could not launch because its host browser libraries were unavailable.

## Changed files owned by this implementation

- `src/lib/server/runs.ts`: steering, queue priority/delivery, checkpoint history and revision capture.
- `src/lib/server/checkpoints.ts`, `migrations/011_checkpoints.sql`: summary jobs, durable checkpoints, invalidation and revision guards.
- `src/lib/server/providers/{types,anthropic,openai,openai-compatible,mock}.ts`: tool-start signal, safe empty-final replay and deterministic test hooks.
- `src/lib/server/conversations.ts`, `memory/store.ts`: queue ordering and source-forgetting predicate reuse.
- `src/routes/api/conversations/[id]/compact/+server.ts`: manual compaction endpoint.
- `src/routes/api/messages/[id]/restore/+server.ts`: acquire the conversation lock before restore can invalidate a checkpoint revision.
- `src/lib/core/chat{,-remote}.svelte.ts`, `src/lib/ui/Message.svelte`: remote steering/manual compaction and steered status.
- `tests/review-steering-checkpoints.mjs`, this note.

Unrelated edits appeared during final checks in `t3/`, `t3service/`, migration 012 and the T3 route. They were left untouched. Earlier T3-suite results apply to the tree before those concurrent changes. The final build still passes, but the final check currently fails as noted above. Temporary servers started for this task on 5301/5302/5303 were stopped by their verified port PIDs; isolated fixture databases and screenshots remain for inspection.

## Limits

- Fake servers verify wire shapes and replay, not acceptance by live provider accounts or semantic summary quality. The mock checkpoint intentionally preserves a bounded source excerpt rather than doing real summarization.
- Summary accuracy is model-dependent. Binary image/PDF contents are represented by attachment descriptors and existing artifact text alternatives, not sent anew to the small model. Old tool-result payloads are not independently summarized.
- Failed/oversized checkpoints are skipped automatically (manual failures surface an error); the preexisting bounded-history fallback remains. A memory invalidation of a very large chat may require a source rebuild beyond the one-job 900k-character limit. There is no hierarchical rebuild yet.
- The run engine remains a single-process executor. Claims persist across crashes, but automatic jobs resume on later activity; this is not a separate distributed compaction worker. Other browser tabs do not receive a separate compacting-progress event.
