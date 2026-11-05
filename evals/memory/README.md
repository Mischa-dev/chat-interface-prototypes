# Memory eval and integration tests

No new packages or API keys are needed for deterministic retrieval:

```sh
node evals/memory/recall.mjs
```

This runs 22 owner-style questions against the production ranker, transpiled using the project's existing TypeScript dependency. Gold answers are memory IDs, not LLM answer text. Precision = relevant returned IDs / returned IDs; recall = relevant returned IDs / gold IDs, using top 1. Empty answers count toward exact-case accuracy. Result: **22/22 exact, precision 1.0, recall 1.0; TP 15, FP 0, FN 0**. Additional privacy-policy assertions check credential patterns and explicit sensitive-memory consent. These are deterministic policy fixtures, not a general LLM/semantic recall benchmark. Exclusion/forget fixtures in this set assume storage filtering; the integration suite exercises actual database removal.

Use the assigned isolated database and dev server for real tool-loop, persistence, context, provenance, undo, source deletion and injected extraction tests:

```sh
createdb -h 127.0.0.1 -p 5433 -U nook nook_mem # once, if absent
export DATABASE_URL=postgres://nook@127.0.0.1:5433/nook_mem
export AUTH_MODE=dev NOOK_ALLOW_DEV_AUTH=1 OWNER_EMAIL=owner@example.com NOOK_MOCK_MODELS=1
npx vite dev --host 127.0.0.1 --port 5198 --strictPort
# another shell with the same exports:
node evals/memory/integration.mjs
```

Result in this session: **39 integration assertions passed**. A fresh-schema migration smoke test is also available: `DATABASE_URL=postgres://nook@127.0.0.1:5433/nook_mem node evals/memory/migration.mjs` (transactional schema, rolled back).

The suite refuses any database other than `nook_mem`. It creates its own extraction/foreign workspaces and a temporary owner conversation, temporarily edits the owner profile, then cleans up its source IDs and restores the profile. Do not run it against an interactive user session. It uses the mock model's `[[tool name {json}]]` syntax for all five tools, including actual adapter → run engine → tool registry calls. Assertions inspect saved context, byte-identical regeneration, revisions and log payload purge, user-message provenance, workspace isolation, the used-memory reply part, past-chat search, automatic strict-JSON extraction, deduplication, credentials, explicit sensitive facts, exclusion during provider latency, stale-checkpoint rejection and physical source deletion. Extraction uses an injected generator; there is no test-only HTTP backdoor.

Automatic scheduling stores durable jobs, sets their due time to three minutes after completion and polls due jobs every 30 seconds. The integration test calls the same extractor on demand; it does not wait three minutes. `POST /api/memory` with `{ "action": "extract", "conversationId": "…" }` is the authenticated on-demand path, with the same call/rate/privacy bounds. Mock-mode background extraction deliberately proposes no facts; it cannot simulate extraction quality.

For optional **real** small-model extraction, first configure a connection and `smallModel` in the isolated database using Customize → Chat → Connections. Disable mock connections or explicitly set the small-model role to a real connection. Then:

```sh
# Same DATABASE_URL/AUTH_MODE exports; external model calls are opt-in.
MEMORY_REAL_MODEL_WORKSPACE=ws_your_configured_workspace node evals/memory/real-small.mjs
```

That script uses the configured workspace's model credentials through nook's existing adapters, but stores synthetic source messages and extracted memories in a separate temporary workspace. It checks city recall, a move/correction, credential exclusion and chat exclusion, prints the pass rate, and deletes the temporary workspace. It can spend up to two normal capped extraction calls; the credential message is filtered before the model. No real-model scores were collected in this implementation session.

Screenshots were captured with `/tmp/shots/shot.mjs --until load` at desktop 1440×900 and phone 390×844. Both reported `overflowX:false` and no console warnings/errors. Paths: `/tmp/shots/nook-memory-desktop.png`, `/tmp/shots/nook-memory-phone.png`. This confirms layout/loading, not exhaustive accessibility or browser coverage.

## API surface

All routes inherit the app's authenticated workspace and same-origin mutation guard. `GET /api/memory` lists/searches current memories (`q`); `view=profile|log|chats|conversation|sources` reads the corresponding data. `chats` accepts `q`; `conversation` requires `conversationId`; `sources` requires memory `id`. `POST /api/memory` accepts `action=remember|edit|pin|forget|undo|profile|exclude|exclude-memory|delete-chat|project|extract`, validated by a discriminated Zod schema. `PATCH /api/conversations/:id` additionally accepts `memoryExcluded`. The per-chat control lives in Customize → Chat → Memory; the used-memory part offers per-memory exclusion from future replies. Profile `assistantKey` is blank for workspace notes, or the existing assistant/member key for per-assistant notes. Project keys are explicitly assigned through this panel; default memory scope is personal when no project is assigned.
