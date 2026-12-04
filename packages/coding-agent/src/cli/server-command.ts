import type { ChildProcess } from "node:child_process";
import { statSync } from "node:fs";
import { homedir } from "node:os";
import type { ExtensionUIQuestion } from "../core/extensions/types.ts";
import { getControlDbPath } from "../core/session-control-db.ts";
import { deleteSessionTree } from "../core/session-delete.ts";
import type {
	RpcCommand,
	RpcEvent,
	RpcExtensionUIDismiss,
	RpcExtensionUIRequest,
	RpcExtensionUIUpdate,
	RpcResponse,
} from "../modes/rpc/rpc-types.ts";
import type { HubClient, ServerHub } from "./server-hub.ts";
import type { HubRequest } from "./server-hub-requests.ts";
import { handleListDirectory } from "./server-list-directory.ts";
import { handleMoveSession } from "./server-move-source.ts";
import { handleMoveSessionReceive } from "./server-move-target.ts";
import { handleAnswerQuestion } from "./server-question-handlers.ts";
import { questionStoreHost, questionSummaries } from "./server-question-utils.ts";
import { handleStoreRemoteGrant, localRemoteGrantCommands } from "./server-remote-grant-commands.ts";
import { findIssuedRemoteGrantHash, isIssuedRemoteGrantHash } from "./server-remote-grants.ts";
import { forgetOwnedSession, readOwnedSessions, rememberOwnedSession } from "./server-restore.ts";
import {
	handleArchiveSession,
	handleListArchivedSessions,
	handleRenameSession,
	handleUnarchiveSession,
} from "./server-session-admin.ts";
import type { ServerSessionAgent } from "./server-session-agents.ts";
import { errorMessage, serverHostId } from "./server-wire.ts";
import {
	endWorker,
	forwardDialogResponse,
	rpcCommand,
	sessionSummaries,
	sessionSummaryForId,
	startWorker,
} from "./server-worker.ts";

type RpcCommandResponse = Extract<RpcResponse, { command: "get_state" }>;

export const PROTOCOL_VERSION = 1;

type SessionTurn = { busy: boolean; since: string };

export type ServerSessionSummary = {
	sessionId: string;
	name: string | null;
	/** The first user message, as `pi -r` shows it; absent when the session is not in the resume index. */
	firstMessage?: string;
	cwd: string | null;
	status: "running" | "idle" | "ended";
	checkStatus: string;
	eligibleToReceive: boolean;
	agentGeneration: number;
	lastActiveAt: string | null;
	/** Main agent dispatch state of a live server worker, independent of heartbeat status. */
	turn?: SessionTurn;
	owner: "server" | "external";
	attachment: "rpc" | "terminal" | "none";
	runtimeInstanceId?: string;
	sessionPath?: string;
	/** `"<provider>/<modelId>"` of the main thread, once the session records one; absent before that. */
	model?: string;
	/** Non-terminal sub-agents of a session that is not ended; absent when there are none. */
	agents?: ServerSessionAgent[];
	/** The configured Supervisor session (`supervisor.sessionId`); absent on other sessions. */
	supervisor?: true;
};

export type Worker = {
	child: ChildProcess;
	sessionId: string;
	sessionPath?: string;
	cwd: string;
	name: string | null;
	runtimeInstanceId: string;
	turn: SessionTurn;
	sequence: number;
	requestNumber: number;
	pending: Map<string, (response: RpcResponse) => void>;
	clients: Set<Client>;
	directQuestions: Map<
		string,
		{
			dialogId: string;
			toolCallId: string;
			blocking: boolean;
			createdAt: string;
			questions: ExtensionUIQuestion[];
			/** `supervisor`: under Supervisor review, not shown by clients; `escalated`: the Supervisor passed it to the user. */
			review: "none" | "supervisor" | "escalated";
		}
	>;
	answeredDirectQuestions: Map<string, { answers: Record<string, string>; question: Record<string, unknown> }>;
	/** Open `select`, `confirm`, `input` and `editor` requests by dialog id, oldest first, for clients that attach later. */
	pendingDialogs: Map<string, Record<string, unknown>>;
	stderr: string;
	/** Runs another machine's remote tool calls: not listed and not reopened after a restart. */
	toolSession?: boolean;
	/** Authorization for a cached remote tool worker on a machine that otherwise refuses remote execution. */
	remoteToolGrantHash?: string;
};

