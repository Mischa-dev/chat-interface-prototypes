# nook v3: from mock UI to a real, self-hosted assistant

Architecture plan, 5 Nov 2026. Two independent proposals (Claude + GPT-6.1 Sol) merged, then
attacked by a second Sol reviewer and cut down. Sol's long-form proposal, with deeper reasoning
on durability and security: `/tmp/sol-arch/proposal.md`. This plan is about *shape and order*:
no dates, on purpose.

## 0. The idea

The browser stops running the AI. One small server owns what matters: chats, runs, keys,
memory, connections. The UI you already have becomes a client: it sends commands and renders
what the server says happened. Replies and coding work continue while your phone is locked.

**How you think about it** (the owner's mental model):
> **Pick an assistant · choose what it can access · choose when it should notify me.**

Everything customizable falls under one of those three, on top of the existing look/layout
customization. Nothing in core code mentions T3, Opus or your hostname: your setup is a set of
assistants, connections and notification rules, exportable like the rice bundle.

## 0.5 What we reuse vs. what we actually write

Most of the hard plumbing already exists; nook glues proven pieces together and writes only
what makes it *nook*.

| Reused (not written by us) | For |
|---|---|
| Cloudflare Access + cloudflared | login, MFA, the public tunnel |
| Official Anthropic / OpenAI SDKs | talking to models, streaming, tool calls |
| MCP TypeScript SDK | connecting to T3 Code and any other MCP server |
| Postgres (+ full-text search, pgvector) and a Postgres job library (pg-boss or graphile-worker) | storage, background jobs, search |
| Mem0 open-source (candidate, see §6) | memory extraction / dedupe / search |
| Mermaid, Vega-Lite | diagrams and charts |
| ntfy | phone notifications |
| SvelteKit + the existing nook UI | everything you see |

**What we write:** the run loop (stream / stop / queue / steer), the provider adapters' thin
glue, the T3 connector + wait/wake logic, launch cards and approvals, the memory contract
around whatever engine does extraction, and the UI wiring.

Why not fork an existing chat app (Open WebUI, LibreChat, LobeChat)? They're good, but you'd
inherit their UI and data model and fight them for the parts that make this yours: the riced
UI, steer/queue, and supervising T3 threads. Taking proven *parts* gets most of the benefit
without that fight.

## 1. Rules that keep "customizable" from becoming a config swamp

- **Two model roles in settings: a default model and a default small model.** The small model
  does every behind-the-scenes job that doesn't need a big model: chat titles, triaging partial
  T3 updates, summarizing long tool output, memory suggestions, compaction drafts. Each
  assistant can override either one. No other model plumbing is needed for now.
- **Assistants** (today's personas) are the main unit: instructions, avatar, model + options
  (or "use default"), small model (or "use default"), tools/connections they may use, memory
  scope.
- Settings resolve **default → assistant → conversation**. Settings screens show the *effective*
  value and where it came from, and distinguish "follow defaults" from "pinned here".
- **Overrides can change style, model and timing, but never widen permissions.** Access is
  granted by you, per assistant and connection; a message or conversation can only narrow it.
- What ran is recorded: the model/options/assistant version are **captured when your message is
  accepted** (fixes the mock's "queued message uses whatever model is selected later").
- Typed settings with explicit authorization checks, **not** a general rule engine. Add one only
  if real use asks for it.

## 2. Shape (deliberately one service)

```
phone / desktop ─► Cloudflare Access (MFA) ─► cloudflared ─► nook (SvelteKit, adapter-node)
                                                              │  UI + API + in-process executor
                                     RHEL box, rootless Podman ├─ Postgres (data, jobs, search)
                                                              ├─ blob volume
                                                              ├─► providers: Anthropic, OpenAI, …
                                                              └─► MCP: T3 Code over Tailscale, …
```

- **TypeScript end to end.** SvelteKit with adapter-node serves the UI and API. Runs execute in
  a **server-owned executor** in the same process, independent of any request or SSE stream, so
  closing the phone never stops a reply. Its entry point is kept separable so it can become its
  own worker later (SaaS or scale). Not needed now.
- **Postgres** for data, a small jobs table (short claim transactions with `SKIP LOCKED`, no row
  lock held across a provider call), and full-text search. No Redis or workflow platform.
- **One run at a time per conversation**, enforced by conditional writes against the active run
  id/status (a stopped run's late chunks can't land). Leases/fencing only if multiple executors
  ever exist.
- **Cheap now, expensive later, so kept from day one:** `workspace_id` on owned rows plus
  repositories that require a workspace context from the authenticated user (never from model
  output); stable ids; SQL migrations; client request ids so retries never double-send;
  provider-native responses preserved; secrets server-only; approvals bound to exact arguments;
  memory provenance.

## 3. Auth and secrets

- **Cloudflare Access** in front of `chat.mischanelson.dev`, backed by an MFA identity
  provider. The app **validates the Access JWT** on requests (signature, issuer, audience,
  expiry), maps it to a nook user, and protects mutations with Origin/CSRF checks. No public
  signup. Origin port bound privately so Access can't be bypassed.
- **Owner account: `mischa.nelson07@gmail.com`** (in deployment config, not code).
- **Multi-user ready from day one**: `users`, `workspaces` and `memberships` tables exist from
  the start, and every owned row belongs to a workspace. Adding a person later = add their
  email to the Access policy + invite them in nook. App-owned sessions/passkeys arrive only
  when needed (SaaS = swap the identity adapter).
- **Provider keys** encrypted at rest (AES-GCM, key-versioned, master key from a systemd
  credential outside the DB/backups), decrypted only for calls, shown in the UI redacted with
  replace / revoke.
- Basic scheduled Postgres backups plus separately stored key recovery from the start;
  coordinated blob backups when uploads arrive.

## 4. Providers and run semantics

- **Thin adapters on official SDKs**: Anthropic Messages and OpenAI Responses first. An
  OpenAI-compatible adapter (OpenRouter, Ollama, LM Studio, vLLM…) is the next one: small,
  because the interface is shared.
- **Storage keeps the provider's real output** (ordered native content: thinking signatures,
  tool-call ids/results, stop reasons, opaque continuation data). The normalized stream
  (`textDelta · reasoningSummary · toolCallDelta · usage · completed · failed`) is a **UI
  projection**, not the source of truth.
- **Context revisions.** Newer Anthropic models bind thinking to the exact history, so
  history is append-only, and anything that would rewrite an earlier prefix (profile edits,
  tool changes, memory exclusions, compaction checkpoints) starts a **new context revision**
  by explicit rule. Branches keep the prefix intact or deliberately drop incompatible
  reasoning. Edits/regenerate create revisions, never silent rewrites.
- **Channels by trust:** system/instructions = trusted app text only (incl. app-generated
  status notices). Retrieved memories, tool and MCP output, T3 excerpts, uploads are **data**:
  delivered in clearly labelled data blocks in the user turn/tool results, never as system
  messages, never able to grant permissions. Mid-conversation system messages are
  capability-gated per model.
- **Stop / queue / steer, in order of delivery:**
  1. Stop (abort, keep partial text marked stopped) and a single pending-input queue: step 1.
  2. Stop-and-send ("interrupt"): step 1.
  3. Steer at tool boundaries (your text arrives as a user message after the next tool
     results), then sentence-boundary steering while text streams (short wait → abort →
     continue; costs one extra call, marked in the UI). Partial display text is stored
     separately from provider content that's valid to replay. Later step.
- **Usage**: record what providers report (incl. cache reads/writes), mark unknown usage
  honestly, bound output/tool steps/concurrency, and use provider-side spend limits. Budget
  reservations only if needed.

## 5. Visuals

- The model gets an `artifact.create / update` tool; every artifact has a title, a text
  equivalent and a typed payload; versions are immutable; ids are separate from message and
  widget ids.
- **Renderer registry** (same pattern as widgets), native and themed, external URLs/loaders off:
  `mermaid`, `vega-lite`, sanitized `svg`, `table`, plus **one bounded interaction early**
  (inputs/sliders bound to a chart or formula). That covers most "help me understand X"
  answers without running model code.
- **Arbitrary interactive HTML** comes later and opt-in: iframe on a **separate cookieless
  domain**, `sandbox="allow-scripts"` only, an explicit CSP that's *tested* (no blanket
  "no network" promise), a nonce-bound MessageChannel that can only resize and save bounded
  state, and no automatic injection of private conversation data.
- Phone: readable card, tap to expand to a sheet; only complete, validated versions render.

## 6. Memory: the contract

**What exists**
1. **Profile**: short, pinned, always included, written by you (and proposed edits by the
   assistant). Per-assistant notes.
2. **Saved memories**: fact / preference / decision, with scope, sources (message links),
   explicit vs inferred, valid-from/until, and `superseded_by`. A correction retires the old
   fact; retired facts never outrank current ones.
3. **Past chats**: searchable (Postgres full-text), the single most useful recall feature.

**How it's used**
- Scope is assigned by the conversation's project (set explicitly, or suggested by the
  assistant and confirmed); personal scope otherwise.
