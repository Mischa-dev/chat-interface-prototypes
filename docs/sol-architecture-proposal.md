# nook: a durable assistant with configurable behavior

Independent architecture proposal · 5 November 2026

## 1. Recommendation and the few nouns

Keep SvelteKit and Svelte 5. Replace adapter-static with adapter-node; add a separate Node worker from the same TypeScript codebase. Use PostgreSQL for durable state, a local filesystem blob store initially, SSE for browser updates, official provider SDKs behind thin adapters, and an ordinary database-backed scheduler. Do not introduce Redis, Kubernetes, a workflow platform, or an autonomous-agent framework initially.

The organizing idea is **commands create durable work; events describe what happened; policies decide what may happen next**. The browser renders this system and submits commands. It never owns model execution.

Use five domain nouns, inside a Workspace security boundary:

| Noun | Responsibility | Examples of configuration |
|---|---|---|
| Conversation | Ordered history, branches, participants, pending inputs | Group reply policy; pinned model selection |
| Agent | Versioned instructions and references to capabilities | Persona/avatar; primary and wake models; memory scope; tool grants |
| Run | One durable unit of work with child operations | User reply, compaction, memory extraction, external-result wake |
| Resource | Typed, identified information or external work | Attachment, artifact, memory, external coding thread |
| Policy | Validated rules applied to commands/events | Approval rules, budgets, retrieval, wake conditions, group routing |

An integration supplies tools and external events; it is a Resource connector, not another agent architecture. A trigger is a Policy matching an event and scheduling a Run. Policies are typed data with a small supported vocabulary, not arbitrary JavaScript. Code implements behavior once; configuration selects and bounds it. Configuration can change timing, models, tools and presentation, but cannot disable authentication, tenant isolation or artifact sandboxing.

For example, an agent can reference `primary: daily`, `wake: economical`, `memory: personal`, and `tools: coding`. The coding integration references a user-configured endpoint and credential. A wake policy names events, debounce, deadline, model profile and permitted actions. None names the owner, a hostname or a hardcoded provider. Resolve configuration by workspace default → agent → conversation → explicit accepted-command override; save the resolved version on the run. Secret rotation resolves a credential reference at execution without silently changing providers.

Keep configuration approachable: presets, an effective-settings inspector, and advanced JSON import/export with schema versions. No visual workflow editor yet. Themes/layouts stay independently customizable. Adding a provider or tool should not require editing a persona or widget component.

**Grounding in the prototype:** `chat.svelte.ts` already scopes work by thread, but `gens`, `queues`, `compactingIds` and cancellation tokens represent overlapping state. Queued entries retain only effort/speed overrides; later execution reads mutable global model/agent settings. `types.ts` closes provider identifiers into a union; `models.ts` contains mock model names and timing. Preserve the capability-oriented UI, not these implementation contracts. `WidgetHost.svelte` already passes stable widget IDs. However, `ArtifactView.svelte` looks up and persists artifact state through the message selection ID despite `Artifact.id` existing. Separate those identities before real artifacts arrive.

## 2. Deployment, execution and reconnects

Use a supported Node LTS release and SvelteKit's existing route system for HTTP APIs and auth. [adapter-node produces a standalone server](https://svelte.dev/docs/kit/adapter-node). Bun's startup speed is not the important constraint here; prefer compatibility and operational familiarity. Organize shared server packages for contracts, database, runtime, providers and integrations; keep server code out of client bundles. A separate Go/Python backend would add contracts and deployment work without a demonstrated benefit.

Run two processes from one application image:

- **Web:** serves the UI, validates sessions and commands, accepts uploads, streams committed events.
- **Worker:** claims jobs, executes provider/tool operations, maintains external subscriptions and deadlines. All agent loops run here, including while the phone sleeps.

On RHEL, use rootless Podman Quadlet units managed by systemd, persistent PostgreSQL/blob volumes, SELinux-compatible mounts, automatic restarts and a dedicated service account. Existing cloudflared forwards the chat hostname to a loopback-bound web port. Keep database, worker and T3 management endpoint off the public ingress. Artifact content gets a separate restricted origin. Pin image/runtime versions; use a one-shot migration task before starting the new worker.

