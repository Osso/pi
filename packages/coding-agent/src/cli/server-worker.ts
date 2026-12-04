import { getAgentDir } from "../config.ts";
import type { ExtensionUIQuestion } from "../core/extensions/types.ts";
import { isResidentSession } from "../core/resident-session.ts";
import type { SessionMetadata } from "../core/session-control-db/types.ts";
import {
	getControlDbPath,
	listActiveMainSessionIds,
	listActiveSessionMetadataById,
	listResumeSessionMetadata,
} from "../core/session-control-db.ts";
import { listSessions, readSessionDirectoryEntry } from "../core/session-directory.ts";
import type { SessionDirectoryEntry } from "../core/session-health.ts";
import { SettingsManager } from "../core/settings-manager.ts";
import { attachJsonlLineReader } from "../modes/rpc/jsonl.ts";
import type { RpcResponse } from "../modes/rpc/rpc-types.ts";
import type { ServerSessionEvent, ServerSessionSummary, Worker } from "./server-command.ts";
import { spawnRpcWorker, workerLaunchPrefix } from "./server-launch.ts";
import { forgetOwnedSession } from "./server-restore.ts";
import { readActiveSessionAgents } from "./server-session-agents.ts";

/** The sessions `pi -r` offers (indexed, not archived, not a sub-agent or resident, with messages), by id. */
function resumableSessions(controlDbPath: string): Map<string, SessionMetadata> {
	return indexResumableSessions(listResumeSessionMetadata(controlDbPath, { archived: false }));
}

function indexResumableSessions(metadata: SessionMetadata[]): Map<string, SessionMetadata> {
	const sessions = metadata.filter(
		(session) =>
			!session.isSubagent &&
			session.messageCount > 0 &&
			!isResidentSession({ id: session.id, path: session.sessionPath }),
	);
	return new Map(sessions.map((session) => [session.id, session] as const));
}

/** The configured Supervisor session, named `Supervisor` when it has no name of its own. */
function supervisorSessionId(): string | undefined {
	const settings = SettingsManager.create(process.cwd(), getAgentDir(), { projectTrusted: false });
	return settings.getMergedSettings().supervisor?.sessionId;
}

/** Builds the summaries of directory entries: their owning worker, first message, and active sub-agents. */
function summarizeEntries(
	controlDbPath: string,
	entries: SessionDirectoryEntry[],
	owned: Map<string, Worker>,
	resumable: Map<string, SessionMetadata>,
): ServerSessionSummary[] {
	const supervisorId = supervisorSessionId();
	const agents = readActiveSessionAgents(
		controlDbPath,
		entries.filter((entry) => entry.status !== "ended").map((entry) => entry.sessionPath),
	);
	return entries.map((entry) => {
		const worker = owned.get(entry.sessionId);
		const metadata = resumable.get(entry.sessionId);
		const firstMessage = metadata?.firstMessage;
		const model = metadata?.modelId ? `${metadata.modelProvider}/${metadata.modelId}` : undefined;
		const sessionAgents = entry.status === "ended" ? undefined : agents.get(entry.sessionPath);
		return {
			...(firstMessage ? { firstMessage } : {}),
			sessionId: entry.sessionId,
			name: entry.name ?? (entry.sessionId === supervisorId ? "Supervisor" : null),
			cwd: entry.cwd,
			status: entry.status,
			checkStatus: entry.checkStatus,
			eligibleToReceive: entry.eligibleToReceive,
			agentGeneration: entry.agentGeneration,
			lastActiveAt: entry.lastActiveAt,
			owner: worker ? "server" : "external",
			attachment: worker ? "rpc" : entry.status === "running" || entry.status === "idle" ? "terminal" : "none",
			...(worker ? { runtimeInstanceId: worker.runtimeInstanceId } : {}),
			...(worker && entry.status !== "ended" ? { turn: worker.turn } : {}),
			sessionPath: entry.sessionPath,
			...(model ? { model } : {}),
			...(sessionAgents ? { agents: sessionAgents } : {}),
			...(entry.sessionId === supervisorId ? { supervisor: true as const } : {}),
		};
	});
}

function workersBySessionId(workers: Map<string, Worker>): Map<string, Worker> {
	return new Map([...workers.values()].map((worker) => [worker.sessionId, worker] as const));
}

function listVisibleSessionEntries(
	controlDbPath: string,
	owned: Map<string, Worker>,
	resumable: Map<string, SessionMetadata>,
): SessionDirectoryEntry[] {
	return listSessions(controlDbPath, { includeEnded: true }).filter((entry) => {
		const worker = owned.get(entry.sessionId);
		const visible = worker || entry.status !== "ended" || resumable.has(entry.sessionId);
		return visible && !worker?.toolSession;
	});
}

