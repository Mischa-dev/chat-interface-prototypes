# Coding handoffs (Step 3)

Implementation in the shared checkout; no commit or deployment made.

## Entry points and storage

- `008_t3.sql`: workspace settings, encrypted credential bundle, proposals, owned tasks, event outbox, dispatch ledger and durable wake queue.
- `src/lib/server/t3service/settings.ts`: owner-only configuration, origin validation, token hints, approved project listing and fixed-text ntfy notifications. Secret AAD is `${workspaceId}:t3`; the current crypto API supplies the versioned AES-GCM format. `credential_id` is a local durable identity for the exact stored credential/environment configuration, not an SDK transport session ID. Replacement changes it.
- `t3service/tasks.ts`: propose/approve/cancel, immutable launch dispatch, owned-thread authorization, question and owner permission responses. The original connector is unchanged.
- `t3service/watch.ts`: singleton watch service, persisted cursors/checkpoints, unique event keys, idle wake delivery and notification recovery. Boot reopens non-terminal authorized watches. Completion uses the exact saved run plus settled wait; a bounded read supplies at most 4,000 characters of result data.
- `t3service/tools.ts`: `t3_list_projects`, `t3_propose_launch`, `t3_status`, `t3_answer_question`, `t3_propose_message`, `notify_user`; `resolve_wait` is offered only on a narrow triage run.
- `/api/t3/[...path]`: authenticated workspace routes for settings, project listing, connection tests, proposal cards, and owner responses. Existing same-origin protection applies.
- `src/lib/ui/t3/`: editable launch/message cards, live status/request displays, response audit details, settings, SSE invalidation. Connections includes Coding (T3). Question policy defaults to `instructions`; persona IDs can override policy/instructions. Notification clicks select `?conversation=…`.
- `runs.ts`: `wake`, `drainWakes`, notice history mapping, triage output validation, cancellation bookkeeping and idle drain. System notices are inserted under the conversation lock with fixed `[nook notice]` text and empty saved context; providers receive them as user turns. Existing history prefixes are not rewritten. Main wakes copy the latest ordinary conversation run's model/persona; small wakes resolve the explicit workspace Small model. Both use frozen narrow tool sets.

Launch approval stores all dispatch keys and arguments before networking. Concurrent approvals cannot launch twice. An uncertain dispatch, including a process crash before returned IDs are saved, becomes `review`; no launch retries are performed. New instructions also require an approved card. Question answers use fresh pending requests and exact question IDs. Permission decisions carry a canonical request digest, rechecked against a fresh snapshot before dispatch. Only the owner endpoint can send permission decisions; the model has no permission tool. Missing command details and non-resumable requests route to T3 instead.

All-settled batches wake the conversation model directly. Partial completion/failure wakes the Small model, which must call `resolve_wait` with validated `{action,note}`. `respond` posts the note, `wait` records it without an assistant bubble, and `escalate` queues a main wake. Invalid/failed triage falls back to a main wake. Under `instructions`, questions wake the conversation model with standing instructions; unresolved questions notify the owner after the wake finishes/fails/is cancelled. A queued question wake also notifies rather than waiting indefinitely for capacity. `ask` routes directly to the owner. Approvals only update the card.

## Reproduction

Node 24 and existing dependencies are required; no installation was performed. Use **only** the isolated database `nook_t3` and ports shown here. `fake-server.mjs` uses the already-installed spike websocket package. Its responses, timing and transitions are controlled by loopback `/__test` calls; IDs have an instance prefix to avoid collisions with an earlier fixture server.

