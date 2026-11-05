# T3 connector and ntfy handoff

Implemented for **T3 Code 0.1.6, orchestration protocol 2**, using the corrected contract in `PLAN-v3.md` §7 and `spikes/t3/FINDINGS.md`. This is a server library, with no database migration, UI, run-engine integration, model calls, or networking configuration changes.

## Runtime and dependency

Use Node 24 (native `fetch`, `WebSocket`, `AbortSignal`). The app does **not** currently have `@modelcontextprotocol/sdk`; the existing spike has **1.32.2**. Install that exact runtime dependency in the app when integrating. No package manifest/lockfile was changed by this implementation. No additional websocket package is needed.

The production SDK import is deferred with `@vite-ignore`: Svelte/TypeScript can check and build the library without the optional dependency. An MCP operation fails with `T3Error.code === 'dependency'` and an explicit installation instruction if it is absent. The SDK must remain resolvable from the deployed Node server's `node_modules`; ensure the container copies production dependencies. There is no hand-written MCP fallback. The live harness injects the **already installed official spike SDK**, rather than installing anything or treating an untested fallback as the production transport.

## API

Import server code from `$lib/server/t3` and `$lib/server/notify`; never put credentials/config in client-load data.

```ts
import { T3Client, WatchManager } from '$lib/server/t3';
import { notify } from '$lib/server/notify';

const t3 = new T3Client({
  baseUrl: configuredOrigin,
  mcpToken: secrets.mcp,       // --subject mcp-client
  observeToken: secrets.readOperate // ordinary CLI subject, not MCP audience
});

// Engine transaction BEFORE dispatch: persist operation key, immutable launch arguments,
// T3 environment identity, and durable auth-session identity (not the transport session).
const launched = await t3.launch({
  projectId: approvedProjectId,
  title: approvedTitle,
  message: approvedBrief,
  clientRequestId: persistedOperationKey,
  runtimeMode: 'approval-required',
  workspaceStrategy: { type: 'root' },
  modelSelection: { provider: 'claudeAgent', model: 'claude-haiku-5-5',
    options: [{ id: 'effort', value: 'low' }] }
});
// Save threadId, runId, projectId, link and returned clientRequestId immediately.
// Add threadId to this workspace's durable allowlist before exposing other operations.
```

| Primitive | Contract |
| --- | --- |
| `launch(input)` | MCP `t3_thread_launch`; required persisted `clientRequestId`, explicit project/model/mode/root workspace. Returns IDs, link, initial status, model selection and request key. No automatic mutation retries. |
| `send({threadId, message, clientRequestId, mode?})` | MCP send; returns message/run IDs and delivery. `auto` was exercised; queue/steer/restart remain advertised, untested behavior. |
| `read(threadId, options?)` | MCP bounded metadata/text; defaults 10 items, 5 runs, 2,000 chars/item; caps 100/50/50,000. Positions page rows; they do not track mutable text revisions. |
| `snapshot(threadId, signal?)` | Ordinary-token REST `/api/orchestration/threads/:id/bounded`; preserves raw projection and history metadata. |
| `state(threadId)` | Normalizes a bounded snapshot. |
| `wait({threadId, runId?, timeoutMs, untilDelegatedWorkSettled?})` | Bounded MCP wait, 0–60 seconds, distinguishes `timedOut`, exact run status and `resultRun`. A timeout is not failure. |
| `interrupt({threadId, runId, clientRequestId, reason?})` | Exact run required; acceptance/`interrupt_requested` is not terminal interruption. Follow with wait/observation. |
| `listPendingRequests(threadId)` | Snapshot-derived questions **and** approvals. MCP's pending-question list alone misses approvals. |
| `readQuestion(threadId, requestId)` | MCP structured question details; use returned question **IDs**, not guessed text, as answer keys. |
| `respondQuestion({threadId, requestId, answers})` | MCP `t3_pending_request`, `action: respond`. |
| `respondApproval({threadId, requestId, commandId, decision})` | Fresh-ticket websocket `orchestration.dispatchCommand`, `runtime-request.respond`; supports `accept`/`decline`. Persist exact request binding and command key. Only `accept` has live coverage. |
| `observe(threadId, {afterSequence?, state?, signal?})` | Async iterable of normalized `state`, raw `event`, and `synchronized` observations. Abort or break iteration to release socket; `close()` aborts all client observers and closes MCP. |
| `WatchManager.setWatched(checkpoints)` | Starts missing threads and stops removed ones. Keeps existing watchers; use unwatch then add to replace a checkpoint. `unwatch`/`close` await observer release. |
| `notify(workspaceId, notification, configOrNotifier)` | Generic engine facade. A `Notifier` implements `notify(workspaceId, notification)`. ntfy config lookup/storage is caller-owned. |