export type ServerSessionEvent = RpcEvent | RpcExtensionUIRequest | RpcExtensionUIDismiss | RpcExtensionUIUpdate;

type Attachment = {
	mode: "observe" | "control";
	buffering: boolean;
	events: Array<{ sequence: number; event: ServerSessionEvent }>;
};
export type Subscription = "sessions" | "questions" | "machines";
/** One protocol connection: a socket client, or on a spoke, one hub connection carried over the link. */
export type Client = {
	send: (frame: unknown) => void;
	attachments: Map<string, Attachment>;
	subscriptions: Set<Subscription>;
	/** Set on the hub: the handle used to forward this client's frames to spokes. */
	hubClient?: HubClient;
	/** Set on a spoke: this client is a hub connection, so its frames come from another machine. */
	viaHubLink?: true;
};
export type RevisionCounters = { sessions: number; questions: number };

export type ServerState = {
	workers: Map<string, Worker>;
	workerExecutables: ReadonlyMap<string, string>;
	serverInstanceId: string;
	revisions: RevisionCounters;
	publishUpdates: () => void;
	hub?: ServerHub;
	/** Sends a frame through the hub to another machine; absent on a server without `server.hub`. */
	hubRequest?: HubRequest;
	/** `server.allowRemoteExecution`: false refuses tool sessions and sub-agents that arrive over the hub link. */
	allowRemoteExecution: boolean;
};

export type CommandContext = ServerState & {
	frame: Record<string, unknown>;
	client: Client;
	respond: (data: unknown) => void;
	fail: (code: string, message: string) => void;
};

type CommandHandler = (context: CommandContext) => Promise<void>;

async function handleHello({ frame, serverInstanceId, hub, respond, fail }: CommandContext): Promise<void> {
	if (frame.version !== PROTOCOL_VERSION)
		return fail("unsupported_version", `Supported protocol version is ${PROTOCOL_VERSION}`);
	return respond({
		version: PROTOCOL_VERSION,
		hostId: serverHostId(),
		home: homedir(),
		serverInstanceId,
		features: hub ? ["sessions", "rpc", "questions", "machines"] : ["sessions", "rpc", "questions"],
		questionStoreHost: questionStoreHost(),
	});
}

/** On the hub, entries carry hostId; with no hostId in the request, every machine's last known entries are included. */
function withMachines(
	local: Record<string, unknown>[],
	frame: Record<string, unknown>,
	hub: ServerHub | undefined,
	cached: (hub: ServerHub) => Record<string, unknown>[],
): Record<string, unknown>[] {
	if (!hub) return local;
	const tagged = local.map((entry) => ({ ...entry, hostId: hub.hostId }));
	return frame.hostId === undefined ? [...tagged, ...cached(hub)] : tagged;
}

async function handleListSessions({ frame, client, workers, revisions, publishUpdates, hub, respond }: CommandContext) {
	publishUpdates();
	client.subscriptions.add("sessions");
	const sessions = withMachines(sessionSummaries(workers), frame, hub, (machines) => machines.cachedSessions());
	const visibleSessions =
		frame.includeEnded === false ? sessions.filter((session) => session.status !== "ended") : sessions;
	return respond({ sessions: visibleSessions, revision: revisions.sessions });
}

type SessionStartRequest = { cwd: string; resumeSessionId?: string; resumePath?: string; subagentOf?: string };

