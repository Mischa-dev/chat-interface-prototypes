# External T3 connector spike

Read [FINDINGS.md](FINDINGS.md) for the demonstrated contract and its limits. [connector.ts](connector.ts) is the proposed nook interface. The scripts use the official MCP TypeScript SDK and Node websocket client; no browser or T3-parent tool proxy is involved.

## Inspect the retained result (no credentials/server needed)

```sh
cd /home/mischa/Projects/chat-interface-prototypes/spikes/t3
export PATH=/nix/store/frlyjd2wya3rk8xmdc98yq3x0rhpkh9n-nodejs-24.21.0/bin:$PATH
npm ci --ignore-scripts
npm run verify
```

`evidence/trace.jsonl` contains timestamped real MCP calls, REST results, and websocket frames. Ticket values were redacted. `tools.json` contains the full observed 66-tool catalog and schemas. Snapshots contain only the throwaway threads. `source-excerpts.md` labels source-only conclusions; `cleanup.json` records completed cleanup. The repository contains no bearer tokens.

## Run a new live experiment

This **creates provider turns and may incur provider cost**. The completed run used three test threads. Do not restart T3: these scripts talk to the existing service. Run only in a throwaway project. The scripts are a small experiment harness, not a production reconnect/reducer implementation.

Run from this directory. Keep the captured evidence if desired before repeating; scripts append to the trace and replace named snapshots. The evidence verifier checks the original experiment's three-thread shape, not arbitrary partial reruns.

1. Create a throwaway workspace, then register it through the local CLI:

```sh
mkdir /tmp/nook-t3-spike-target
git init -q /tmp/nook-t3-spike-target
t3 project add /tmp/nook-t3-spike-target --title nook-t3-spike-target
export T3_PROJECT_ID='<project id printed by that command>'
```

Do not reuse an existing directory/project containing other work. There is no need to commit anything.

2. Create private credentials outside the repo. These are two **audiences**, with the same two scopes. The MCP subject cannot access REST/websocket; the ordinary subject cannot access MCP.

```sh
umask 077
mkdir -p /tmp/nook-t3-spike
chmod 700 /tmp/nook-t3-spike

t3 auth session issue --scope orchestration:read --scope orchestration:operate \
  --subject mcp-client --ttl 2h --label nook-spike-mcp --json \
  > /tmp/nook-t3-spike/issued-mcp.json

t3 auth session issue --scope orchestration:read --scope orchestration:operate \
  --ttl 2h --label nook-spike-observe --json \
  > /tmp/nook-t3-spike/issued-observe.json

node --input-type=module <<'JS'
import fs from 'node:fs';
for (const [name, output] of [['mcp','token'], ['observe','observe-token']]) {
  const issued = JSON.parse(fs.readFileSync(`/tmp/nook-t3-spike/issued-${name}.json`, 'utf8'));
  fs.writeFileSync(`/tmp/nook-t3-spike/${output}`, issued.token, {mode: 0o600});
  fs.writeFileSync(`/tmp/nook-t3-spike/${name}-session-id`, issued.sessionId, {mode: 0o600});
  fs.unlinkSync(`/tmp/nook-t3-spike/issued-${name}.json`);
}
JS
```

Never print/copy the token values into repo files. `T3_URL` defaults to `http://127.0.0.1:3773`. Token file overrides: `T3_TOKEN_FILE`, `T3_OBSERVE_TOKEN_FILE`. The lifecycle helpers also keep nonsecret experiment IDs/cursors under `/tmp/nook-t3-spike/`.

3. Start with the tiny standalone SDK script:

```sh
npm run probe
npm run probe -- orchestrator_capabilities
```

A generic call is `npm run probe -- TOOL_NAME '{"argument":"value"}'`. The script can invoke any listed tool, so restrict calls to the throwaway target. It writes the latest catalog/server metadata and a named request/response fixture. Tool `isError:true` is captured as data; inspect the result rather than treating process exit alone as success.

4. Optional lifecycle reproduction, using the advertised small Haiku model at low effort (exact price ranking was not exposed):

```sh
npx tsx lifecycle.ts launch
npx tsx lifecycle.ts retry
npx tsx lifecycle.ts read
```

The first launch asks a real question visible in T3. You may answer it there, or after it appears:

```sh
npx tsx lifecycle.ts auto-answer
npx tsx lifecycle.ts wait
```

`auto-answer` is deliberately specific to the initial echo question. Do not use it for unrelated questions.

Then the self-contained second-question/reconnect test and the remaining probes:

```sh
npx tsx question-roundtrip.ts
npx tsx observe.ts "$(cat /tmp/nook-t3-spike/question-cursor)"
npx tsx approval.ts
npx tsx failure.ts
npx tsx cancel.ts
npx tsx protocol-check.ts
npx tsx repeat-read.ts
```

- `question-roundtrip.ts`: sends a new question, subscribes, captures pending state, closes both clients, reconnects, answers BLUE, waits for completion. Run after the first question's turn has completed.
- `observe.ts [afterSequence]`: snapshot/replay/live feed for the first test thread. Default 10-second client lifetime; `OBSERVE_MS` changes it. No provider turn is started.
- `approval.ts`: second thread; intentionally requests `printf spike-approved > approved.txt`, observes a permission approval, accepts that exact request using websocket RPC, and waits. The command writes only in the throwaway repo.
- `failure.ts`: third thread, intentionally nonexistent Claude model, captures failed-run evidence. No fallback provider is selected.
- `cancel.ts`: starts and immediately interrupts a turn in the first thread.
- `protocol-check.ts`: endpoint/auth probes, SDK wire metadata, ping/pong, impossible-cursor snapshot fallback, REST reads.
- `repeat-read.ts`: checks repeated metadata reads and original keyed launch replay; shell evidence excludes unrelated entries.

All lifecycle tools and snapshots are captured with original response shapes. Deadlines in the small event-driven scripts bound the experiment; check the trace for `question-roundtrip-complete` and terminal statuses. Production code needs durable queues, stronger error recovery, and validated projection decoding.

5. Always clean up, including on an interrupted experiment. Once all three thread-ID files exist, `cleanup.ts` archives them and attempts API project deletion. Its mixed-project guard refuses IDs from different projects. With the demonstrated MCP ceiling the deletion is rejected, so use the local CLI:

```sh
npx tsx cleanup.ts
t3 project remove /tmp/nook-t3-spike-target --force

t3 auth session revoke "$(cat /tmp/nook-t3-spike/mcp-session-id)"
t3 auth session revoke "$(cat /tmp/nook-t3-spike/observe-session-id)"
rm -f /tmp/nook-t3-spike/token /tmp/nook-t3-spike/observe-token
rm -rf /tmp/nook-t3-spike-target
```

If only some probes ran, remove the **known throwaway project** directly and revoke both saved session IDs. `t3 auth session list` identifies sessions by label without printing tokens. Never revoke another session. If issuing a token was retried, revoke all sessions created by that experiment. The historical `evidence/cleanup.json` was produced after verifying revocation and deleting that run's token files.

The original run is already fully cleaned up; its thread/project IDs in evidence are historical.
