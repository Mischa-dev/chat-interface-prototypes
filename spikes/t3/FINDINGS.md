# T3 Code external connector: STEP 0 findings

Tested 2026-11-05 on the local running **T3 Code 0.1.6**, orchestration protocol **2**, database migration 76, Node **24.21.0**. Work was confined to this spike and a throwaway `/tmp` project. **Three test threads total**; no service stop/restart, git commit, or push.

**Result: an external nook server can launch and supervise top-level T3 threads.** The official MCP TypeScript SDK works at **`/mcp`**, not `/api/mcp`. Structured questions work through MCP. Structured permission approvals and a replayable event feed work through T3's own websocket RPC. **These two surfaces require different credential audiences, even with identical scopes.**

Evidence labels below:

- **Demonstrated**: real requests and responses in [trace.jsonl](evidence/trace.jsonl), snapshots, or the SDK capture.
- **Source-backed**: read from the running installation's bundled JavaScript; relevant excerpts are in [source-excerpts.md](evidence/source-excerpts.md). This is not a live test or a guarantee for later T3 releases.
- **Unverified**: not exercised. Do not turn these into product promises.

## 1. Working connection recipe

### MCP: demonstrated

Mint this credential locally using T3's supported CLI. The extra **subject** argument is essential:

```sh
t3 auth session issue \
  --scope orchestration:read --scope orchestration:operate \
  --subject mcp-client --ttl 2h --label nook-spike-mcp --token-only \
  > /tmp/nook-t3-spike/token
chmod 600 /tmp/nook-t3-spike/token
```

Then use the official SDK, as in [probe.ts](probe.ts):

```ts
const client = new Client({ name: 'nook-step0-spike', version: '0.1.0' });
const transport = new StreamableHTTPClientTransport(
  new URL('http://127.0.0.1:3773/mcp'),
  { requestInit: { headers: { Authorization: `Bearer ${token}` } } },
);
await client.connect(transport);
const tools = await client.listTools();
const result = await client.callTool({ name: 't3_thread_read', arguments: { threadId } });
```

The SDK performs JSON-RPC initialization and gets a session header. Recorded wire exchange:

1. `POST /mcp`, JSON-RPC `initialize` → **200 application/json**, `mcp-session-id` header; server `{"name":"T3 Code","version":"0.1.6"}`.
2. `POST /mcp`, `notifications/initialized` → **202**.
3. SDK attempts `GET /mcp` for server notifications → **405**. SDK tolerates this; tool requests still work.
4. `POST /mcp`, `tools/list` → **200 application/json**, 66 tools.

The recorded SDK handshake negotiated MCP **2025-06-18**.

This is **Streamable HTTP with JSON responses**, not an SSE observation stream. See `mcp-wire` records for exact initialize request/response, negotiated version, and statuses. A transport session ID is distinct from the durable auth session ID used for retry namespaces.

The initially supplied CLI command without `--subject mcp-client` creates a `cli-issued-session`. It gives **401** at `/mcp`:

```json
{"error":"invalid_mcp_credential","message":"A valid T3 Code MCP credential is required."}
```

Source confirms `/mcp` accepts bearer sessions with `subject === "mcp-client"`. A CLI-created MCP-subject token with these scopes defaults to an **approval-required** mode ceiling. `orchestrator_capabilities` reported `parentThreadId: null`, inherited provider/model null, `runtimeMode: "approval-required"`, `interactionMode: "default"`.

**No additional scopes were issued.** OAuth metadata advertises `/oauth/mcp/authorize`, `/oauth/mcp/token`, and `/oauth/mcp/register`; the OAuth flow and higher mode ceilings were **not demonstrated**. Do not equate setting a subject with setting a mode ceiling.

### REST and websocket: demonstrated, separate ordinary token

Issue another token with the same two scopes, **without** the MCP subject:

```sh
t3 auth session issue \
  --scope orchestration:read --scope orchestration:operate \
  --ttl 2h --label nook-spike-observe --token-only \
  > /tmp/nook-t3-spike/observe-token
```