`T3Runtime` permits a host-provided official MCP session factory, fetch, and websocket factory for tests/embedding. It is not a credential-resolution service. `T3Error` intentionally suppresses underlying transport/tool text, which can contain tickets, headers or private prompts; use its safe code/status to classify errors. A mutation timeout/disconnect is ambiguous and requires reconciliation.

Launch deduplication belongs to the **durable authenticated session**: retry identical approved arguments/key with the same session. A new SDK transport is fine; revoking/reissuing a credential changes the namespace. The connector neither discovers nor fabricates auth session identity. Persist it separately, together with environment ID, project/thread/run/link, and the operation key. After credential replacement, reconcile existing IDs before launching anything again. Concurrent key reuse with changed arguments and server crash races remain unverified.

## State and observation

`ThreadState` contains `threadId`, `runId`, `status`, `pending`, `lastSequence`, `lastSyncAt`, `connector`, plus `rawStatus`. Status is one of `preparing | starting | running | waiting | completed | failed | interrupted | idle`. The latest run by ordinal supplies its run ID/status. For the smaller vocabulary, `queued` maps to `preparing`, `cancelled` to `interrupted`, and `rolled_back` to `failed`; `rawStatus` preserves the distinction. Those three statuses have fixture-based mapping tests, not live lifecycle coverage. For multiple concurrent/queued runs, inspect the raw run records and bind waits to the engine's saved run ID; this model is thread-latest state, not a per-run task ledger.

Pending entries come **only** from `runtimeRequests` with `status: pending`. `user_input` becomes a question; other runtime request kinds become approvals. Related `turnItems` supply questions/prompt/run ID; the request's response capability and raw fields are preserved. Pending requests do not rewrite the run to `waiting`. A run may remain `running` while asking a question. `waiting` may mean checkpoint/finalization, not human input. If bounded history omits request details, retrieve a question via `readQuestion`; do not display/approve an unknown command or promise that a bounded window contains full history. Respect `responseCapability.type` (especially `not_resumable`) and let T3 reject stale responses.

A provider-turn completion never produces `completed` by itself. `completed` means the latest **run/turn** completed, not permanently finished work. New sends can start later runs. Child work/completion delivery may remain active; use `wait({untilDelegatedWorkSettled:true})` before an all-done conclusion where children are possible. That option passed live with **no children only**; genuine child-work settlement still needs acceptance testing.

Observer protocol:

1. Request an ordinary-token ticket at `POST /api/auth/websocket-ticket/rpc`; connect `/ws?orchestrationProtocol=2&wsTicket=...` with a new ticket each time.
2. Send Effect RPC `Request` for `orchestration.subscribeThread`, `acceptBoundedSnapshot: true`, `requestCompletionMarker: true`, optionally `afterSequence`.
3. Parse single frames and frame arrays, process **every** value in every chunk, acknowledge chunks, answer server Ping with Pong, and send periodic Pings.
4. Apply snapshots; use sequenced events as projection invalidations. Refresh immediately for run/request events; coalesce other activity for 100 ms. Unknown event kinds also cause a bounded refresh. Keep raw events available for diagnostics, never as a token-perfect audit log.
5. Reconcile a bounded REST snapshot after `synchronized` before marking `live`. Synchronization means caught up, not done. The observation emits synchronization confirmation after subsequent reconciliations too.
6. Advance the **applied** cursor only with an applied snapshot. Sequences can have gaps; text/history positions are not sequence cursors. An impossible/expired cursor can be replaced by a fallback snapshot, including a lower baseline.
7. Reconnect with jittered exponential backoff (500 ms to 30 s), new tickets, and the last applied cursor. Ping every 15 s; mark stale after 45 s without transport response or initial synchronization. These are configurable client policies, not server guarantees. A 401/403 during REST/ticket acquisition produces `auth_failed` and stops that observer; provision credentials then explicitly recreate the watch.

