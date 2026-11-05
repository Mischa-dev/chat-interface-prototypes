# Source evidence (not a live behavior test)

Read-only excerpts from `/home/mischa/.t3/runtime/versions/0.1.6/t3`, the installed running v0.1.6 binary with bundled JS. Character offsets below refer to its UTF-8 decoded text. See FINDINGS for observed vs inferred distinctions.

## MCP audience and default ceiling

Offset 154688622.

```js
const authenticateMcpClient = (request) => {
			const token = parseBearerToken(request);
			if (token === null) return fail$4(new ServerAuthMissingCredentialError({}));
			return sessions.verify(token).pipe(mapSessionVerificationErrors, flatMap$3((session) => session.subject === MCP_CLIENT_SUBJECT && session.method === "bearer-access-token" ? succeed$4({
				sessionId: session.sessionId,
				label: session.client.label ?? "MCP client",
				access: session.scopes.includes("orchestration:operate") ? session.runtimeModeCeiling ?? "approval-required" : "read-only",
				peerLink: session.peerLink === true
			}) : fail$4(new ServerAuthInvalidCredentialError({ diagnostic: "Only MCP client sessions are accepted here." }))), withSpan("EnvironmentAuth.authenticateMcpClient"));
		};
		const issueMcpClientSession = (input) => sessions.issue({
			subject: MCP_CLIENT_SUBJECT,
			method: "bearer-access-token",
			scopes: mcpClientScopes(input.access),
			ttl: MCP_CLIENT_SESSION_TTL,
			...input.access === "read-only" ? {} : { runtimeModeCeiling: input.access },
			peerLink: input.peerLink,
			client: {
				...input.client,
				label: input.label,
				deviceType: "bot"
			}
		}).pipe(map$10((issued) => ({
			sessionId: issued.sessionId,
			token: issued.token,
			expiresAt: issued.expiresAt
		})), mapError$2((cause) => new ServerAuthSessionTokenIssueError({ cause })), withSpan("EnvironmentAuth.issueMcpClientSession"));
		const authenticateBrowserSession = (request) => {
			const credential = resolveRequestCredential(request);
			if (!credential || !isBrowserCookieCredential(credential.sour
```

## Other endpoints reject MCP audience

Offset 154672575.

```js
rejectMcpClientAudience = (session) => session.subject === MCP_CLIENT_SUBJECT ? fail$4(new ServerAuthInvalidCredentialError({ diagnostic: "MCP client sessions are only accepted by the MCP endpoint." })).pipe(tap$2(() => logWarning$1("Rejected an MCP client session outside /mcp."))) : succeed$4(session);
	mapSessionVerificationErrors = (effect) => effect.pipe(mapError$2((cause) => isSessionCredentialInvalidError(cause) ? new ServerAuthInvalidCrede
```

## External request namespace

Offset 166727524.

```js
requestNamespace: `client:${client.sessionId}`,
				thread: void 0,
				client: {
					sessionId: client.sessionId,
					label: client.label,
					access: client.access,
					linked: client.peerLink,
					...client.peerLink ? {} : { webOrigin: requestUrls$1(request).issuer }
				},
				capabilities: /* @__PURE__ */ new Set([
					"orchestration",
					"worktree",
					"pull-requests"
				]),
				issuedAt
			})))), catch_$2((error) => (isServerAuthCredentialError(error) ? void_$2 : logWarning$1("
```

## MCP launch key derivation

Offset 166428527.

```js
launchCommandId = fn$1("mcp.launchCommandId")(function* (namespace, key) {
		const crypto = yield* Crypto;
		const bytes = new TextEncoder().encode(JSON.stringify([namespace, key]));
		const digest = yield* crypto.digest("SHA-256", bytes).pipe(mapError$2(unavailable));
		return CommandId.make(`mcp:launch:${encode$6(digest)}`);
	});
	access$1 = gen$1(function* () {
		yield* readCaller();
		return yield* ProjectService;
	});
	layer$28 = toLayer(ProjectToolkit, {
		t3_thread_launch: startsThreads((input) => input, (input, { runtimeMode, interactio
```

## External read has no parent delivery acknowledgement

Offset 166411182.