REST reads require:

```http
Authorization: Bearer <ordinary token>
x-t3-orchestration-protocol: 2
```

A missing protocol header gave **400 with an empty body**. An MCP-subject token at the REST endpoint gave **401** even with the correct header. Source explicitly rejects MCP-audience sessions outside `/mcp`.

For websocket:

```http
POST /api/auth/websocket-ticket/rpc
Authorization: Bearer <ordinary token>
```

Response shape:

```json
{"ticket":"<secret, redacted in evidence>","expiresAt":"<ISO timestamp>"}
```

Connect to:

```text
ws://127.0.0.1:3773/ws?orchestrationProtocol=2&wsTicket=<ticket>
```

Do not log this URL: the query includes a credential. [websocket.ts](websocket.ts) suppresses it. New client connections in the spike obtained fresh tickets. Ticket reuse/expiry behavior and direct bearer websocket authentication were **not tested**.

## 2. Tools and endpoints

The exact tool descriptions, input/output schemas, and annotations are saved in [tools.json](evidence/tools.json). **Listed does not mean authorized for every argument**: project deletion was listed but rejected by this MCP ceiling.

All 66 tools exposed to the two-scope MCP token:

```text
preview_dialog preview_status preview_open preview_navigate preview_resize
preview_set_appearance preview_act preview_evaluate preview_wait_for
preview_recording_start preview_recording_stop preview_snapshot
orchestrator_capabilities delegate_task task_status task_cancel t3_workflow_stop
t3_background_wait schedule_task list_scheduled_tasks delete_scheduled_task
request_secret create_threads t3_thread_list t3_thread_read t3_thread_update
t3_thread_send t3_thread_wait t3_thread_interrupt run_scheduled_task_now
t3_thread_search t3_thread_configure t3_thread_transfer t3_thread_organize
t3_pending_request t3_queue t3_attachment_prepare_upload t3_attachment_discard
t3_thread_send_attachments t3_thread_launch t3_project_list t3_project_read
t3_project_create t3_project_update t3_project_delete t3_project_clone
t3_environment_read t3_environment_preferences_update t3_preview_list
 t3_preview_close t3_worktree_handoff t3_worktree_status t3_worktree_list
link_pull_request unlink_pull_request list_thread_pull_requests
watch_pull_request unwatch_pull_request write_pull_request_guides
read_pull_request_guide device_list device_open device_close device_screenshot
html_render html_preview
```

No preview/browser, device, schedule, PR, or secret tool was invoked.

| Surface | Result and use |
|---|---|
| `POST /mcp` | Working SDK MCP transport with MCP-audience token. |
| `GET /mcp` | 405 during SDK connection; not a usable event feed here. |
| `POST /api/mcp` | 404, including with an ordinary bearer token and valid initialize body. |
| `GET /api/mcp`, `GET /api/event` | 200 **HTML SPA shell**, not MCP/event data. Check content type, not just HTTP success. |
| `GET /.well-known/t3/environment` | Working descriptor: environment ID, version, protocol 2, capabilities. |
| `GET /.well-known/oauth-protected-resource/mcp` | Working metadata identifies resource `http://127.0.0.1:3773/mcp`. |
| `GET /api/orchestration/shell` | Working protocol-2 snapshot with ordinary token. Evidence keeps only throwaway project/thread entries. |
| `GET /api/orchestration/threads/:id` | 200 `{snapshotSequence, projection, ...}`. Full snapshot tested. |
| `GET /api/orchestration/threads/:id/bounded` | 200 bounded projection plus history metadata. Tested repeatedly. |
| `GET /api/orchestration/threads/:id/transcript` | 200 transcript, tested. Not needed for status monitoring. |
| `GET /api/orchestration/threads/:id/history?cursor=...` | Invalid cursor test returned structured 400 `invalid_history_cursor`; valid multi-page history unverified. |
| `POST /api/auth/websocket-ticket/rpc` | Working ticket issuance with ordinary token. |
| `/ws?orchestrationProtocol=2&wsTicket=...` | Working Effect RPC websocket, described below. |