- Retrieval gets a **fixed token budget**; ranking = scope match → explicit before inferred →
  lexical relevance → recency. Results arrive as labelled data, and the UI shows "used 3
  memories" (tap to see/exclude).
- Tools: `memory.remember / search / revise / forget` and `search_past_chats`.

**Forgetting, precisely**: three operations, not one:
- *Remove saved memory*: deletes record, revisions, index entries; leaves a marker so
  extraction can't re-learn it.
- *Exclude source*: the source chat stays readable but is skipped by retrieval and past-chat
  search (this is what "don't remember this chat" means).
- *Delete source*: deletes the chat itself.
Context checkpoints built from forgotten content are rebuilt (new context revision).

**It remembers on its own (owner decision).** After a conversation settles, the small model
extracts memories automatically: no inbox to approve. Instead:
- every auto-saved memory appears in a **memory log** ("learned: you moved to Denver · from
  chat X") where one tap undoes it;
- the "used 3 memories" chip shows what was used, so wrong ones get noticed and fixed;
- no secrets, credentials or sensitive guesses are ever saved, and "don't remember this chat"
  turns it off per conversation.

**Engine: reuse before writing.** Step 2 starts with a small bake-off behind our `MemoryStore`
interface: **Mem0 open-source** (self-hosted, Postgres/pgvector, does extract → compare with
similar memories → add/update/delete) vs a small extractor of our own. Both run the same
**recall eval**: your own questions ("what did I decide about X?", "I moved; where do I
live?"). The winner ships. The provenance, forgetting and "used memories" contract above stays
ours either way, so the engine can be swapped later (Zep/Letta remain options).

## 7. T3 Code: a connector with a proven contract

What we know: T3 v0.1.6 serves MCP at `/api/mcp`, has orchestration thread routes, and issues
scoped tokens (`t3 auth session issue --scope orchestration:read --scope orchestration:operate
--ttl …`). It listens on loopback today, so setup includes tailnet access.
What we **don't** know yet: whether nook can observe the states that matter.

**Spike first (before building any of this):** from a tiny script, prove launch → question or
approval → reply → completion, across a T3 restart and a reconnect, and pin down which
machine-readable states exist: *finished turn vs finished task, waiting on children, question,
approval, failure, stale/disconnected*. Note: T3's own delegate tools discourage polling and
deliver completion wakes to a *T3 parent thread*, and results are marked delivered when read.
So the connector must speak T3's semantics, not a generic "MCP + polling" guess. Top-level
threads and delegated tasks are treated differently. Use native idempotency if T3 has it.

**Spike result (done, 5 Nov; see `spikes/t3/FINDINGS.md`):** feasible. Corrections to the above:
- MCP lives at **`/mcp`** (not `/api/mcp`) and needs a token issued with `--subject mcp-client`.
  It covers launch, send, read, wait, interrupt and **answering questions**.
- **Approvals and the replayable status feed need T3's websocket** (`orchestration.subscribeThread`:
  snapshot → `synchronized` → sequenced events; replay from a cursor), with a *second*, ordinary
  token. So the connector is MCP + a small protocol-2 websocket adapter. No fork of T3 needed.
- **Detect questions/approvals from pending runtime requests, not run status** (a run can say
  "running" while blocked on a question). Finished provider turn ≠ finished run ≠ settled work.
- **Launches are natively idempotent** with `clientRequestId`, scoped to the token's session:
  persist the key + session and retry unchanged; a new token = a new namespace.
- The external unit is a **top-level T3 thread** (external `delegate_task` is refused).
- nook must keep its own allowlist of thread/project ids it launched; the token can see more.
- Still unverified: live child-work settlement, T3 service restart, reaching T3 from the RHEL box.

**Then the design** (T3-specific logic lives inside the connector):
1. **Propose → approve.** Launching has an *ask* policy, so the UI shows a **launch card**
   (threads, briefs, target project, max count) with Launch / Edit / Cancel, bound to those
   exact arguments.
2. **Launch → record.** Thread ids/links saved immediately. Ambiguous timeouts are flagged for
   review, never retried blindly.
3. **Observe with code.** Event feed if the spike proves one; otherwise bounded polling of the
   states the spike proved readable. Zero tokens. Progress goes straight to a task widget:
   "3/4 done · waiting on *auth refactor* · synced 20s ago".
4. **Park.** The conversation waits with a durable record: tasks, last-seen states, wake
   condition (questions/failures now; completions debounced or all-done), deadline, wake model.
5. **Wake in layers:** code decides *whether* to wake, and *who*:
   - **All tasks finished → the conversation's own model wakes directly** with the results
     digest. Nothing to triage, so no extra hop.
   - **Partial events** (one finished while others run, a question, a failure) → the **small
     model** reads a compact digest and must answer through `resolve_wait`: `respond`
     (e.g. a short "2 of 4 done" note), `wait {remaining, until}`, or `escalate` to the
     conversation's model with a bounded evidence bundle. "3 of 4 back, keep waiting for the
     4th" is a real, validated decision.
   - Both thresholds are per-assistant settings (e.g. "always wake the main model on questions").
     Wake runs get a narrower tool set and can't invent tasks or widen grants.
6. **Notify you out of the app** through a `Notifier` interface. **ntfy first**: one HTTP
   POST, works on iPhone through the ntfy app, can be self-hosted on the same box later.
   Web Push to the home-screen app can come after. Questions and timeouts notify even when the
   budget skips a model call.
7. **Answering a thread's questions** is a per-assistant setting: *always ask me* /
   *answer when it can, following my instructions* / *always answer*. **Your setting:** the
   middle one. A question wakes the conversation's model with your standing instructions; it
   either answers the thread itself (logged on the task card so you can see what it said) or
   decides it can't or shouldn't, and sends the question to you via ntfy.
8. Other grants: after an approved launch, observing is automatic; cancelling, launching more
   or giving new instructions beyond answering questions still ask (configurable per project).

## 8. UX that must not regress

Reuse the widget registry for task, memory and artifact views. Keep composer drafts, scroll
position and keyboard behaviour across reconnects; show reconnect/re-auth state clearly
("sign in to reconnect"). SSE with heartbeats; on reconnect, resync from a snapshot + cursor.
Output that never got committed before a crash can't be replayed; it shows as interrupted with
a retry button.

## 9. Build order

0. **T3 spike** (small, can run in parallel with step 1): §7.
1. **Private real chat on the phone.** Existing UI behind Access; one service; Postgres;
   server-held OpenAI + Anthropic keys; persistent conversations; streaming; stop;
   stop-and-send; one queued input; model/options captured at send; a restart keeps partial
   output and offers retry. Look/layout prefs stay local for now.
   *Done when:* send from the phone, lock it, reopen and the answer is there; retrying a send
   can't duplicate it; stop can't be overwritten by late chunks.
2. **Personal workspace.** Uploads, stable artifacts and branches, native visuals incl. one
   interactive control, profile + automatic memories (Mem0-vs-own bake-off) + memory log with
   undo + past-chat search + memory editor + the recall eval, context checkpoints,
   OpenAI-compatible adapter, import of old browser chats.
   *Done when:* it remembers what you told it, shows where from, corrects itself when you
   update a fact, and answers with a chart when that's clearer.
3. **Coding handoffs.** The T3 connector built on the spike's contract, launch cards, code-only
   observation, parked waits, small-model triage, question answering per your instructions,
   ntfy notifications, task widget, tool-boundary steering.
   *Done when:* "build me X" → launch card → 4 threads → 3 finish quietly → the 4th asks →
   your phone buzzes once → you answer → done, including a restart midway.
4. **Richer assistance.** Sandboxed interactive HTML, hybrid (vector) memory search if the eval
   wants it, sentence-boundary steering, Web Push, more adapters. Voice/calls stay in the
   backlog.

## 10. Decisions for you (defaults in brackets)

1. ~~Wake policy~~ **Decided:** all done → the conversation's own model; partial events →
   the default small model (settable globally and per assistant).
2. **Decided:** memory saves on its own, with a memory log and one-tap undo; engine via a
   Mem0-vs-own bake-off.
3. **Decided:** Cloudflare Access, owner `mischa.nelson07@gmail.com`, multi-user-ready tables.
   Still open: which login method inside Access (Google fits that address) + a recovery path.
4. **Decided:** configurable; yours = answer when it can following your instructions, else ask
   you.
5. **Decided:** ntfy first, Web Push later.

## 11. Known risks

- **T3's observable states** (the spike decides how good the handoff can be).
- **Access + SSE on a phone**: long streams through the tunnel, background/resume, expiry.
- **Context revisions** with newer Anthropic models: rewriting history costs cache and thinking,
  so rules must be explicit and tested.
- **Sandbox**: needs a separate cookieless domain and real abuse tests before arbitrary HTML ships.