```js
const tasks = parent === void 0 ? [] : directAppOwnedChildTasks({
					thread: parent.thread,
					subagents: yield* loadTasks(parent.thread.id, directChildTaskIds(target, returnedRunIds))
				}, target, returnedRunIds);
				if (parent !== void 0 && scope.thread !== void 0 && tasks.length > 0 && (input.textOffset ?? 0) === 0) for (const task of tasks) {
					const resultRunId = taskResultTransfer(parent, target, task)?.sourcePoint.runId ?? delegatedTaskRun(target, task)?.id;
					const resultRunIds = resultRunId === void 0 ? [] : [resultRunId];
					const resultRecords = yield* threadManagement.getThreadRecords(target.thread.id, ["messages", "turnItems"], {
						messageRoles: ["assistant"],
						messageRunIds: resultRunIds,
						turnItemRunIds: resultRunIds,
						turnItemTypes: ["assistant_message", "error"]
					}).pipe(mapError$2(threadManagementFailure));
					if (pageIncludesTerminalTaskResult({
						parent,
						page,
						task,
						target: {
							...target,
							...resultRecords
						},
						maxChars
					})) yield* readTask(scope, task.id, false, true, "thread-read-acknowledge");
				}
				return {
					thread: threadDetail(scope, target, timeline.totalItems, shell, yield* currentTimeMillis),
					recentRuns: target.runs.toSorted((left, right) => right.ordinal - left.ordinal).slice(0, input.runLimit ?? DEFAULT_THREAD_RUN_LIMIT).map(threadRun),
					items: page.map((row) => timelineItem({
						row,
						
```

## Task progress is different from run status

Offset 156773332.

```js
function delegatedTaskProgress(projection) {
	const terminal = (status) => [
		"completed",
		"failed",
		"cancelled",
		"interrupted",
		"rolled_back"
	].includes(status);
	const monitorRuns = new Set(projection.messages.filter((message) => message.notification?.source.kind === "monitor").map((message) => message.runId));
	const workRuns = projection.runs.filter((run) => !monitorRuns.has(run.id) && run.status !== "rolled_back");
	const active = workRuns.some((run) => !terminal(run.status) && !(run.status === "queued" && run.queueHeld === true));
	const children = projection.subagents.some((task) => isOrchestrationV2WorkActive(task.status) || task.status !== "idle" && (task.completionDelivery?.state === "pending" || task.completionDelivery?.state === "claimed")) || projection.providerThreads.some((thread) => (thread.pendingBackgroundTasks?.length ?? 0) > 0);
	const resultRun = workRuns.filter((run) => terminal(run.status) && (run.startedAt !== null || run.ordinal === 1)).toSorted((a, b) => runRanAfter(a, b) ? -1 : runRanAfter(b, a) ? 1 : 0)[0];
	return {
		state: active || resultRun === void 0 ? "working" : children ? "waiting_for_children" : "result_available",
		resultRun
	};
}
function writtenIds(emitted, type) {
	return new Set(emitted.flatMap((event) => event.type === type ? [event.payload.id] : []));
}
var endOrphanedNativeSubagent, endRunlessRootTurns;
var init_subagentProjection = __esmMin((() => {
	init_orchestrationV2ThreadError();
	init_DateTime();
	init_Effect();
	init_src$2();
	endOrphanedNativeSubagent = fn$1("subagentProjection.endOrphanedNativeSubagent")(function* (input) {
		const { now, status, subagentId, completedAt = now } = input;
		const subagent = input.projection.subagents.find((entry) => entry.id === subagentId);
		if (subagent?.origin !== "pro
```

## Thread resume and fallback

Offset 165932158.