`/api/experimental/mcp/...` strings in the binary belong to bundled OpenCode protocol code; they were not established as T3 connector routes. The same misleading bundle is why finding `/api/mcp` or `/api/event` strings alone was insufficient.

## 3. Launch / question / answer / completion

[launch-request.json](evidence/launch-request.json) is the exact initial request. Its important fields:

```json
{
  "projectId":"1d11abd0-c753-498d-ba85-532408b1ba18",
  "title":"nook-step0-question",
  "runtimeMode":"approval-required",
  "interactionMode":"plan",
  "workspaceStrategy":{"type":"root"},
  "modelSelection":{"provider":"claudeAgent","model":"claude-haiku-5-5","options":[{"id":"effort","value":"low"}]},
  "clientRequestId":"nook-step0-question-v1",
  "message":"Connector test only. Do not inspect files or use shell. Use AskUserQuestion to ask exactly one question: Which word should I echo? Offer ALPHA and BETA. Wait for the answer, then reply with only the chosen word. Do not delegate."
}
```

`tools/call` returns an MCP result with `content`, `structuredContent`, and `isError`. Launch's structured result contains:

```text
threadId, link, projectId, modelSelection, runId, status
```

The first status was `preparing`; an immediate short wait saw `starting`; a subsequent read saw `running` and a pending structured question.

The first question was answered independently through the T3 UI; its history also contains an additional `creationSource: "web"` user turn. That is not attributed to the spike. A second question was driven entirely by [question-roundtrip.ts](question-roundtrip.ts):

1. Send to the existing thread using `t3_thread_send`, `mode: "auto"` and a new request key.
2. Observe `runtime-request.updated` with `kind: "user_input", status: "pending"`.
3. Capture a REST snapshot and its request/sequence; close MCP and websocket clients while that request is pending.
4. Create a new MCP client. Read the same thread and request.
5. Call `t3_pending_request` with `action: "respond"`, the exact `requestId`, and `answers: {"Choose a test color.": "BLUE"}`.
6. Response `{"sequence":28381}`. Wait returned `status: "completed", timedOut: false` and a completed `resultRun`. Final assistant text: **BLUE**.

`read` of a question returned `{requestId, questions:[{id, header, question, options, multiSelect, ...}]}`. Answer keys use the returned **question ID**, which happened to equal the question text for this Claude question; do not hardcode this equivalence for other providers.

Haiku 5.5 with effort low was selected as a small advertised model. T3's capability response did not provide prices, so **global cheapest-provider/model ranking and exact spend are unverified**. The failure probe used an intentionally invalid model and no productive work. All prompts were trivial.

## 4. Machine-readable state table

Payloads below are **field excerpts**, not complete fabricated responses; complete observed payloads are in the linked evidence. Run state, request state, transport state, and task state are separate axes.