```sh
export PATH=/nix/store/frlyjd2wya3rk8xmdc98yq3x0rhpkh9n-nodejs-24.21.0/bin:$PATH
createdb -h 127.0.0.1 -p 5433 -U nook nook_t3
# Separate processes:
FAKE_T3_PORT=5211 node scripts/t3/fake-server.mjs
DATABASE_URL=postgres://nook@127.0.0.1:5433/nook_t3 AUTH_MODE=dev \
 NOOK_ALLOW_DEV_AUTH=1 OWNER_EMAIL=owner@example.com NOOK_MOCK_MODELS=1 \
 npx vite dev --host 127.0.0.1 --port 5201 --strictPort
node scripts/t3/step3-e2e.mjs
node scripts/t3/step3-authority.mjs
# Run the engine-level suite with the app stopped, so Vite HMR's boot recovery
# cannot interrupt an executor owned by the test process:
node scripts/t3/step3-wakes.mjs
# With the app back up:
node scripts/t3/step3-restart.mjs prepare
# Stop only the nook PID listening on 5201, never T3. Then:
node scripts/t3/step3-restart.mjs offline
# Restart nook using the command above, then:
node scripts/t3/step3-restart.mjs verify
npm run check
spikes/t3/node_modules/.bin/tsx --test scripts/t3/unit.test.ts
```

The e2e suite covers MOCK proposal → edit/concurrent approve → actual connector launch → websocket observation → questions/permissions → answer/decline → partial/main wakes, cancellation, foreign IDs, encrypted settings and ambiguous launch. The authority suite covers follow-up instruction approval, cancelled-message replay, ask policy, stale answers and persisted persona overrides. The separate engine suite injects MOCK `[[tool resolve_wait …]]` directives to exercise each validated triage decision, busy delivery, dedupe and actual provider-history replay. Ordinary MOCK replies do not reason about triage notices: an ordinary watch-triggered MOCK triage can fail validation and then use the main fallback. This is distinct from testing a real small model's decision quality.

The restart test stopped/restarted **nook only**, completed a fake task while nook was offline, verified the saved subscription cursor, missed completion reconciliation, and exactly one batch wake.

Live opt-in: `T3_LIVE_TEST=1 node scripts/t3/step3-live.mjs`. One live test passed against `http://127.0.0.1:3773` using **one** `claudeAgent/claude-haiku-5-5`, low-effort thread: approved launch, real structured question observation, owner BLUE response, exact-run settled completion/read and main wake. Two scoped two-hour sessions were issued with label `nook-step3-test`, written to mode-600 files inside a mode-700 `/tmp` directory, revoked afterward, and removed. The throwaway CLI project was removed. Existing settings were restored. T3 was never stopped/restarted. All notification traffic used the fake server, never public ntfy.

Evidence is combined in `scripts/t3/step3-evidence.json`. Raw suite logs are `/tmp/nook-step3-{e2e,authority,wakes,restart,live}.log`; whole-tree checking is `/tmp/nook-t3-check.log`. Desktop and phone screenshots are `/tmp/shots/nook-t3-{proposed,running,requests,done}-{desktop,phone}.png`, captured using `/tmp/shots/shot.mjs --until load`. T3 preview automation was unavailable due to missing host browser libraries, so the requested screenshot runner was used. Screenshots use fake data. Their page overflow/console checks passed.

## Limits and operations

- Designed for one nook server process. There is no distributed watch-worker lease or cross-process notification claim. The event/wake/dispatch keys are durable, but ntfy delivery is at least once across a crash between sending and recording the notification.
- Review states require manual reconciliation in T3. There is no UI for attaching a discovered thread ID or resending an ambiguous dispatch. Interrupted main wakes are recorded, not blindly rerun. Task-specific deadlines are not implemented.
- Genuine delegated-child settlement, T3 service restart/provider crash, remote RHEL/Podman connectivity, mobile ntfy delivery, live permission decisions and real small-model decision quality were not tested in this Step 3 live run. Connector unit fixtures cover additional states; they do not prove live coverage.
- Configure an explicit Small model. Until one exists, partial wake events remain durable; failures still notify. Questions need a functioning conversation-model connection or owner attention.
- Per-assistant policy uses the conversation's first persona/member ID. There is no separate policy UI for group members beyond that first assistant. Workspace defaults always apply when no override exists.
- Removing a project from the allowlist or changing the T3 origin stops its watches and prevents future responses/sends. Cards retain their historical data. Changing tokens resets watchers; it never replays a launch. Treat task results, questions and commands as private untrusted data.
- Tokens are decrypted only server-side. Notification text is fixed and bounded; no transcript, command, credential or signed URL is sent. Key rotation's neighboring implementation includes `t3_settings.secret_enc` with the same AAD; no crypto/notify files were changed for this implementation.