```js
subscribeOrchestrationV2Thread = fn$1("ws.orchestrationV2.subscribeThread")(function* (input) {
		const threadManagement = yield* ThreadManagementService;
		const dedupeBodies = input.acceptDedupedBodies === true;
		const withLiveDedupe = (stream) => dedupeBodies ? suspend(() => map$7(stream, makeLiveBodyDeduper())) : stream;
		const applicationEvents = yield* OrchestrationEventStore;
		yield* annotateCurrentSpan({ "orchestration_v2.thread_id": input.threadId });
		yield* threadManagement.ensureLegacyTranscript(input.threadId).pipe(mapError$2((cause) => new OrchestrationV2GetThreadProjectionError({
			threadId: input.threadId,
			message: `Failed to hydrate migrated thread ${input.threadId}`,
			cause
		})));
		const eventStreamFrom = (afterSequence) => threadManagement.streamStoredEventsFrom({
			threadId: input.threadId,
			afterSequence
		}).pipe(map$7((stored) => ({
			kind: "event",
			sequence: stored.sequence,
			event: projectDomainEventForWire(stored.event)
		})), coalesceThreadLiveStream, mapError((cause) => new OrchestrationV2GetThreadProjectionError({
			threadId: input.threadId,
			message: `Failed while streaming orchestration V2 thread ${input.threadId}`,
			cause
		})));
		const loadReplayThrough = (afterSequence, throughSequence) => applicationEvents.readAgentEvents({
			threadId: input.threadId,
			afterSequence,
			throughSequence,
			limit: 129,
			skipUnknownEventTypes: true
		}).pipe(map$7((stored) => ({
			kind: "event",
			sequence: stored.sequence,
			event: projectDomainEventForWire(stored.event)
		})), runCollect, map$10((items) => Array.from(items)), mapError$2((cause) => new OrchestrationV2GetThreadProjectionError({
			threadId: input.threadId,
			message: `Failed while replaying orchestration V2 thread ${input.threadId}`,
			cause
		})));
		const completionMarker = input.requestCompletionMarker === true ? make$270({ kind: "synchronized" }) : empty$5;
		const snapshotThenLive = fn$1("ws.orchestrationV2.threadSnapshotThenLive")(function* () {
			const useBoundedSnapshot = shouldUseBoundedThreadSnapshot(input);
			const snapshot = yield* (useBoundedSnapshot ? threadManagement.getThreadSnapshotWindow(input.threadId, {
				rowLimit: THREAD_HISTORY_SNAPSHOT_ROW_LIMIT,
				deferWork: input.acceptDeferredWork === true,
				userTurnLimit: THREAD_HISTORY_PAGE_POLICY.maxUserTurns
			}) : threadManagement.getThreadSnapshot(input.threadId)).pipe(mapError$2((cause) => new OrchestrationV2GetThreadProjectionError({
				threadId: input.threadId,
				message: `Failed to load orchestration V2 thread ${input.threadId}`,
				cause
			})));
			const { snapshotSequence } = snapshot;
			return rpcInitialItems([useBoundedSnapshot ? buildBoundedThreadStreamSnapshot({
				...snapshot,
				compactTurnItems: input.acceptCompactTurnItems === true,
				dedupeBodies,
				compactIds: input.acceptCompactIds === true
			}) : (() => {
				const projection = projectThreadProjectionForWire(snapshot.projection);
				return {
					kind: "snapshot",
					snapshotSequence,
					projection: dedupeBodies ? dedupeSnapshotBodies(projection) : projection
				};
			})()]).pipe(concat$3(completionMarker), concat$3(eventStreamFrom(snapshotSequence)), withLiveDedupe);
		});
		if (input.afterSequence !== void 0) {
			const highWater = yield* applicationEvents.latestAgentSequence(input.threadId).pipe(mapError$2((cause) => new OrchestrationV2GetThreadProjectionError({
				threadId: input.threadId,
				message: `Failed to prepare orchestration V2 thread ${input.threadId} replay`,
				cause
			})));
			if (input.afterSequence > highWater) return yield* snapshotThenLive();
			const stats = yield* applicationEvents.getAgentReplayStats({
				threadId: input.threadId,
				afterSequence: input.afterSequence,
				throughSequence: highWater,
				maxEvents: 128
			}).pipe(mapError$2((cause) => new OrchestrationV2GetThreadProjectionError({
				threadId: input.threadId,
				message: `Failed to measure orchestration V2 thread ${input.threadId} replay`,
				cause
			})));
			if (stats.eventCount > 128 || !isThreadReplayRawPayloadSafe(stats.rawPayloadBytes)) return yield* snapshotThenLive();
			if (stats.hasCreateEvent) {
				if ((yield* threadManagement.getThreadShell(input.threadId).pipe(mapError$2((cause) => new OrchestrationV2GetThreadProjectionError({
					threadId: input.threadId,
					message: `Failed to locate recreated orchestration V2 thread ${input.threadId}`,
					cause
				})))) !== null) return yield* snapshotThenLive();
			}
			const replay = coalesceLiveUpdatedEvents(yield* loadReplayThrough(input.afterSequence, highWater));
			if (decideThreadResume({
				afterSequence: input.afterSequence,
				highWater,
				replayEventCount: replay.length,
				replayEncodedBytes: threadReplayEncodedBytes(replay)
			}).mode === "snapshot") return yield* snapshotThenLive();
			return rpcInitialItems(replay).pipe(concat$3(completionMarker), concat$3(eventStreamFrom(highWater)), withLiveDedupe);
		}
		return yield* snapshotThenLive();
	});
	subscribeOrchestrationV2Shell = fn$1("ws.orchestrationV2.subscribeShell")(function* (input) {
		const sql = yield* SqlClient;
		const threadManagement = yield* ThreadManagementService;
		const applicationEvents = yield* OrchestrationEventStore;
		const projects = yield* ProjectStoreV2;
		const projectService = yield* ProjectService;
		const projectEnrichment = yield* ProjectEnrichmentService;
		let subagentThreadIds = /* @__PURE__ */ new Set();
		const filterSubagentTranscript = (stored) => shouldPublishShellApplicationEvent(stored, subagentThreadIds);
		const enrichmentChanges = yield* projectEnrichment.subscribeChanges;
		const loadProjectMetadataSnapshot = fn$1("ws.orchestrationV2.loadProjectMetadataSnapshot")(function* (snapshotSequence) {
			const enriched = yield* enrichProjectShells(yield* projects.listShells());
			return {
				snapshot: {
					schemaVersion: 2,
					snapshotSequence,
					projects: enriched.projects,
					threads: [],
					archivedThreads: []
				},
				resolvedRepositoryIdentityRoots: enriched.resolvedRepositoryIdentityRoots
			};
		});
		const loadSnapshot = fn$1("ws.orchestrationV2.loadShellSnapshot")(function* () {
			const forSubscriber = yield* loadSubscriberShellSnapshot({
				sql,
				listShellIndex: threadManagement.listActiveShellIndex(),
				readThreads: (threadIds) => threadManagement.readShellSnapshot({
					location: "active",
					...threadIds === void 0 ? {} : { threadIds }
				}),
				listProjects: projects.listShells(),
				latestSequence: applicationEvents.latestApplicationSequence,
				options: {
					omitIdleSubagents: input.omitIdleSubagents === true,
					omitOlderSettled: input.omitOlderSettled === true
				}
			});
			subagentThreadIds = forSubscriber.subagentThreadIds;
			const enriched = yield* enrichProjectShells(forSubscriber.snapshot.projects);
			return {
				snapshot: {
					...forSubscriber.snapshot,
					projects: enriched.projects
				},
				resolvedRepositoryIdentityRoots: enriched.resolvedRepositoryIdentityRoots
			};
		});
		const projectItem = fn$1("ws.orchestrationV2.projectShellItem")(function* (stored) {
			if (stored.type === "project.deleted") return {
				kind: "project.removed",
				sequence: stored.sequence,
				projectId: stored.aggregateId
			};
			const project = yield* projectService.getShell(stored.aggregateId);
			return match$7(project, {
				onNone: () => ({
					kind: "project.removed",
					sequence: stored.sequence,
					projectId: stored.aggregateId
				}),
				onSome: (value) => ({
					kind: "project.updated",
					sequence: stored.sequence,
					project: value
				})
			});
		});
		const projectShellItems = fn$1("ws.orchestrationV2.projectShellItems")(function* (events) {
			return yield* forEach$1(coalesceShellApplicationEvents(events), (stored) => gen$1(function* () {
				if ("aggregateKind" in stored) return yield* projectItem(stored);
				return shellStreamItemFromThreadShell({
					stored,
					shell: yield* threadManagement.getThreadShell(stored.event.threadId)
				});
			}), { concurrency: 8 });
		});
		const toShellStream = (stream) => stream.pipe(groupedW
```