Transport health is separate: `live | reconnecting | stale | auth_failed`. It never changes execution status to failed. `lastSyncAt` timestamps a successful snapshot reconciliation, not task progress or every Pong. The observer bounds its queued frames and reconnects/resynchronizes instead of buffering indefinitely. There is no disk persistence, exactly-once event log, automatic fallback polling, or guarantee to report every transient state between snapshots. In particular, several missed historical turns can be coalesced into latest state during replay; maintain the engine's run ledger and reconcile exact saved run IDs after long disconnects.

## Durable watch sets and wake policy

```ts
const watches = new WatchManager(t3, {
  debounceMs: 150,
  onChange: async events => {
    // Fast code only. Enqueue idempotent durable outbox/wake candidates by event.key.
    // Reconcile saved run/wait-set state before scheduling a model or sending ntfy.
    await outbox.enqueueUnique(events);
  },
  checkpoint: async checkpoint => {
    // Commit normalized state + applied lastSequence + seenKeys together.
    await waitStore.saveCheckpoint(checkpoint);
  },
  onError: (threadId, error) => reportSafeConnectorError(threadId, error)
});
await watches.setWatched(await waitStore.loadAuthorizedCheckpoints());
```

Callbacks above are illustrative engine adapters, not supplied persistence APIs. `WatchCheckpoint` accepts `{threadId, lastSequence?, state?, seenKeys?}`; a cursor alone is safe because replay is reconciled against a current snapshot. Persisting full state gives useful UI during reconnect. The manager emits typed `started`, `question`, `approval`, `completed`, `failed`, `interrupted`, `stale`, `auth_failed` batches and deduplicates by `(thread, run, request, event/status)`. Question/approval keys use the request's run ID. It coalesces updates on fixed windows, retains start and terminal candidates, and suppresses requests resolved before delivery. No execution wake is emitted from unreconciled/reconnecting state. Seen-key storage retains the last 2,048 keys per thread; use a durable unique outbox constraint for longer retention.

Delivery is **at least once across crashes**: `onChange` completes before the checkpoint advances. A crash between them can deliver the same key again. Outbox insertion must be idempotent; engine-owned transactional storage is needed for stronger guarantees. If either callback fails, the watch stops and calls the safe `onError`; repair storage and call `setWatched` again from the last durable checkpoint. Keep callbacks short and never run an LLM inline on the observer loop. Explicitly removing a watch may discard its unflushed debounce window; its previous durable cursor remains replayable.

Persist each wait set with authorized environment/project/thread/run IDs, launch session identity, request keys, latest states/cursors, deadlines, owner instructions, wake condition and wake model. Re-evaluate the whole set using fresh states before scheduling work:

| Trigger | Engine action per PLAN §7 |
| --- | --- |
| All expected work settled | Wake the **conversation's own model directly**, with a bounded results digest; no extra small-model hop. Check exact saved runs and delegated settlement where needed. |
| Partial completion or failure | Wake the configured **small model** with a compact digest. Its narrow `resolve_wait` result is `respond`, `wait {remaining, until}`, or `escalate` with bounded evidence. |
| Question | Apply the assistant's question-owner setting. The user's current middle setting is **answer when possible following standing instructions**: wake the conversation's model with those instructions; log any answer on the task card, otherwise ask the user via ntfy. `always ask me` routes to user; `always answer` still follows the configured authority. This specific question policy overrides the general small-model partial-event rule. |
| Approval | Bind a human approval card to the exact pending request/command. Never silently approve from run status or automatically widen grants. |
| Stale/auth failed/interrupted/deadline | Reconcile and update the widget/notify as configured. Staleness is not execution failure; deadlines are engine-owned (not watcher LLM calls). |

Per-assistant thresholds can route questions straight to the main model. Questions and timeouts must notify even when budget rules skip model calls. Observation after approved launch is automatic; cancellation, extra launches, and new instructions beyond question responses remain engine approval policies. Wake runs get a narrow tool set and cannot invent tasks or widen grants. This library implements none of those policy decisions.

## ntfy