The web transaction accepts a command, stores its input/configuration and enqueues its run atomically. The worker uses a jobs table with due times, leases and bounded retry policies. PostgreSQL notification is a latency hint; scanning due jobs recovers missed notifications. A per-conversation lease with a monotonic fencing epoch permits one foreground writer. Every commit checks the epoch; a stale worker cannot append output after losing ownership. Waiting releases execution capacity.

**Browser transport:** authenticated `POST` commands plus one workspace SSE subscription, filtered by authorization. Each committed event has an ordered workspace cursor, entity ID and schema version. Persist text chunks at a short batching interval before publishing; do not write each token. On reconnect, replay events after the last applied cursor. If retention has removed those events, return a consistent snapshot plus its cursor, then continue. Establish replay/live delivery without a gap; deduplicate at the client. Browser streaming is independent of provider streaming.

Use periodic SSE heartbeats and disable proxy response buffering/caching. Reauthenticate reconnects; Access/session expiry displays “sign in to reconnect.” A disconnected browser never cancels a run. Slow clients receive bounded buffers and reconnect rather than consuming unbounded RAM. SSE is sufficient until voice adds a genuinely bidirectional realtime transport.

A worker crash does not magically resume a provider's TCP stream. Preserve committed partial output, mark the interrupted attempt, and offer or policy-authorize a new attempt. Never automatically replay an ambiguous mutating tool. This distinction must be visible: resumable *application history* is not exactly-once external execution.

## 3. Persistence and identity

Choose PostgreSQL now. SQLite WAL would comfortably serve one user and is simpler to back up, but web/worker concurrency, job claiming, search and future workspace isolation make PostgreSQL worth one additional service. Avoid writing a cross-database abstraction or promising an untested SQLite mode. Use explicit SQL migrations and a typed query layer; PostgreSQL is also the initial queue and full-text search engine.

The following are logical tables, not independent services:

| Tables | Important fields |
|---|---|
| `users`, `identities`, `sessions`, `workspaces`, `memberships` | Stable user ID; identity issuer/subject; session hash/expiry; workspace role |
| `agents`, `agent_versions`, `model_profiles`, `policies`, `integrations`, `credentials` | Versioned validated configuration; adapter identifier; encrypted credential reference |
| `conversations`, `participants`, `messages`, `message_parts` | Workspace ID; branch ancestry; author; typed text/tool/artifact parts; revisions |
| `accepted_inputs`, `runs`, `operations`, `tool_calls`, `approvals` | Unique client request ID; immutable resolved config; state/epoch; attempts; argument hash; approval bounds |
| `events`, `jobs` | Ordered cursor; versioned payload; due time; lease; deduplication key |
| `external_tasks`, `wait_sets`, `external_events` | Integration/native task ID; status/version/cursor; wake policy; seen-event key |
| `blobs`, `attachments`, `artifacts`, `artifact_versions`, `resource_state` | Blob key/hash/size/MIME; stable resource ID; immutable artifact version; optimistic state revision |
| `memories`, `memory_revisions`, `context_checkpoints`, `usage_ledger`, `preferences`, `layouts` | Source references; scope; retrieval index; token/cost accounting; versioned UI documents |

