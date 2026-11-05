# Memory engine bake-off (2026-11-05)

Decision: ship the native Postgres store behind `MemoryStore` (`src/lib/server/memory/types.ts`). Mem0 is technically compatible with a Node/SvelteKit server, but its runtime prerequisites were unavailable in this checkout. This is a feasibility/cost decision, **not a measured claim that our extraction is more accurate**. No packages were installed and no API credentials were used.

## Time-boxed Mem0 probe

The probe took approximately three minutes, using registry metadata and the published tarball in `/tmp/nook-mem0-probe`, outside the checkout:

```sh
curl -fsSL https://registry.npmjs.org/mem0ai/latest -o /tmp/mem0-package.json
# Download dist.tarball from that JSON; unpack to /tmp/nook-mem0-probe.
node --input-type=module -e "await import('/tmp/nook-mem0-probe/package/dist/oss/index.mjs')"
psql -h 127.0.0.1 -p 5433 -U nook -d nook_mem \
  -c "select name,default_version from pg_available_extensions where name='vector'"
curl --max-time 3 http://127.0.0.1:11434/api/tags
```

Observed published version: **mem0ai 3.3.1**, Node >=18. Its `dist/oss/index.mjs` eagerly imports `better-sqlite3` (line 783); the actual import failed with `ERR_MODULE_NOT_FOUND: Cannot find package 'better-sqlite3'`. Registry dependencies were axios, openai, uuid and zod; the package also needs the selected runtime providers. Postgres reported **zero available vector extensions**. The local Ollama probe returned connection refused. Therefore a real Mem0 add/search evaluation could not run without package installation, cluster extension changes and either an embedding service or an additional provider credential. Those changes were outside the shared-checkout authorization (package installs belong to the visuals agent).

The upstream [TypeScript quickstart](https://github.com/mem0ai/mem0/blob/main/docs/open-source/node-quickstart.mdx) describes a Node OSS library with an LLM, embedder, vector store and SQLite history. [PGVector configuration](https://github.com/mem0ai/mem0/blob/main/docs/components/vectordbs/dbs/pgvector.mdx) supports Postgres connection strings. [Provider configuration](https://github.com/mem0ai/mem0/blob/main/docs/open-source/configuration.mdx) allows Ollama, so a fully local deployment can avoid cloud keys if the models and runtime are provisioned. The published package, rather than upstream main alone, determined the feasibility result above.

## Contract and operational comparison

| Concern | Native store shipped here | Mem0 OSS candidate |
|---|---|---|
| Dependencies | Existing postgres, zod and provider adapters | Mem0 plus selected provider/vector/history runtime packages |
| Storage | Existing Postgres, FTS; no extensions | pgvector plus embeddings; optional local model service |
| Extraction cost | One small-model call per eligible batch, no embeddings or tool loop | LLM extraction/comparison plus embedding generation/search; exact usage unmeasured |
| Hard call bounds | <=6 attempts/chat/24h and <=24 attempts/workspace/24h; 30s timeout; 1800 output tokens | Would need nook-owned caps and instrumentation |
| Provenance | Exact current user-message IDs validated in the workspace | Requires nook-owned exact-source validation around engine output |
| Privacy | Source exclusion, deletion, revision-family purge, suppression markers, checkpoint revision, log/undo | Same nook-owned wrapper still required; vector/history deletion also required |
| Retrieval | Scope → explicit → lexical → pin tie-break → recency; fixed byte/token envelope | Semantic recall potentially stronger, but our precedence/provenance rules still need enforcement |
| Evaluation | 22 deterministic retrieval fixtures + injected extraction and real mock-run integration | Same fixtures intended; engine run **blocked**, no precision/recall reported |

The native extractor uses `settings.smallModel`, falling back through the workspace default and first available model. Its input has a hard 24KB serialized cap plus the extraction system prompt, and output is capped at 1800 tokens. Cloud cost is therefore bounded by the configured model's pricing; there is no claim of a fixed dollar cost. No separate embedder key or embedding calls are needed. Mock mode emits an empty extraction proposal; tests inject a deterministic strict-JSON generator through the same pipeline.

## Validation and limits

See `evals/memory/README.md` for reproducible commands, fixture coverage, metrics definitions, and optional real-small-model evaluation. Offline retrieval: **22/22 exact; top-1 precision 1.000, recall 1.000 (15 TP, 0 FP, 0 FN)**. These fixtures are small policy/ranking checks, not a semantic benchmark or evidence of LLM factual accuracy.

Current tradeoffs: English FTS and lexical deduplication/suppression, a maximum 2000-row retrieval candidate window, 200 management results and 100 log entries per request, bounded extraction batches (40 source messages; ~16KB of source text). Semantic paraphrases can evade lexical forgetting suppression. Source IDs are always suppressed, but identical facts restated in a different language need semantic policy work. Secret/sensitive detection is conservative regex plus extractor instructions/evidence checks, not an infallible classifier. Short or private messages are skipped; extraction does not summarize assistant claims into user facts. False-positive suppression is possible.

Removal deletes saved-memory revisions and their log payloads, and leaves token digests/source IDs rather than forgotten plaintext. Digests are not anonymization against dictionary attacks. Automatic additions, updates and retirements have undo; explicit permanent forgetting does not retain recoverable content. Excluding a chat is reversible as a toggle, but its old derived memories are purged and old source IDs remain suppressed. Context invalidation clears saved context/native replay content workspace-wide and advances the revision; a guard rejects stale checkpoints and forgotten memory parts flushed by an in-flight run. It cannot retract text already sent to an external provider or displayed by a client, remove ordinary source-chat text when only a saved fact is forgotten, or erase independent backups. Deleting the source chat physically deletes its messages through the API. The existing ordinary chat DELETE remains soft-delete, with memory cleanup enforced by the database trigger.

The next Mem0 trial should provision pgvector and an embedder in an isolated environment, implement the same `MemoryStore` interface and deletion wrapper, and run these fixtures plus owner-authored paraphrase tests against both engines with measured token/embedding usage. Until then the native implementation has fewer services and meets more of the local contract with testable behavior.