| State | How to detect | Payload excerpt / evidence |
|---|---|---|
| Idle | MCP read has `thread.status: "idle"`, no active run; wait can return `status: "idle", runId: null`. | Advertised schema/source only; **not live-tested**. |
| Preparing / starting | Launch result and wait status, or `projection.runs[].status`. | Observed initial `{"status":"preparing"}` then `{"status":"starting","timedOut":true}`. |
| Running | Exact run record or MCP thread/read status; keep the run ID. | Observed `thread.status: "running", activeRunId: <run>, pendingRequestCount: 1`. |
| Question pending | `runtimeRequests[]` has `kind: "user_input", status: "pending"`; corresponding `turnItems[]` item `type: "user_input_request", status: "waiting", requestId, questions`. MCP `t3_pending_request(list/read)` retrieves it. | [question-pending-snapshot.json](evidence/question-pending-snapshot.json). **Run still showed running**, so `waiting` is not a reliable question detector. |
| Approval pending | Pending runtime request of kind `command` in this test; timeline `type: "approval_request", status: "waiting", requestId, requestKind, prompt`. Other provider approval kinds are advertised, not tested. | [approval-pending-snapshot.json](evidence/approval-pending-snapshot.json): `requestKind: "command", prompt: "printf spike-approved > approved.txt"`. MCP pending-question list returned **empty**. |
| Question / approval resolved | Same runtime request changes to `status: "resolved"`, with `resolvedAt` and `answers` or `decision`. | Observed question answers and approval `decision: "accept"` in websocket events. Acceptance itself does not prove command/turn completion. |
| Waiting (run) | Run record `status: "waiting"`. Inspect requests, child work, and subsequent events to interpret. | Observed transient waiting **after provider-turn completion and before final checkpoint/run completion**. Do not label every waiting run “waiting for user.” |
| Finished provider turn | `provider-turn.updated` payload status `completed`. | Observed before `run.updated` status `waiting` and then `completed`; provider-turn completion alone is insufficient. |
| Finished run / turn | Matching `run.updated` status `completed`, or `t3_thread_wait` `timedOut:false` with matching run ID/status. `activeRunId` becomes null. | Question and approval runs completed. Later user messages started additional runs in the same thread. A thread is not permanently “done.” |
| Delegated work settled | `t3_thread_wait({untilDelegatedWorkSettled:true})` returns `timedOut:false`, `resultRun`. | Demonstrated with **no child work** only. Source includes child work/completion-delivery in settlement; **live child case unverified**. |
| Waiting on children | Internal `delegatedTaskProgress` reports `waiting_for_children` when work runs are terminal but subagents/background work or their completion deliveries remain active. `task_status.workState` exposes it to an eligible T3 parent. | **Source-backed only.** Source condition: active child status OR `completionDelivery.state` pending/claimed OR provider thread `pendingBackgroundTasks.length > 0`. See source excerpts. No observed child payload is claimed. |
| Task result available | Parent-scoped `task_status.workState: "result_available"` and result/summary, distinct from a child's first finished turn. | **Schema/source only.** External `delegate_task` refused with `thread_credential_required`; source accounts for restart continuation and undelivered completions. |
| Failed run | Matching run status `failed`; timeline `type: "error", failure` for reason. | [failure-snapshot.json](evidence/failure-snapshot.json): `{"class":"provider_error","message":"Claude gave up after repeated API errors.","code":"api_error_404","retryable":null}`. Wait and read both returned failed. |
| Stop requested | `t3_thread_interrupt` result `status: "interrupt_requested"`. | Observed; wait for terminal state before presenting “stopped.” |
| Interrupted | Matching run terminal `status: "interrupted"`; not the same as `cancelled`. | Observed interrupt → wait `{"status":"interrupted","timedOut":false}`. A second interrupt returned interrupted. [interrupted-snapshot.json](evidence/interrupted-snapshot.json). |
| Queued / cancelled / rolled_back | Declared run statuses. | **Not exercised**. Cancel API for top-level work in this spike was `t3_thread_interrupt`, producing interrupted. |
| Request expired / cancelled / not resumable | Runtime request statuses include `expired`, `cancelled`; `responseCapability.type` can be `live`, `message`, or `not_resumable` with reason. | **Schema/source only.** Tested requests were live/resumable after client reconnect. |
| Disconnected | Client websocket close/error or failed HTTP/MCP call; maintain locally with last successful sync time. | Client closes observed; service continued. No universal server `stale` run enum was proved. |
| Stale / auth required | Connector policy: deadline since successful ping/sync, or 401. | Ping → Pong and revoked-token **401** demonstrated; stale timeout duration is a proposed client policy. Silence alone is not failure. |

### Approvals need the second surface

MCP's `t3_pending_request` supports questions and explicitly cannot approve permissions. The approval test used this exact websocket payload shape:

```json
{
  "_tag":"Request","id":"2","tag":"orchestration.dispatchCommand","headers":[],
  "payload":{
    "type":"runtime-request.respond",
    "commandId":"nook-step0-approval-response-v1",
    "threadId":"<actual thread ID in trace>",
    "requestId":"<actual request ID in trace>",
    "decision":"accept"
  }
}
```