/** Returns the candidate IDs that `list_sessions` would actually show, without building summaries. */
export function listVisibleSessionIdsAmong(
	controlDbPath: string,
	workers: Map<string, Worker>,
	candidates: Set<string>,
): Set<string> {
	if (candidates.size === 0 || !listActiveMainSessionIds(controlDbPath).some((id) => candidates.has(id))) {
		return new Set();
	}
	const entries = listVisibleSessionEntries(
		controlDbPath,
		workersBySessionId(workers),
		resumableSessions(controlDbPath),
	);
	return new Set(entries.map((entry) => entry.sessionId).filter((id) => candidates.has(id)));
}

/**
 * The sessions `pi -r` offers, plus every main session that runs now; unnamed ones carry their first message.
 * A session that is not ended carries its non-terminal sub-agents, when it has any. Remote tool sessions
 * (`start_session` with `toolSession`) and sub-agent sessions (`start_session` with `parent`) are left out.
 */
export function sessionSummaries(workers: Map<string, Worker>): ServerSessionSummary[] {
	const owned = workersBySessionId(workers);
	const controlDbPath = getControlDbPath();
	const resumable = resumableSessions(controlDbPath);
	const listed = listVisibleSessionEntries(controlDbPath, owned, resumable);
	return summarizeEntries(controlDbPath, listed, owned, resumable);
}

/** One non-archived session by ID, including the tool and sub-agent sessions that `sessionSummaries` leaves out. */
export function sessionSummaryForId(workers: Map<string, Worker>, sessionId: string): ServerSessionSummary | undefined {
	const controlDbPath = getControlDbPath();
	const metadata = listActiveSessionMetadataById(controlDbPath, sessionId);
	const newest = metadata[0];
	if (!newest) return undefined;
	const entry = readSessionDirectoryEntry(controlDbPath, newest);
	return summarizeEntries(controlDbPath, [entry], workersBySessionId(workers), indexResumableSessions(metadata))[0];
}

/** Commands answered only when an extension command they run finishes, which can wait on a person in a dialog. */
const UNBOUNDED_COMMANDS = new Set(["prompt", "steer", "follow_up"]);

/**
 * Send one RPC command and await its response. Commands time out after 30 seconds, except the unbounded ones
 * and `options.untilExit`: the startup `get_state` of a worker that loads a large session waits as long as
 * the worker lives. `onResponse` runs before the reader can process the next frame.
 */
export function rpcCommand(
	worker: Worker,
	command: Record<string, unknown>,
	options: { untilExit?: boolean; onResponse?: () => void } = {},
): Promise<RpcResponse> {
	const id = `server-${++worker.requestNumber}`;
	return new Promise((resolve, reject) => {
		// A worker that exits answers every pending command (see startWorker), so an unbounded command cannot hang.
		const timeout =
			options.untilExit || UNBOUNDED_COMMANDS.has(String(command.type))
				? undefined
				: setTimeout(() => {
						worker.pending.delete(id);
						reject(new Error("RPC worker did not answer within 30 seconds"));
					}, 30_000);
		worker.pending.set(id, (response) => {
			clearTimeout(timeout);
			options.onResponse?.();
			resolve(response);
		});
		writeWorkerLine(worker, { ...command, id }).catch((error: unknown) => {
			clearTimeout(timeout);
			worker.pending.delete(id);
			reject(error);
		});
	});
}

/** Write one frame to the worker. A dialog answer (`extension_ui_response`) gets no RPC response and keeps its id. */
export function writeWorkerLine(worker: Worker, frame: Record<string, unknown>): Promise<void> {
	return new Promise((resolve, reject) => {
		if (!worker.child.stdin?.writable) {
			reject(new Error("RPC worker stdin is closed"));
			return;
		}
		worker.child.stdin.write(`${JSON.stringify(frame)}\n`, (error) => (error ? reject(error) : resolve()));
	});
}

export async function forwardDialogResponse(worker: Worker, command: Record<string, unknown>): Promise<void> {
	await writeWorkerLine(worker, command);
	if (typeof command.id === "string" && worker.pendingDialogs.delete(command.id)) {
		publishSessionEvent(worker, { type: "extension_ui_dismiss", id: command.id });
	}
}

/** Dialogs a client that attaches later gets in its snapshot; `questions` reach clients through `list_questions`. */
const DIALOG_METHODS = new Set(["select", "confirm", "input", "editor"]);