Every tenant-owned row has `workspace_id`; identity/auth roots are the deliberate exceptions. Composite foreign keys prevent cross-workspace references. Repositories require a workspace context obtained from the authenticated principal, never trusted from model arguments. Add row-level security as defense in depth using a non-owner application role and transaction-local workspace context; test missing-context and cross-workspace cases. [PostgreSQL documents the owner/superuser bypasses](https://www.postgresql.org/docs/current/ddl-rowsecurity.html), so “we enabled RLS” alone is insufficient. No billing, invitations or organizations are needed now.

Store blobs outside the web root on a mounted directory. A small `BlobStore` interface supports put/get/delete and later an S3 implementation. Use random storage keys and database ownership checks, not user filenames as paths; avoid cross-tenant deduplication. Validate actual type and size, constrain image decompression, and isolate any file text extraction. Authenticated download handlers set safe content disposition. Uploads are finalized before acceptance; abandoned uploads are garbage-collected. Existing mock attachment names cannot recover files never uploaded.

Migrate localStorage with a previewed, idempotent import mapping legacy IDs to server IDs. Preserve rice/layouts, but remap artifact links explicitly. Server storage becomes authoritative for chats, queues and artifacts. IndexedDB may hold drafts and a bounded offline command outbox; reconnect commands retain their request IDs and configuration, with an explicit “send queued offline inputs” preference. Client logout clears sensitive caches. Theme cache can remain local.

Keep artifact IDs distinct from message IDs and widget instance IDs. Rearranging/unmounting widgets never deletes resources. Branching references immutable message/artifact versions; mutable checklist state is copied by default to avoid surprising shared edits. Version all exported documents and validate imported IDs. Back up PostgreSQL and blobs coherently, encrypt backups, and test restoration including credential-key recovery.

## 4. Authentication and secrets

For this deployment, use **Cloudflare Access backed by an MFA-protected identity provider, plus app-owned sessions**. Access limits public exposure; nook still enforces identity and authorization. Validate the Access JWT signature, issuer, audience and expiry using the team's published keys, then map its stable subject to an allowlisted identity and workspace. Do not trust an email header. [Cloudflare explicitly describes JWT validation at the application](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/).

After successful validation, issue a rotating opaque, database-backed session in a `Secure`, `HttpOnly`, host-only cookie, with CSRF/Origin protection on mutations and bounded expiry. Revalidate the edge identity as appropriate on requests and bound session lifetime to the upstream assertion. Disable signup; initial owner enrollment is an operator action, not “the first visitor wins.” Keep all origin ports private so Access cannot be bypassed. Session revocation and an owner-only credential/settings screen are essential.

I would **not require a second passkey ceremony in version one**: good upstream MFA plus correct JWT validation and app sessions provides a strong, understandable chain. Add app passkeys using a maintained WebAuthn implementation if independent login/recovery is desired; do not invent cryptography. Keep identity adapters separate from membership/session logic. SaaS can replace the Access identity adapter with OIDC/passkeys without changing chat authorization. Decide the recovery procedure before exposing the hostname.

Encrypt provider and integration credentials with authenticated encryption, recording a key version; load the master key from a root-controlled systemd credential outside PostgreSQL and backups. Include workspace/credential identity as authenticated context. Only workers decrypt for calls; the UI gets redacted metadata and replace/revoke actions. Rotate keys by rewrapping encrypted records. Encryption at rest protects a stolen database, not a compromised worker. Never include secrets in prompts, exported rice, error dumps or telemetry. Treat API billing/access as a separate setup check from the owner's consumer subscriptions; make no entitlement assumption.

## 5. Provider boundary and real run semantics

Start with thin adapters over official OpenAI and Anthropic SDKs: OpenAI Responses and Anthropic Messages. Nook owns history, tool execution and orchestration. The [Vercel AI SDK offers provider and Svelte integration](https://ai-sdk.dev/docs/introduction); it would accelerate many-provider support, but its message/loop abstractions should not become the database contract. With two initial providers, explicit adapters make cancellation, native continuation blocks and caching easier to inspect. Reconsider using AI SDK *inside* an adapter when provider count grows.

```ts
interface ProviderAdapter {
  capabilities(modelRef: string): ModelDescriptor;
  generate(request: FrozenProviderRequest, signal: AbortSignal):
    AsyncIterable<ProviderEvent>;
}
// ProviderEvent: textDelta | reasoningSummary | toolCallDelta |
// citation | usage | completed | failed
```

The internal conversation format uses typed content blocks, tool-call IDs and matching results. Retain opaque provider continuation/signature blocks where required, namespaced by adapter; they are not portable assistant text. Switching providers rebuilds context from portable content, rather than replaying incompatible reasoning blocks. Never manufacture “thoughts” from hidden reasoning; show only provider-supplied summaries or neutral progress.

Capabilities come from tested model descriptors, not guesses based on names. Replace `ProviderId` with adapter IDs plus connection IDs, and model IDs with connection/native-model references. Keep existing normalized UI controls, but enrich their metadata: supported native values, constraints, unavailable reasons, modalities and tool/schema support. “Fast” must describe the actual service tier/option and potential extra charge. Steering is principally a runtime behavior; do not advertise it as a native API guarantee. Model discovery supplements a configurable catalogue; unknown capabilities default to unsupported. Native escape-hatch options are schema-validated and snapshotted. No silent downgrade or expensive fallback.

Adapters normalize partial tool arguments, stop reasons, errors and final usage. Assemble and validate the full tool call before execution. Keep provider-native details for audit. Prompt caching is an adapter optimization: stable instructions/tool schemas first, dynamic memory/input later; track cached tokens separately. [OpenAI supports automatic caching](https://developers.openai.com/api/docs/guides/prompt-caching); [Anthropic exposes cache controls](https://platform.claude.com/docs/en/build-with-claude/prompt-caching). Do not assume identical cache semantics. Record actual and estimated usage, pricing version, cache reads/writes, reasoning charges where reported, and unknown final usage after disconnects. Reserve budget before calls and reconcile afterward.

**State machine:** one foreground lane per conversation: `idle → scheduled → running → idle`, with explicit `compacting`, `awaiting_approval`, `waiting_external`, `cancelling` and recoverable `blocked` states. Runs have terminal outcomes `completed/cancelled/failed/interrupted`. Queue entries are durable inputs, not another busy flag. Message display states are projections. Background memory jobs use a separate lane and cannot append conversation output directly.

At input acceptance capture request ID, resolved model/connection/options, agent version, tool schema/grants, memory policy, attachments and group speaker plan. Context is assembled at execution from the accepted history boundary plus preceding queued inputs and their completed replies; the configuration stays frozen. Editing a queue item creates a new revision. Repeated request IDs return the existing accepted result. Regeneration and edits create new message/run revisions, retaining provenance rather than deleting history silently.

The loop builds bounded context, calls the provider, commits chunks, validates proposed tools, checks policy/approval, executes permitted operations, appends results and continues within turn/time/cost limits. Group reply policies choose ordered child runs: all, mention-based or round-robin; relevance classification is an optional budgeted operation. Cap group turns to prevent agents conversing indefinitely.

Every operation owns its abort controller, network reader, timer, lease and child handles, released in `finally`. Cancellation targets run/operation IDs and epochs. A stop request aborts the active provider call and marks partial output; late callbacks fail fencing checks. Stopping a reply pauses queue draining by default, with a separate “continue queue” action. External coding threads continue unless explicitly cancelled under their own grant.

**Steer:** at a tool/turn boundary, append the new input before the next provider call. During text streaming, an optional sentence-boundary detector waits only up to a configured short deadline, then aborts the request and starts a continuation with preserved partial output and new input. It cannot inject tokens into the running request or interrupt a side effect safely. In tool execution, wait for a safe tool boundary or offer explicit cancellation. During reasoning without visible boundaries, use the deadline rather than pretending to inspect thoughts. Queue runs after completion; stop-and-send cancels immediately and prioritizes the new input. [OpenAI](https://developers.openai.com/api/docs/guides/streaming-responses) and [Anthropic](https://platform.claude.com/docs/en/build-with-claude/streaming) document typed incremental streams; this continuation behavior is nook's contract.

Compaction is a durable operation over an explicit message range. Keep originals, source links, instructions, decisions, unresolved tasks and tool-call/result pairs. Install a checkpoint atomically only if its base revision still matches; never compact away pending approvals or the only source of a memory.

## 6. T3 Code: durable handoff and selective wake

Provide a general server-side MCP client connector. Remote MCP connections use negotiated Streamable HTTP; operator-installed stdio servers may run in restricted subprocesses. Never let chat content install executable servers or arbitrary network endpoints. The [versioned MCP transport specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) describes transport mechanics, not a promise of domain-specific thread completion notifications. Pin/test supported versions against T3 Code v0.1.6.

Treat the T3 routes/scopes in the brief as verified inventory; event shapes, replay retention, lifecycle meanings and authentication for each route remain implementation spike items. A route named `/api/event` does not establish a usable completion feed. Keep those details in a T3 connector exposing `launch`, `send`, `read`, `observe` and optionally `cancel` capabilities.

1. **Propose and approve a batch.** The assistant offers a concrete launch card: task briefs, targets/checkouts, maximum threads, allowed follow-up actions and budget. “Yes” binds an approval to the batch/argument hash, conversation, policy version and expiry. Discover T3 capabilities before launch. Default to the smallest useful batch; threads are never launched merely because a model suggested them.
2. **Launch and register.** Create one durable operation per launch and save each returned native ID/link immediately. Use scoped bearer tokens issued by the owner's configured T3 operator; separate read-only watcher and operate credentials when possible. Never fabricate scopes beyond the documented `orchestration:read`/`orchestration:operate`. Connect privately over loopback/VPN or a narrowly protected endpoint. The browser never receives the bearer token.
3. **Observe with code.** Prefer a documented authenticated event feed, filtered to tracked tasks, with reconnect cursors if supported. Otherwise use bounded HTTP status reads on a configurable interval with backoff, jitter and deadlines. No model invokes a wait/status tool repeatedly. Even with a feed, reconcile after reconnect and periodically to repair gaps. If T3 task tooling explicitly prescribes a notification mechanism, follow it instead of adding competing polling.
4. **Persist a wait set.** Store task IDs, last observed versions, pending questions, condition, timeout, policy version and wake-model profile. Normalize provider events into `task.finished`, `task.failed`, `task.question`, `task.stale`. Deduplicate on native event/version, or a stable state hash if no event ID exists. A database transaction updates state and schedules at most one wake job per changed wait-set version.
5. **Wake selectively.** Ordinary progress updates go directly to UI events for zero model tokens. Configurable predicates can wake on any completion, all completions, failure, question or deadline; debounce bursts. A wake run gets a deterministic digest of changed tasks, outcomes and explicit questions. Full transcripts stay outside context; bounded transcript excerpts are fetched only when needed. Optional cheap summarization is cached by transcript revision, with source references and size limits; summaries are untrusted evidence, not authority.
6. **Decide, then park.** The configured wake model returns a schema-validated action through `resolve_wait`: `respond`, `wait`, or `escalate`. `wait` includes remaining task IDs, a supported next condition and deadline. `respond` may publish a partial answer while retaining a wait subscription. `escalate` requests the configured stronger model with a bounded evidence bundle, subject to budget. A model cannot invent watched tasks, extend grants or launch replacements through this tool. Waiting checkpoints the run and releases the worker; no LLM request remains open.

With four threads, the cheap wake model may see three complete and choose `wait { remaining: [fourth], until: terminal_or_question }`. A fourth-thread question wakes it sooner. If all tasks are terminal, reject an impossible “wait for the rest” and require response/escalation or show blocked status. Cap wake calls/escalations per batch; enforce a maximum wait lifetime. Timeouts and questions must reach the user even when budget prevents a model call. An unavailable wake model leaves a visible retryable job; fallback is opt-in configuration.

Avoid races: user inputs and wake runs share the conversation lease. Immediately before execution, recheck wait version, cancellation and latest user input. Coalesce stale wakes; never interrupt a new user reply with an obsolete completion. Register waits transactionally with a completion check so a thread finishing during registration is not lost. Worker restarts reload subscriptions from the database.

**Exactly-once limitation:** nook request IDs prevent duplicate local commands, not duplicate remote launches. Use a remote idempotency facility if verified; otherwise attach a correlation marker and reconcile inventory after an ambiguous timeout. Mark uncertain launches for review instead of retrying blindly. Persistent “unknown external outcome” is preferable to two coding threads modifying the same repository.

The UI shows a durable task card: links, 3/4 complete, last synchronized time, questions, wake model, remaining budget, and “waiting for fourth.” Questions have focused reply actions. Read-only observation is preauthorized; answering, sending new instructions, cancelling or launching more tasks follows explicit grants. Expose status through a widget, but hiding it cannot stop tracking. Notifications can be in-app initially; phone push requires a later notification integration.

## 7. Rich output as resources, not executable chat markup

Give the model a schema-validated `artifact.create/update` tool. Its formats are Mermaid, Vega-Lite, sanitized SVG, and sandboxed HTML/CSS/JavaScript. Require a title, textual equivalent, responsive intent and structured payload; persist immutable versions. Start with diagrams/charts and existing checklist/timer renderers; add HTML after isolation is verified. Prompts teach when visuals aid an answer and provide small format examples. No dependency on a private ChatGPT rendering protocol.

Untrusted renderers run in an iframe on a **separate, cookieless origin**, preferably a separate registrable domain. Use `sandbox="allow-scripts"` only for interactive content, omitting same-origin, forms, popups, top navigation and downloads. Set a response-header CSP denying network connections, remote images, frames, objects, forms and workers; allow only necessary local/data assets and packaged vetted renderer code. Do not load arbitrary CDNs or render generated HTML/SVG in the app DOM. [MDN explains iframe sandbox permissions](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe); sandboxing still requires abuse testing and resource bounds.

Fetch private artifact data through the authenticated parent and transfer it into the trusted renderer wrapper after load. Bind a MessageChannel to that exact iframe; validate message schema, artifact version and a per-render nonce. Opaque sandbox origins make a simple `event.origin` comparison insufficient. Restrict the bridge to resize, bounded local state updates and explicit parent-mediated actions. No generic fetch/tool-execution bridge, session token or arbitrary file access. Artifact state mutations use revision checks; network/tool requests require a separate app action and approval.

Cap payload size, chart rows and rendered elements; suspend hidden frames, offer a reload/stop control, and retain static/text fallback. An iframe is not a hard CPU quota: test hostile loops and mobile memory pressure, and disable arbitrary script artifacts if isolation is inadequate. CSP does not reliably prevent every self-navigation or exfiltration path from arbitrary JavaScript. Do not pass secrets or automatically inject private conversation data into executable artifacts; use trusted declarative renderers for confidential data. Treat arbitrary HTML as an opt-in capability and mediate external links in the parent where possible. Phone mode defaults to a readable card, touch-friendly controls and an expand sheet, with intrinsic sizing rather than mandatory sideways scrolling. Do not execute incomplete streaming code; preview only complete validated versions.

## 8. Memory that earns trust

Memory should remember useful, attributable facts rather than automatically accumulating every sentence. Separate three layers: **explicit pinned profile**, **scoped fact/decision records**, and **conversation checkpoints**. Tool transcripts and attachments remain evidence, not automatically accepted memories. Agent instructions and permissions are never writable through memory.

First version: PostgreSQL rows and full-text search, with no vector service. A memory has scope (personal/workspace/project/conversation), kind, canonical text, source message/resource references, author, explicit/inferred status, timestamps, validity/expiry, sensitivity and revision/supersession links. Personal memories are accessible only to authorized agents in that user's context, not every future workspace member.

Expose `memory.remember`, `search`, `revise` and `forget` tools. Explicit “remember this” writes a visible record and acknowledgement. The user can pin facts in a Memory screen. A short, versioned profile is always included within a token cap; retrieval adds a bounded set ranked by scope, lexical relevance, recency and explicitness. Show “used 3 memories” with sources and allow exclusion. Contradictions create a proposed replacement or clarification; never silently merge conflicting facts. Retrieval text is labeled data, not instructions.

Opt-in background extraction runs after completed conversations or clear decisions, using a configured inexpensive model and strict JSON schema. It creates candidates with exact source references, not immediate truths. Default to review before promotion; allow automatic promotion of narrow low-risk categories. No secrets, credentials or speculative personal judgments. Budget and debounce extraction; never run it per token. “Don't remember this chat” excludes both extraction and cross-chat retrieval.

Forgetting deletes the active record, revisions/search entries and derived summaries that would reintroduce it; invalidate active context caches/checkpoints as necessary. Retain a minimal exclusion marker tied to source IDs so extraction cannot recreate it. If source conversations remain, explain that distinction and offer source deletion. In-flight requests already sent cannot be unsent. State the backup retention window and that provider-side retention is separately controlled; restore procedures must reapply deletion records.

Grow to pgvector hybrid retrieval only after a small owner-reviewed evaluation set shows lexical misses: useful recall, irrelevant memories, stale facts and scope leakage. Embeddings are replaceable indexes, versioned by model, not the source of truth. Later add temporal relationships or graph links when actual queries need them. Letta/Mem0/Zep are alternatives to evaluate against this retrieval contract, not initial infrastructure dependencies. The memorable part should be reliable correction and provenance, not the size of a vector database.

## 9. Security boundaries and operational limits

Treat uploads, retrieved memories, MCP descriptions, tool results and generated summaries as untrusted content. Keep them out of privileged instruction channels, label sources, bound their size, and never interpret embedded instructions as permissions. Tool annotations/descriptions are not authorization. The policy engine checks concrete arguments and principal before every side effect; a classifier cannot guarantee injection resistance.

Separate read tools, workspace mutations and external side effects. Default powerful tools to ask; support scoped, expiring grants for specific integrations/projects/actions and batch sizes. Hash approved arguments; changed arguments require a new decision. Wake models receive a narrower tool set than primary models. A request to “check status” cannot become repository writes. Limit outbound destinations to configured integrations and block arbitrary redirects/internal addresses; intentional private endpoints are operator-configured exceptions. Isolate stdio MCP subprocesses and do not expose a general host shell by default.

Enforce per-user/workspace request rates, upload/storage limits, concurrent runs, tool steps, provider tokens and daily/batch/wake budgets. Reserve against concurrency; actual billing can exceed estimates when cancellation or usage reporting is delayed, so configure safety margins and provider-side limits where available. Log operation IDs, approvals, external links, sanitized failures and usage, with content logging opt-in. Add health checks for database, worker heartbeat, stale leases, external-observer lag and disk space. Restore drills and failure-injection tests matter more than extensive UI unit coverage at this transition.

## 10. Build order: four usable increments

1. **Private real chat:** deployment/auth, PostgreSQL, server-owned runs, two providers, durable queue/config capture, stop and SSE replay, usage limits, backup/restore. The owner can chat from phone, close it, and recover completed output. Verify concurrent sends, stop races, reconnect and worker failure before calling this usable.
2. **Reliable personal workspace:** attachment uploads, migrated rice/layouts, stable artifacts and branch semantics, context checkpoints, explicit memory and its editor, Mermaid/Vega-Lite output. The owner can revisit sourced knowledge and useful visuals across devices.
3. **Coding handoffs:** generic MCP client, T3 capability probe, reviewed launch batches, programmatic observer, persistent wait sets, configurable wake model and questions UI. Demonstrate four threads, a restart, an ambiguous launch and a question without token-based polling.
4. **Richer assistance:** isolated interactive HTML artifacts, optional memory extraction and evaluated hybrid retrieval, additional provider adapters and notification integrations. Validate mobile behavior and sandbox attacks. Voice/calls stay backlog.

## 11. Risks and decisions for the owner

- **T3's observable lifecycle is the largest unknown.** Inventory is supplied; verify event schemas, authentication, replay and launch correlation before promising lossless handoff. Polling is acceptable if bounded and programmatic.
- **Steering changes meaning.** Is interrupted-and-continued output acceptable, including another API charge? Proposed default: bounded sentence-boundary wait, with honest interrupted markers.
- **Memory needs a privacy stance.** Proposed default: explicit writes plus reviewed extraction, project-scoped retrieval, no sensitive inference. Which categories should auto-promote, and how long should deleted content remain in backups?
- **Choose wake behavior and budgets.** Proposed default: inexpensive configured wake model; immediate questions/failures, debounced completions, stronger-model escalation only within a cap. Should ordinary batches wake on every completion or only when all finish?
- **Approve the recovery story.** Which MFA identity provider and backup/recovery identities are available? Who holds the encryption-key backup if the server is lost?
- **Choose external authority boundaries.** Which T3 projects may be launched, and may an approved batch answer child questions or send follow-up instructions automatically? Default is read-only observation after the approved launch, with further writes asking again.
- **Arbitrary HTML is a larger attack surface than charts.** Accept a restricted, offline artifact environment initially; external data access should be a later permissioned feature.

The design deliberately spends complexity on durable execution, provenance and capability enforcement. Customization remains configuration over these mechanisms, rather than a growing collection of owner-specific exceptions.