Response:

```json
{"_tag":"Exit","requestId":"2","exit":{"_tag":"Success","value":{"sequence":28734}}}
```

The approval resolved, `approved.txt` was created only in the throwaway repo, and the assistant returned **APPROVED**. Other decisions (`acceptForSession`, `acceptAlways`, `decline`, `cancel`) are source/schema values, **not tested**. Nook should bind approval UI to the exact pending request/command and let the server reject stale replies.

## 5. Observation without LLM tokens

**Recommended: websocket `orchestration.subscribeThread`, not `/api/event`, MCP server notifications, or parent completion wakes.** All observation calls here are ordinary code/API reads, without asking an LLM to inspect progress.

Websocket framing is **Effect RPC JSON, not JSON-RPC/MCP**:

```json
{"_tag":"Request","id":"1","tag":"orchestration.subscribeThread","payload":{"threadId":"<id>","requestCompletionMarker":true,"acceptBoundedSnapshot":true},"headers":[]}
```

Frames:

```text
{_tag:"Chunk", requestId:"1", values:[{kind:"snapshot", snapshotSequence:N, projection:..., historyCursor:..., hasMoreHistory:...}]}
{_tag:"Chunk", requestId:"1", values:[{kind:"synchronized"}]}
{_tag:"Chunk", requestId:"1", values:[{kind:"event", sequence:N+..., event:{id,threadId,runId,type,payload,...}}, ...]}
```

**Process every value in every chunk**; a replay response in this test contained **23 events in one chunk**. Handle a JSON frame or array of frames. [websocket.ts](websocket.ts) sends `{_tag:"Ack",requestId}` for chunks. Ping → `{_tag:"Pong"}` was demonstrated. A `synchronized` marker means the feed has caught up, **not** that the agent/task completed.

Persist the cursor **after applying/persisting state**. `snapshotSequence` establishes the snapshot baseline; event `sequence` advances it. IDs/sequences are opaque, and sequences can have gaps (other threads, coalescing). Upsert the event's corresponding record by ID or treat relevant events as invalidations and refresh a bounded snapshot. Unknown event types should trigger resync rather than a guessed state transition.

A practical first connector can subscribe per owned thread and debounce snapshot refreshes around relevant events. This avoids implementing all T3 projection reducers initially. Refresh immediately for pending runtime requests and terminal runs, and coalesce text/progress refreshes. Full event reduction can come later. Bounded history may omit earlier rows: respect `hasMoreHistory` and `historyCursor`; do not treat the window as complete history.

**Replay:** recreate connection with a new ticket and the same thread/cursor:

```json
{"threadId":"<id>","afterSequence":28376,"requestCompletionMarker":true,"acceptBoundedSnapshot":true}
```

Observed replay contained resolved request events, final assistant message, and completed run at sequence **28398**, then `synchronized`. A deliberately impossible cursor (`999999999`) caused a fresh **snapshot**, then synchronization. Source additionally replaces replay with a snapshot above **128 events** or **1 MiB raw/encoded replay payload**, or across a recreated thread. Those size/count boundaries were **not stress-tested**. The live stream coalesces some running-item/text updates: this is a state stream, not a lossless token audit log. No indefinite event-retention guarantee was proved.

**If only MCP is available:** use a small metadata read, e.g. `t3_thread_read({threadId, afterPosition:lastPosition, limit:1, runLimit:1, maxCharsPerItem:1})`. It still returns thread status, active/latest run IDs, and pending request count. Follow pending requests with `t3_pending_request(list/read)` or activity/snapshot reads; approvals require the second surface. Paging positions identify timeline rows; they are **not revision cursors** for mutable rows, so do not rely on incremental positions for changing streaming text.