`NtfyNotifier({server, topic, accessToken?, timeoutMs?})` posts **plain UTF-8 text to `${server}/${topic}`** with Title/Priority/Tags/Click headers and optional bearer authorization. It encodes non-ASCII header values using RFC 2047, caps titles to 120 characters and bodies to 500, strips control characters, rejects credential-bearing click URLs and redirects, and suppresses error bodies/transport details. Config is explicit per call or notifier instance; workspace IDs stay local. No implicit default to public ntfy.sh and no automatic retry/duplicate notification policy.

The engine should send short safe descriptions such as “A coding task needs your answer” and a normal authenticated nook URL. Do not pass transcripts, credential-bearing prompts/commands, signed URLs, or tokens. The notifier rejects inclusion of its own known access token but cannot detect arbitrary secrets in user-provided strings; content selection is the engine's responsibility. Restrict notification configuration to trusted administrators to avoid arbitrary server-side fetch destinations.

[ntfy publishing documentation](https://docs.ntfy.sh/publish/) specifies text/header publishing at the topic URL; JSON publishing requires the server root. Tests use a loopback-only fake HTTP server, never public ntfy.sh.

## Security boundary

- Keep a workspace-scoped **allowlist of launched/approved project and thread IDs**. Enforce it before every send/read/watch/wait/interrupt/response. The low-level library accepts IDs; it does not own this authorization database. Neither credential is project-scoped, and the token can see more than nook's owned work.
- Provision distinct MCP-audience and ordinary credentials. Both demonstrated flows require only `orchestration:read` and `orchestration:operate`. Do not add scopes or assume the MCP subject grants full access; the CLI-issued MCP ceiling here is approval-required.
- Keep tokens, websocket tickets, raw SDK errors and URLs containing query tickets out of logs, traces, browser responses, model prompts, notifications and analytics. This library does not log, and its own surfaced errors are sanitized. A host-provided runtime adapter must follow the same rules.
- Treat raw snapshots and runtime requests as private application data, not safe logging material. Prefer metadata digests, authorize access, and apply the engine's retention policy.
- Approval responses use exact request IDs and persisted command IDs. Validate current allowlist/ownership, display the actual command, respect response capability, and reconcile ambiguous acceptance/timeout before retrying.
- Use HTTPS/WSS outside loopback, preserve T3's bearer checks through proxies, validate destination origins in trusted server config, and avoid redirecting credential-bearing requests. Do not expose these general-purpose primitives directly as unrestricted model tools.

## RHEL / rootless Podman reachability

The nook server runs remotely; `127.0.0.1:3773` inside its container refers to the container itself. The T3 host's loopback listener is not reachable through its tailnet IP merely because both hosts run Tailscale.

| Option | Advantages | Costs / constraints |
| --- | --- | --- |
| **Tailnet-only Tailscale Serve on the NixOS T3 host**, proxying its loopback origin | Keeps T3 bound to loopback; standard HTTPS endpoint; no custom application relay; nook keeps using MCP/REST/websocket unchanged. | Requires an authorized Serve/HTTPS setup and narrow network grant from the nook server identity. Validate T3 origin/Host rules, bearer forwarding, websocket upgrades, MCP POST/session headers and long-lived RPC through the actual proxy. The host exposes the selected origin, not only nook's project IDs. |
| Reverse bridge initiated from NixOS to RHEL | Keeps T3 inaccessible to inbound tailnet clients; useful when outbound-only connectivity is required. A bridge can keep T3 credentials on NixOS and enforce an owned-thread boundary. | A custom relay needs authenticated commands, durable outbox/replay, backpressure, idempotency and upgrades. More moving parts and a changed protocol boundary. A plain reverse SSH tunnel is simpler than an application relay but forwards the whole port, needs supervision, and must bind the remote forwarded socket narrowly. |
| Dedicated tailnet reverse proxy or SSH forward | Familiar infrastructure; can preserve the T3 origin and support all three transports. | Needs TLS, access control, websocket/session configuration and restart supervision. Avoid rebinding T3 to all network interfaces or exposing public ports as a shortcut. |
| Run a narrowly scoped bridge/worker next to T3 | Local token storage and direct loopback calls; can enforce authorized operations locally. | Adds a deployed process, engine/worker coordination and durable delivery. Best reserved for an explicit security/isolation requirement rather than the first connector rollout. |

**Recommendation:** start with **tailnet-only Tailscale Serve → `http://127.0.0.1:3773`** on NixOS, with a specific grant allowing only the nook host/service identity to the chosen HTTPS port. Configure nook's `baseUrl` to that HTTPS **origin** (no subpath). Preserve T3's independent token authorization; Tailscale identity is an additional network boundary. This recommendation is an engineering inference from the topology and official [Serve overview](https://tailscale.com/docs/features/tailscale-serve) and [Serve CLI](https://tailscale.com/docs/reference/tailscale-cli/serve), not a deployment test. Serve is for tailnet access; public Funnel is unnecessary here.

For rootless Podman, first test normal outbound HTTPS from the **actual nook container** via the RHEL host's tailnet routing. Verify MagicDNS resolution of the certificate hostname inside that container; rootless DNS forwarding may differ from host DNS. If host routing/DNS is unavailable, evaluate a deliberately configured Tailscale sidecar/shared network namespace (with its own service identity) before adopting host networking. Host networking is a deployment-specific tradeoff, not assumed safe or required. Do not replace the hostname with a bare tailnet IP while expecting the hostname certificate to validate.

Deployment acceptance: authenticated MCP initialization/tool call, bounded REST read, ticket issuance, websocket subscription/heartbeat/reconnect/replay, and an isolated approval roundtrip **from inside Podman**, including proxy timeouts and certificate validation. Bearer MCP was tested only against the loopback origin; OAuth metadata's advertised resource and origin policy through the remote hostname are unverified. If reverse proxy Host/origin handling is rejected, investigate T3's supported configuration rather than weakening authentication. No T3/Tailscale/Podman configuration was modified for this task.

## Validation and limits

Run without installing packages:

```sh
export PATH=/nix/store/frlyjd2wya3rk8xmdc98yq3x0rhpkh9n-nodejs-24.21.0/bin:$PATH
spikes/t3/node_modules/.bin/tsx --test scripts/t3/unit.test.ts
# Explicit opt-in: tiny paid provider turns; CLI credentials/files and project cleaned in finally.
T3_LIVE_TEST=1 spikes/t3/node_modules/.bin/tsx scripts/t3/live.ts
npm run check
```

`live.ts` provisions two two-hour sessions with the requested scopes/label and distinct audiences, writes tokens with mode 600 under a mode-700 temporary directory, creates a CLI-managed throwaway `/tmp` project, and uses exactly **two** Haiku 5.5 / low-effort threads. It retries the launch through a new SDK transport within the same auth session; drives question → client answer → BLUE/completed; drops/reconnects the real websocket; resumes a saved cursor across missed completion events; tests impossible-cursor snapshot fallback; restarts the watch manager from its checkpoint and confirms no duplicate completion; accepts a real shell approval and verifies `approved.txt` only in the throwaway project; sends/interrupts an exact run; and checks auth-failed state. Finally it removes the project/threads/directory, revokes both sessions, deletes credential files, and verifies the sessions are no longer active. `scripts/t3/live-evidence.json` retains only assertion summaries, model/version, time and thread count, not tokens/transcripts. It never stops or restarts T3.

Nine local tests cover spike fixtures (question/approval/failure/interruption), status normalization, safe errors, the missing SDK, debounced/durable deduplication, Effect frame arrays/all chunk values/ack/Ping/Pong, stale reconnect cursors, storage-failure handling, and the fake ntfy endpoint (metadata/auth/Unicode/body limits/timeouts/HTTP errors). Synthetic failure and staleness coverage is not a claim of a live provider crash or production network outage.

Unverified: service restart/provider crash recovery, genuinely delegated child settlement and completion delivery, long disconnect retention, arbitrary provider request kinds and expired/not-resumable responses, concurrent/changed-key retries, cross-auth-session idempotency, other approval decisions/modes, and RHEL-to-NixOS transport. Haiku was selected as the small advertised spike model; global cheapest-provider pricing was not established. Latest-state snapshot invalidation can skip historical/transient states; raw bounded history is not a complete transcript or durable audit log. The notifier fake proves wire behavior, not mobile delivery or a real ntfy deployment.