## Replay budgets

Offset 164148411.

```js
function isThreadReplayRawPayloadSafe(rawPayloadBytes) {
	return rawPayloadBytes <= THREAD_RESUME_MAX_RAW_PAYLOAD_BYTES;
}
function threadReplayEncodedBytes(items) {
	let total = 0;
	for (const item of items) {
		const encoded = JSON.stringify(item);
		total += Buffer.byteLength(encoded ?? "", "utf8");
	}
	return total;
}
function boundedSnapshotResponseFields(input) {
	const { bounded } = input;
	const capped = capProjectionCheckpointFilesForWire(bounded.projection);
	const projection = input.dedupeBodies ? dedupeSnapshotBodies(capped) : capped;
	const compactProjection = input.compactTurnItems ? omitLocalVisibleTurnItems(projection) : null;
	return {
		projection: compactProjection ?? projection,
		historyCursor: bounded.historyCursor,
		hasMoreHistory: bounded.hasMoreHistory,
		latestLocalTurnOrdinal: bounded.latestLocalTurnOrdinal,
		...compactProjection === null ? {} : { turnItemsOmitLocalVisible: true },
		...input.compactIds ? { idTable: true } : {}
	};
}
function buildBoundedThreadStreamSnapshot(input) {
	const bounded = buildBoundedThreadProjection({
		snapshotSequence: input.snapshotSequence,
		projection: projectThreadProjectionForWire(input.projection)
	});
	return {
		kind: "snapshot",
		snapshotSequence: input.snapshotSequence,
		...boundedSnapshotResponseFields({
			bounded,
			compactTurnItems: input.compactTurnItems === true,
			dedupeBodies: input.dedupeBodies === true,
			compactIds: input.compactIds === true
		})
	};
}
/** Bound event count and encoded bytes; replace excessive replay with one current snapshot. */
function decideThreadResume(input) {
	if (input.afterSequence > input.highWater || input.replayEventCount > 128 || input.replayEncodedBytes > 1048576) return { mode: "snapshot" };
	return {
		mode: "replay",
		afterSequence: input.afterSequence,
		throughSequence: input.highWater
	};
}
var THREAD_RESUME_MAX_RAW_PAYLOAD_BYTES;
var init_ThreadStream = __esmMin((() => {
	init_orchestrationV2BoundedSnapshot();
	init_orchestrationV2DedupedBodies();
	init_threadHistoryPaging();
	init_WireProjection();
	THREAD_RESUME_MAX_RAW_PAYLOAD_BYTES = 1048576;
}));
// src/guest/guestView.ts
/** The thread's model as the owner's composer labels it, from the configured providers. */
function guestThreadModel(selection, providers) {
	const provider = providers.find((candidate) => candidate.instanceId === selection.instanceId);
	const model = provider?.models.find((candidate) => candidate.slug === selection.model);
	return {
		driver: provider?.driver ?? null,
		name: model?.name ?? selection.model,
		...model?.shortName === void 0 ? {} : { shortName: model.shortName },
		...model?.subProvider === void 0 ? {} : { subProvider: model.subProvider }
	};
}
/** The share as its guest sees it, or null before the guest has joined. */
function guestShareView(thread, model) {
	const share = thread.guestShare;
	if (!share || share.guestName === null) return null;
	return {
		shareId: share.id,
		title: thread.title,
		guestName: share.guestName,
		expiresAt: share.expiresAt,
		messages: share.messages,
		model
	};
}
var init_guestView = __esmMin((() => {}));
// src/guest/guestAttachments.ts
/**
* The type of a host image a guest may ask for by path, or null. A network path never qualifies:
* it would make the host reach out to another machine.

```