Suggested fallback interval: **5 seconds while active, 15–30 seconds while quietly pending/idle**, configurable, with jitter/backoff on errors. These intervals are recommendations, not T3 guarantees. `t3_thread_wait` is a cheaper one-shot server wait when only completion matters; use a bounded timeout plus separate question checks. An external wait timed out without a `next` instruction: it has no parent wake destination. Do not apply the internal delegate prohibition to external top-level observation, or wait forever for an internal parent wake.

### Read side effects

- Two consecutive tiny external `t3_thread_read` calls left the REST snapshot sequence and runtime requests unchanged (`repeat-read-comparison` in trace).
- Source explicitly skips parent task delivery acknowledgements when the MCP caller has no parent thread. Thus this external reader does **not** mark some unrelated T3 parent's task delivered via that code path.
- Internal T3-parent `task_status`, or reading the terminal result of its direct child, **can mark delivery**. That behavior is documented in tool descriptions and source, but was **not live-tested** here.
- REST snapshot/subscription code can hydrate legacy transcripts; the “no sequence change” observation is for these new test threads, not a universal no-write guarantee for migrated data.
- No MCP resource subscription or durable MCP notification replay contract was proved.

## 6. Reconnect and idempotency

### Reconnect: demonstrated, no service restart

Both clients were dropped while a question was pending. A fresh SDK client read the same request, answered it, and got completion. The websocket was later recreated from the saved pre-answer cursor and replayed missed completion events. A bad future cursor yielded a snapshot fallback. T3 continued independently of the script connections.

Nook must persist `{environmentId, projectId, threadId, runId, link, authSessionIdentity, clientRequestId, lastAppliedSequence}` plus its wake condition. On re-auth/reconnect, resynchronize before deciding whether to wake. Socket failure is connector state, not proof of task failure. Suggested heartbeat policy: ping every 15 seconds, mark stale after 45 seconds without a response; these timing values are untested policy choices.

**Service restart, provider crash, long disconnect retention, and pending-request survival across a T3 restart are unverified.** The plan calls for a restart test, but this task explicitly forbids stopping/restarting the service. Source advertises provider session restart capabilities; that does not substitute for a live test.

### Launch idempotency: native and demonstrated within one credential session

`t3_thread_launch` accepts `clientRequestId`. Repeating the exact launch request on a **fresh SDK transport** returned the **same thread ID and initial run ID**, first while running and later after other runs existed. No duplicate launch/initial prompt resulted. Do not omit the key.

Source derivation:

```text
requestNamespace = "client:" + authenticatedSessionId
commandId = "mcp:launch:" + SHA256(JSON.stringify([requestNamespace, clientRequestId]))
threadId = commandId
initialMessageId = commandId
```

The durable auth session, not the temporary MCP transport session, scopes deduplication. **Token revocation/reissuance creates a new namespace** by source inspection; behavior across that change was **not live-tested**. Persist the operation and original session identity before dispatch. On an ambiguous timeout, retry unchanged arguments/key with the **same credential session**. If credentials had to change, reconcile saved IDs or search/list the known project using a unique title/operation marker; flag ambiguity rather than launch again blindly. Title search is correlation assistance, not an idempotency guarantee.

Behavior for a reused key with changed arguments, simultaneous retries, server crashes mid-launch, and launch replay after deletion was **not tested**. `t3_thread_send` also accepts a request key and returned a stable-looking session-scoped message ID; send retry deduplication was source-backed but not exercised. The displayed tool annotation says `idempotentHint:false` despite the documented key mechanism: rely on the tested keyed contract, not that generic annotation alone.

## 7. Changes / constraints for PLAN-v3 §0.5 and §7