export function parseWorkerLine(worker: Worker, line: string): void {
	let frame: Record<string, unknown>;
	try {
		frame = JSON.parse(line) as Record<string, unknown>;
	} catch {
		worker.stderr += `\nInvalid RPC worker frame: ${line}`;
		return;
	}
	if (frame.type === "response" && typeof frame.id === "string") {
		worker.pending.get(frame.id)?.(frame as unknown as RpcResponse);
		worker.pending.delete(frame.id);
		return;
	}
	if (frame.type === "response") return;
	const event = frame as unknown as ServerSessionEvent;
	if (event.type === "agent_start" || event.type === "agent_settled") {
		const busy = event.type === "agent_start";
		if (worker.turn.busy !== busy) worker.turn = { busy, since: new Date().toISOString() };
	}
	if (
		frame.type === "extension_ui_request" &&
		frame.method === "questions" &&
		typeof frame.id === "string" &&
		Array.isArray(frame.questions)
	) {
		const questionId = `${worker.sessionId}:${frame.id}`;
		const questions = frame.questions as ExtensionUIQuestion[];
		worker.directQuestions.set(questionId, {
			dialogId: frame.id,
			toolCallId: typeof frame.toolCallId === "string" ? frame.toolCallId : frame.id,
			blocking: frame.blocking === true,
			createdAt: new Date().toISOString(),
			questions,
			review: frame.review === "supervisor" ? "supervisor" : "none",
		});
	}
	if (
		frame.type === "extension_ui_request" &&
		DIALOG_METHODS.has(String(frame.method)) &&
		typeof frame.id === "string"
	)
		worker.pendingDialogs.set(frame.id, frame);
	if (frame.type === "extension_ui_dismiss" && typeof frame.id === "string") {
		worker.directQuestions.delete(`${worker.sessionId}:${frame.id}`);
		worker.pendingDialogs.delete(frame.id);
	}
	const updated =
		frame.type === "extension_ui_update" && worker.directQuestions.get(`${worker.sessionId}:${frame.id}`);
	if (updated && frame.review === "escalated") updated.review = "escalated";
	publishSessionEvent(worker, event);
}

function publishSessionEvent(worker: Worker, event: ServerSessionEvent): void {
	const sequence = ++worker.sequence;
	for (const client of worker.clients) {
		const attachment = client.attachments.get(worker.sessionId);
		if (!attachment) continue;
		const packet = { sequence, event };
		if (attachment.buffering) attachment.events.push(packet);
		else
			client.send({
				type: "session_event",
				sessionId: worker.sessionId,
				runtimeInstanceId: worker.runtimeInstanceId,
				...packet,
			});
	}
}

/**
 * Starts an RPC worker: a new session in `cwd`, or `resumePath` reopened. `subagentOf` makes the new session a
 * sub-agent with that parent reference (see `remoteParentRef`).
 */
export function startWorker(
	options: { cwd: string; resumeSessionId?: string; resumePath?: string; name?: string; subagentOf?: string },
	workerExecutables: ReadonlyMap<string, string>,
): Worker {
	const { cwd, resumeSessionId, resumePath, name, subagentOf } = options;
	const executable = resumeSessionId === undefined ? undefined : workerExecutables.get(resumeSessionId);
	const args = executable === undefined ? workerLaunchPrefix() : [];
	args.push("--mode", "rpc");
	if (resumePath) args.push("--session", resumePath);
	if (name) args.push("--name", name);
	if (subagentOf) args.push("--subagent-of", subagentOf);
	const child = spawnRpcWorker(executable, args, cwd);
	const worker: Worker = {
		child,
		sessionId: "",
		cwd,
		name: name ?? null,
		runtimeInstanceId: crypto.randomUUID(),
		turn: { busy: false, since: new Date().toISOString() },
		sequence: 0,
		requestNumber: 0,
		pending: new Map(),
		clients: new Set(),
		directQuestions: new Map(),
		answeredDirectQuestions: new Map(),
		pendingDialogs: new Map(),
		stderr: "",
	};
	const childStdout = child.stdout;
	if (!childStdout) {
		child.kill();
		throw new Error("RPC worker stdout is not piped");
	}
	// Strict LF framing: readline also splits at U+2028/U+2029, which JSON leaves unescaped inside strings.
	attachJsonlLineReader(childStdout, (line) => parseWorkerLine(worker, line));
	child.stderr?.on("data", (chunk: Buffer) => {
		worker.stderr = `${worker.stderr}${chunk.toString()}`.slice(-16_384);
	});
	// A spawn failure (e.g. a cwd removed after validation) ends this worker only, never the daemon.
	child.once("error", (error) => {
		worker.stderr = `${worker.stderr}${error.message}`.slice(-16_384);
		child.emit("exit", null, null);
	});
	child.on("exit", () => {
		for (const resolve of worker.pending.values())
			resolve({
				type: "response",
				command: "get_state",
				success: false,
				error: worker.stderr,
			} as unknown as RpcResponse);
		worker.pending.clear();
		worker.pendingDialogs.clear();
	});
	return worker;
}

/** Releases a worker and closes its stdin, so it quits as `stop_session` asks; resolves when it has exited. */
export async function endWorker(worker: Worker, workers: Map<string, Worker>): Promise<void> {
	workers.delete(worker.sessionId);
	forgetOwnedSession(worker.sessionId);
	if (worker.child.exitCode !== null || worker.child.signalCode !== null) return;
	const exited = new Promise<void>((resolve) => worker.child.once("exit", () => resolve()));
	worker.child.stdin?.end();
	await exited;
}