function isDirectory(path: string): boolean {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

function validateSessionStart(
	frame: Record<string, unknown>,
	workers: Map<string, Worker>,
	fail: CommandContext["fail"],
): SessionStartRequest | undefined {
	if (typeof frame.cwd !== "string" || !frame.cwd) {
		fail("invalid_request", "cwd must be a non-empty path");
		return undefined;
	}
	// "~" is this machine's home directory: a caller on another machine does not know its path.
	const cwd = frame.cwd === "~" ? homedir() : frame.cwd;
	if (!isDirectory(cwd)) {
		fail("invalid_cwd", `cwd is not a directory on this machine: ${cwd}`);
		return undefined;
	}
	const subagentOf = remoteParentRef(frame.parent);
	if (subagentOf === null) {
		fail("invalid_request", "parent must be { hostId, sessionId, agentId } with non-empty strings without '/'");
		return undefined;
	}
	if (frame.resumeSessionId === undefined) return { cwd, subagentOf };
	if (subagentOf !== undefined) {
		fail("invalid_request", "parent applies only to a new session; a resumed session keeps its own");
		return undefined;
	}
	const resume = validateResume(frame.resumeSessionId, workers, fail);
	return resume && { cwd, ...resume };
}

/**
 * The parent reference of a sub-agent session whose parent agent runs on another machine (`start_session` `parent`),
 * stored as its `parent_session_path`: `pi-host://<hostId>/<sessionId>/<agentId>`. Undefined without a parent,
 * null when `parent` is malformed.
 */
function remoteParentRef(parent: unknown): string | undefined | null {
	if (parent === undefined) return undefined;
	if (!parent || typeof parent !== "object") return null;
	const { hostId, sessionId, agentId } = parent as Record<string, unknown>;
	const parts = [hostId, sessionId, agentId];
	if (!parts.every((part) => typeof part === "string" && part !== "" && !part.includes("/"))) return null;
	return `pi-host://${parts.join("/")}`;
}

/** An ended session to reopen, main or sub-agent. */
function validateResume(
	resumeSessionId: unknown,
	workers: Map<string, Worker>,
	fail: CommandContext["fail"],
): { resumeSessionId: string; resumePath: string } | undefined {
	if (typeof resumeSessionId !== "string") {
		fail("invalid_request", "resumeSessionId must be a string");
		return undefined;
	}
	if (workers.has(resumeSessionId)) {
		fail("already_running", "Session is already managed by this server");
		return undefined;
	}
	const existing = sessionSummaryForId(workers, resumeSessionId);
	if (!existing?.sessionPath) {
		fail("not_found", "Saved session was not found");
		return undefined;
	}
	if (existing.status !== "ended") {
		fail("already_running", "Session has a live writer");
		return undefined;
	}
	return { resumeSessionId, resumePath: existing.sessionPath };
}

async function registerStartedWorker(
	worker: Worker,
	workers: Map<string, Worker>,
	resumeSessionId?: string,
): Promise<string> {
	if (resumeSessionId) worker.sessionId = resumeSessionId;
	const reservation = resumeSessionId ?? `starting:${worker.runtimeInstanceId}`;
	workers.set(reservation, worker);
	try {
		// Loading a large session (hundreds of MB) can take longer than the usual 30 s RPC limit.
		const state = await rpcCommand(worker, { type: "get_state" }, { untilExit: true });
		const stateData = (state as RpcCommandResponse).data;
		if (!state.success || !stateData || typeof stateData !== "object")
			throw new Error(`RPC worker startup failed: ${JSON.stringify(state)}`);
		const sessionId = (stateData as { sessionId?: unknown }).sessionId;
		if (typeof sessionId !== "string" || !sessionId) throw new Error("RPC worker did not report a session ID");
		if (resumeSessionId && sessionId !== resumeSessionId)
			throw new Error(`Resumed worker opened ${sessionId}, expected ${resumeSessionId}`);
		worker.sessionId = sessionId;
		worker.sessionPath = (stateData as { sessionFile?: string }).sessionFile;
		if (workers.get(sessionId) && workers.get(sessionId) !== worker)
			throw new Error("Session is already managed by this server");
		workers.delete(reservation);
		workers.set(sessionId, worker);
		if (!worker.toolSession) rememberOwnedSession({ sessionId, cwd: worker.cwd });
		// A worker that exits on its own is no longer owned; the directory then lists the session as ended.
		// One that quit (exit 0) stays ended; one killed with the server (signal, crash) reopens with it.
		worker.child.once("exit", (code) => {
			if (workers.get(sessionId) === worker) workers.delete(sessionId);
			if (code === 0) forgetOwnedSession(sessionId);
		});
		return sessionId;
	} catch (error) {
		workers.delete(reservation);
		worker.child.kill("SIGTERM");
		throw error;
	}
}

function refuseRemoteExecution(fail: CommandContext["fail"]): void {
	fail(
		"remote_execution_refused",
		`${serverHostId()} refuses remote tools and sub-agents (server.allowRemoteExecution is false)`,
	);
}

async function handleStartSession({
	frame,
	client,
	workers,
	workerExecutables,
	allowRemoteExecution,
	respond,
	fail,
}: CommandContext): Promise<void> {
	const toolSession = frame.toolSession === true;
	const remoteExecution = toolSession || frame.parent !== undefined;
	const requiresGrant = client.viaHubLink && !allowRemoteExecution && remoteExecution;
	const grantHash = requiresGrant ? findIssuedRemoteGrantHash(frame.grant) : undefined;
	if (requiresGrant && !grantHash) return refuseRemoteExecution(fail);
	const request = validateSessionStart(frame, workers, fail);
	if (!request) return;
	const name = typeof frame.name === "string" ? frame.name : undefined;
	const worker = startWorker({ ...request, name }, workerExecutables);
	worker.toolSession = toolSession;
	if (toolSession) worker.remoteToolGrantHash = grantHash;
	const sessionId = await registerStartedWorker(worker, workers, request.resumeSessionId);
	return respond({ session: sessionSummaryForId(workers, sessionId) });
}

/**
 * Reopen the sessions this server's workers owned when it stopped. A resumed
 * worker continues an interrupted run on its own (`continueRestoredSession`).
 */
export async function restoreOwnedSessions({ workers, workerExecutables }: ServerState): Promise<void> {
	for (const { sessionId, cwd } of readOwnedSessions()) {
		// A client may have reopened it while an earlier one was restoring.
		if (workers.has(sessionId)) continue;
		try {
			const saved = sessionSummaryForId(workers, sessionId);
			if (!saved?.sessionPath) throw new Error("it is not in the session directory");
			if (saved.status !== "ended") throw new Error("it has a live writer");
			const worker = startWorker(
				{ cwd, resumeSessionId: sessionId, resumePath: saved.sessionPath },
				workerExecutables,
			);
			await registerStartedWorker(worker, workers, sessionId);
		} catch (error) {
			if (!workers.has(sessionId)) forgetOwnedSession(sessionId);
			console.error(`pi server: not reopening session ${sessionId}: ${errorMessage(error)}`);
		}
	}
}

async function handleStopSession({ frame, workers, respond, fail }: CommandContext): Promise<void> {
	const worker = workers.get(String(frame.sessionId));
	if (!worker) return fail("not_managed", "Session is not owned by this server");
	if (frame.runtimeInstanceId !== worker.runtimeInstanceId)
		return fail("stale_runtime", "Runtime instance ID does not match");
	const running = sessionSummaryForId(workers, worker.sessionId);
	await endWorker(worker, workers);
	const ended = sessionSummaryForId(workers, worker.sessionId);
	if (ended) return respond({ session: ended });
	// A session with no persisted transcript leaves the directory when its worker exits:
	// report its last directory entry, now ended and no longer owned.
	if (!running) return fail("not_found", "Stopped session is not in the session directory");
	const { runtimeInstanceId: _released, turn: _turn, ...last } = running;
	return respond({ session: { ...last, status: "ended", owner: "external", attachment: "none" } });
}

/** Deletes an ended session and its sub-agent transcripts, as `pi -r` does (trash first, else unlink). */
async function handleDeleteSession({ frame, workers, publishUpdates, respond, fail }: CommandContext): Promise<void> {
	const session = sessionSummaries(workers).find((entry) => entry.sessionId === frame.sessionId);
	if (!session?.sessionPath) return fail("not_found", "Session is not in the session directory");
	if (session.status !== "ended") return fail("running", "Stop the session before deleting it");
	const result = await deleteSessionTree(session.sessionPath, getControlDbPath());
	if (!result.ok) return fail("delete_failed", result.error);
	publishUpdates();
	return respond({ sessionId: session.sessionId });
}

async function handleAttachSession({ frame, client, workers, respond, fail }: CommandContext): Promise<void> {
	const worker = workers.get(String(frame.sessionId));
	if (!worker) {
		const session = sessionSummaryForId(workers, String(frame.sessionId));
		if (session?.status === "ended") return fail("not_running", "Session is not running");
		return fail("not_attachable", "Session is not an RPC worker owned by this server");
	}
	if (frame.mode !== "observe" && frame.mode !== "control")
		return fail("invalid_request", "mode must be observe or control");
	if (
		frame.mode === "control" &&
		[...worker.clients].some(
			(other) => other !== client && other.attachments.get(worker.sessionId)?.mode === "control",
		)
	)
		return fail("controller_busy", "Another client controls this session");
	const attachment: Attachment = { mode: frame.mode, buffering: true, events: [] };
	client.attachments.set(worker.sessionId, attachment);
	worker.clients.add(client);
	const snapshot: Record<string, unknown> = {};
	let snapshotWatermark = worker.sequence;
	const captureHistoryCut = () => {
		// A later event may be in the same stdout chunk as the history response.
		snapshotWatermark = worker.sequence;
		snapshot.pending_dialogs = [...worker.pendingDialogs.values()];
	};
	const snapshotCommands = [
		{ type: "get_state" },
		{ type: "get_messages", includeStreaming: true },
		{ type: "get_agents" },
	] satisfies RpcCommand[];
	for (const command of snapshotCommands) {
		const onResponse = command.type === "get_messages" ? captureHistoryCut : undefined;
		const response = await rpcCommand(worker, command, { onResponse });
		if (response.success && "data" in response) snapshot[command.type] = response.data;
	}
	const firstSequence = snapshotWatermark + 1;
	attachment.buffering = false;
	for (const event of attachment.events) {
		if (event.sequence >= firstSequence)
			client.send({
				type: "session_event",
				sessionId: worker.sessionId,
				runtimeInstanceId: worker.runtimeInstanceId,
				...event,
			});
	}
	attachment.events = [];
	return respond({
		session: sessionSummaryForId(workers, worker.sessionId),
		runtimeInstanceId: worker.runtimeInstanceId,
		firstSequence,
		mode: frame.mode,
		snapshot,
	});
}

async function handleDetachSession({ frame, client, workers, respond, fail }: CommandContext): Promise<void> {
	const worker = workers.get(String(frame.sessionId));
	const attachment = client.attachments.get(String(frame.sessionId));
	if (!worker || !attachment) return fail("not_attached", "Client is not attached to this session");
	if (frame.runtimeInstanceId !== worker.runtimeInstanceId)
		return fail("stale_runtime", "Runtime instance ID does not match");
	client.attachments.delete(worker.sessionId);
	worker.clients.delete(client);
	return respond({ detached: true });
}

const readOnlyRpc = new Set([
	"get_state",
	"get_messages",
	"get_agents",
	"get_commands",
	"get_tree",
	"get_entries",
	"get_last_assistant_text",
	"get_session_stats",
]);

async function handleSessionRpc({
	frame,
	client,
	workers,
	publishUpdates,
	respond,
	fail,
}: CommandContext): Promise<void> {
	if (
		typeof frame.sessionId !== "string" ||
		typeof frame.runtimeInstanceId !== "string" ||
		!frame.command ||
		typeof frame.command !== "object"
	)
		return fail("invalid_request", "sessionId, runtimeInstanceId, and command are required");
	const worker = workers.get(frame.sessionId);
	const attachment = client.attachments.get(frame.sessionId);
	if (!worker || !attachment) return fail("not_attached", "Attach to the session first");
	if (frame.runtimeInstanceId !== worker.runtimeInstanceId)
		return fail("stale_runtime", "Runtime instance ID does not match");
	const command = frame.command as Record<string, unknown>;
	if (["new_session", "switch_session", "fork", "clone"].includes(String(command.type)))
		return fail("identity_change_rejected", "Identity-changing RPC commands are disabled in v1");
	const readOnly = readOnlyRpc.has(String(command.type));
	if (attachment.mode !== "control" && !readOnly)
		return fail("read_only", "Observer attachment cannot send this RPC command");
	const grantHash = client.viaHubLink && !readOnly ? worker.remoteToolGrantHash : undefined;
	if (grantHash && !isIssuedRemoteGrantHash(grantHash)) return refuseRemoteExecution(fail);
	if (command.type === "extension_ui_response") {
		await forwardDialogResponse(worker, command);
		// Answered in the session: it leaves the question list, or clients keep offering it.
		if (worker.directQuestions.delete(`${worker.sessionId}:${String(command.id)}`)) publishUpdates();
		return respond({
			response: { type: "response", command: "extension_ui_response", success: true, id: command.id },
		});
	}
	const response = await rpcCommand(worker, command);
	return respond({ response: { ...response, id: command.id } });
}

async function handleListQuestions({
	frame,
	client,
	workers,
	revisions,
	publishUpdates,
	hub,
	respond,
}: CommandContext) {
	publishUpdates();
	client.subscriptions.add("questions");
	const questions = withMachines(questionSummaries(workers), frame, hub, (machines) => machines.cachedQuestions());
	return respond({ questions, revision: revisions.questions });
}

async function handleListMachines({ client, hub, respond, fail }: CommandContext) {
	if (!hub) return fail("not_hub", "This server is not the hub");
	client.subscriptions.add("machines");
	return respond({ machines: hub.machines() });
}

const commandHandlers: Record<string, CommandHandler> = {
	hello: handleHello,
	list_sessions: handleListSessions,
	start_session: handleStartSession,
	stop_session: handleStopSession,
	store_remote_grant: handleStoreRemoteGrant,
	delete_session: handleDeleteSession,
	rename_session: handleRenameSession,
	archive_session: handleArchiveSession,
	list_archived_sessions: handleListArchivedSessions,
	unarchive_session: handleUnarchiveSession,
	attach_session: handleAttachSession,
	detach_session: handleDetachSession,
	session_rpc: handleSessionRpc,
	list_questions: handleListQuestions,
	answer_question: handleAnswerQuestion,
	list_machines: handleListMachines,
	list_directory: handleListDirectory,
	move_session: handleMoveSession,
	move_session_receive: handleMoveSessionReceive,
};

function forwardCommand({ client, frame, hub, fail }: CommandContext): void {
	if (!hub || !client.hubClient) {
		fail("not_hub", "Only the hub forwards frames to other machines");
		return;
	}
	if (!hub.forward(client.hubClient, frame)) {
		fail("machine_offline", `Machine ${String(frame.hostId)} is offline`);
		return;
	}
	if (frame.type === "list_sessions") client.subscriptions.add("sessions");
	if (frame.type === "list_questions") client.subscriptions.add("questions");
}

/** Routes a frame by hostId, except for grant administration, which always runs here. */
export async function handleCommand(frame: Record<string, unknown>, client: Client, state: ServerState): Promise<void> {
	const type = frame.type;
	const respond = (data: unknown) =>
		client.send({ type: "response", id: frame.id, command: type, success: true, data });
	const fail = (code: string, message: string) =>
		client.send({ type: "response", id: frame.id, command: type, success: false, error: { code, message } });
	const localGrantHandler = localRemoteGrantCommands.get(String(type));
	if (localGrantHandler && client.viaHubLink)
		return fail("not_allowed", `${String(type)} requires a local connection to the grantor`);
	const context = { ...state, frame, client, respond, fail };
	const hostId = state.hub?.hostId ?? serverHostId();
	const addressedToAnotherHost = frame.hostId !== undefined && frame.hostId !== hostId;
	if (!localGrantHandler && addressedToAnotherHost) return forwardCommand(context);
	const handler =
		localGrantHandler ?? (Object.hasOwn(commandHandlers, String(type)) ? commandHandlers[String(type)] : undefined);
	if (!handler) return fail("unknown_command", `Unknown server command: ${String(type)}`);
	try {
		await handler(context);
	} catch (error) {
		return fail("server_error", errorMessage(error));
	}
}

/** Drops a closed client's attachments; its workers keep running. */
export function releaseClient(client: Client, workers: Map<string, Worker>): void {
	for (const sessionId of client.attachments.keys()) workers.get(sessionId)?.clients.delete(client);
	client.attachments.clear();
}