1. **Fix the endpoint claim:** `/mcp`, not `/api/mcp`. The runtime contained unrelated bundled route strings.
2. **MCP SDK reuse is valid**, but an MCP-only connector cannot deliver the demonstrated approval flow or replayable feed. Add a small protocol-2 REST/Effect-websocket adapter behind the T3 connector. There is no need to fork T3.
3. **Provision credential audiences explicitly.** Two scopes suffice for the demonstrated lifecycle, including websocket approval. Two token audiences were needed. The CLI-issued MCP token is approval-required; broader modes require separately validating T3's intended grant/ceiling mechanism. Both tokens are server-side secrets, not browser credentials.
4. **Top-level threads are the external unit.** `delegate_task` with a valid outside MCP session failed with `thread_credential_required` (saved in [delegate_task.json](evidence/delegate_task.json)). `task_status`/parent wakes are not an external task service. Nook can supervise top-level threads through the feed; if those threads themselves delegate, settlement must use the broader T3 contract and still needs a live child-work test.
5. **Use native keyed retries.** §7's “never retried blindly” should mean never without the persisted native request key and session binding. A same-key/same-session retry is demonstrated safe for the tested cases.
6. **Detect questions/approvals independently of run status.** Runs may still say running while blocked on a question. A transient waiting run may instead be checkpoint/finalization work.
7. **Do not conflate finished turn, provider turn, and finished work.** The `untilDelegatedWorkSettled` option is promising, but this spike did not validate live child work or completion delivery. Keep that as an explicit acceptance test before a multi-thread “all done” UI ships.
8. **Loopback remains loopback.** No bind, tunnel, Tailscale, or TLS configuration changed. Remote RHEL/Podman-to-T3 reachability and authentication through that path remain a deployment test.
9. **Grants are broader than a project.** The tool surface can list/access other thread/project functions; nook must keep its own allowlist of approved thread IDs/projects and not forward arbitrary model-supplied IDs. Permission and mode checks still apply server-side.
10. **Cleanup can require the local CLI.** Archiving all three threads worked through MCP. `t3_project_delete` was denied: “Changing projects or environment settings needs a live full-access/default calling thread or a full-access client.” No scopes or ceiling were escalated; local `t3 project remove <throwaway-path> --force` completed cleanup.

## 8. Proposed nook connector boundary

[connector.ts](connector.ts) defines the proposed TypeScript interface: `launch`, `send`, `read`, `observe`, `cancel`, plus `respond` and `wait`. It is **a proposal, not a production implementation**.

Mapping:

| Method | T3 call / semantics proved |
|---|---|
| `launch` | MCP `t3_thread_launch` with persisted request key, explicit project/model, root workspace, approval-required mode. |
| `send` | MCP `t3_thread_send`; auto-start of an idle/completed thread demonstrated. Queue/steer/restart advertised only. |
| `read` | Ordinary-token REST bounded snapshot for raw state; MCP read for bounded text/status. Preserve provider-native fields. |
| `observe` | Ordinary-token ticket + Effect RPC subscribeThread, snapshot/event/synchronized, connection state kept locally. |
| `cancel` | MCP `t3_thread_interrupt` for the exact run; await interrupted/terminal state. Not `task_cancel` for a top-level thread. |
| `respond(question)` | MCP `t3_pending_request` read/respond, question-ID keyed answers. |
| `respond(approval)` | Ordinary-token websocket `orchestration.dispatchCommand`, runtime-request.respond with exact request ID. |
| `wait` | MCP `t3_thread_wait`; distinguish timeout, terminal run, and optional delegated-work settlement result. |

Keep raw snapshot/events alongside a small projection. Expose connector staleness separately from T3 execution state. Wake code should key observations by environment/thread/run/request IDs, debounce completions, and reconcile a fresh state before notifying or replying. A structured request is reliable only when it exists; an agent that asks a question in plain prose instead is an **unverified detection case**, not something this contract can infer from run status alone.

## 9. Cleanup and validation

[evidence/cleanup.json](evidence/cleanup.json) records three threads archived, the temporary T3 project removed with all its threads, target directory removed, all four sessions created during the spike revoked (including the initial wrong-audience token and short JSON-format probe token), credential files deleted, and revoked MCP token → 401. T3 service was untouched.

`npm run verify` audits the retained evidence without any server connection or LLM work. [summary.json](evidence/summary.json) lists demonstrated checks and remaining gaps. Small prompts, three threads, no production project mutation, no extra token scopes, no git commit/push.