## Protocol 2 endpoints

Offset 150868192.

```js
EnvironmentOrchestrationHttpApi = class extends make$249("orchestration").add(get$6("shellSnapshot", "/api/orchestration/shell", {
		headers: OrchestrationProtocolHeaders,
		query: EnvironmentOrchestrationShellSnapshotQuery,
		success: OrchestrationV2ShellSnapshot,
		error: EnvironmentOrchestrationSnapshotErrors
	}).middleware(EnvironmentAuthenticatedAuth)).add(get$6("threadSnapshot", "/api/orchestration/threads/:threadId", {
		headers: OrchestrationProtocolHeaders,
		params: EnvironmentOrchestrationThreadSnapshotParams,
		success: OrchestrationV2ThreadDetailSnapshot,
		error: EnvironmentOrchestrationThreadSnapshotErrors
	}).middleware(EnvironmentAuthenticatedAuth)).add(get$6("threadTranscript", "/api/orchestration/threads/:threadId/transcript", {
		headers: OrchestrationProtocolHeaders,
		params: EnvironmentOrchestrationThreadSnapshotParams,
		success: OrchestrationV2ThreadTranscript,
		error: [EnvironmentRequestInvalidError, ...EnvironmentOrchestrationThreadSnapshotErrors]
	}).middleware(EnvironmentAuthenticatedAuth)).add(get$6("threadBoundedSnapshot", "/api/orchestration/threads/:threadId/bounded", {
		headers: OrchestrationProtocolHeaders,
		params: EnvironmentOrchestrationThreadSnapshotParams,
		query: EnvironmentOrchestrationThreadBoundedSnapshotQuery,
		success: OrchestrationV2ThreadBoundedSnapshot,
		error: EnvironmentOrchestrationThreadSnapshotErrors
	}).middleware(EnvironmentAuthenticatedAuth)).add(get$6("threadHistoryPage", "/api/orchestration/threads/:threadId/history", {
		headers: OrchestrationProtocolHeaders,
		params: EnvironmentOrchestrationThreadSnapshotParams,
		query: EnvironmentOrchestrationThreadHistoryQuery,
		success: OrchestrationV2ThreadHistoryPage,
		error: EnvironmentOrchestrationThreadHistoryErrors
	}).middleware(EnvironmentAuthenticatedAuth)) {};
	EnvironmentProjectsHttpApi = class extends make$249("projects").add(get$6("snapshot", "/api/projects", {
		headers: OptionalBearerHeaders,
		success: ProjectSnapshot,
		error: EnvironmentProjectSnapshotErrors
	}).middleware(EnvironmentAuthenticatedAuth)).add(post("mutate", "/api/projects/mutate", {
		headers: OptionalBearerHeaders,
		payload: ProjectMutation,
		success: Project$1,
		error: EnvironmentProjectMutationErrors
	}).middleware(EnvironmentAuthenticatedAuth)) {};
	EnvironmentPull
```

## Question tool excludes approvals

Offset 166456973.

```js
t3_pending_request: either((input) => input.action !== "respond", reads((input) => gen$1(function* () {
			if (input.action === "list") {
				const { projection } = yield* readThread(input.threadId, ["runtimeRequests"]);
				return { requestIds: projection.runtimeRequests.filter((request) => request.kind === "user_input" && request.status === "pending").map((request) => request.id) };
			}
			const requestId = yield* required(input.requestId, "requestId");
			const { item } = yield* readQuestion({
				threadId: input.threadId,
				requestId
			});
			return {
				requestId,
				questions: item.questions
			};
		})), writesThread((input) => gen$1(function* () {
			const requestId = yield* required(input.requestId, "requestId");
			const answers = yield* required(input.answers, "answers");
			const { threads, projection } = yield* readQuestion({
				threadId: input.threadId,
				requestId
			});
			return { sequence: (yield* threads.dispatch({
				type: "runtime-request.respond",
				threadId: projection.thread.id,
				commandId: yield* newCommandId(),
				requestId,
				answers
			}).pipe(mapError$2(dispatchFailure))).sequence };
		}))),
		t3_queue: either((input) => input.action === "list" || input.action === "read", reads((input) => gen$1(function* () {
			const { projection } = yield* readThread(input.threadId, ["runs", "messages"]);
			if (input.action === "list") {
				const runs = queuedRunsInDeliveryOrder(projection);
				const cursor = input.cursor ?? 0;
				const end = cursor + (input.limit ?? 20);
				return {
					items: runs.slice(cursor, end).flatMap((run) => {
						const entry = queueEntry(projection, run.id,
```
