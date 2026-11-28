import { randomUUID } from "node:crypto";
import { existsSync, rmSync, statSync } from "node:fs";
import { open } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ARCHIVED_SESSION_SUFFIX, archivePersistedSession } from "../core/session-archive-storage.ts";
import { getControlDbPath, listDescendantSessionPaths, readSessionMetadata } from "../core/session-control-db.ts";
import { readSessionTranscriptPath } from "../core/session-transcript.ts";
import type { CommandContext, ServerSessionSummary, Worker } from "./server-command.ts";
import type { HubRequest } from "./server-hub-requests.ts";
import { type FolderPlan, MoveError, planMissingFolder } from "./server-move-folder.ts";
import { type CompactionTail, findCompactionTail, type OlderHistory, writeCompactionTail } from "./server-move-tail.ts";
import type { MovedFile } from "./server-move-target.ts";
import { readActiveSessionAgents } from "./server-session-agents.ts";
import { serverHostId } from "./server-wire.ts";
import { endWorker, rpcCommand, sessionSummaries } from "./server-worker.ts";

type Frame = Record<string, unknown>;

/** A session larger than this on disk (all its transcripts) moves from its latest compaction only. */
const FULL_COPY_MAX_BYTES = 50_000_000;
/** Raw bytes per `chunk` frame; each one waits for the target's answer, so the link never buffers more. */
const CHUNK_BYTES = 1_048_576;

type MovingSession = ServerSessionSummary & { sessionPath: string; cwd: string };
type MoveRequest = { sessionId: string; toHostId: string; dryRun: boolean };
type MovePlan = { mode: "full" | "tail"; bytes: number; folder: FolderPlan };
type TransferFile = MovedFile & { readPath: string };
type TargetCall = (step: string, fields: Frame) => Promise<Frame>;

/** Test option `PI_SERVER_MOVE_FULL_COPY_MAX_BYTES` lowers the full-copy limit. */
function fullCopyMaxBytes(): number {
	const configured = process.env.PI_SERVER_MOVE_FULL_COPY_MAX_BYTES;
	return configured ? Number(configured) : FULL_COPY_MAX_BYTES;
}

function parseMoveRequest(frame: Frame, hostId: string): MoveRequest {
	if (typeof frame.sessionId !== "string" || typeof frame.toHostId !== "string" || !frame.toHostId)
		throw new MoveError("invalid_request", "sessionId and toHostId are required");
	if (frame.toHostId === hostId) throw new MoveError("invalid_request", `The session is already on ${hostId}`);
	return { sessionId: frame.sessionId, toHostId: frame.toHostId, dryRun: frame.dryRun === true };
}

function findSession(workers: Map<string, Worker>, sessionId: string): MovingSession {
	const session = sessionSummaries(workers).find((entry) => entry.sessionId === sessionId);
	if (!session?.sessionPath) throw new MoveError("not_found", "Session is not in the session directory");
	if (!session.cwd) throw new MoveError("invalid_request", "The session has no folder (cwd) recorded");
	return session as MovingSession;
}

/** Refuses a session with a running turn, running sub-agents or background jobs, or a writer this server does not own. */
async function assertIdle(session: MovingSession, worker: Worker | undefined): Promise<void> {
	const reasons: string[] = [];
	if (worker) {
		const response = await rpcCommand(worker, { type: "get_state" });
		const state = (response as { data?: { isStreaming?: boolean; isCompacting?: boolean } }).data;
		if (!response.success) reasons.push("it did not report its state");
		if (state?.isStreaming) reasons.push("a turn is running");
		if (state?.isCompacting) reasons.push("it is compacting");
	} else if (session.status !== "ended")
		reasons.push("it is open in a pi process that this server does not own (a terminal); quit it there first");
	const agents = readActiveSessionAgents(getControlDbPath(), [session.sessionPath]).get(session.sessionPath) ?? [];
	const jobs = agents.filter((agent) => agent.agentType === "background");
	const subagents = agents.filter((agent) => agent.agentType !== "background");
	if (subagents.length > 0)
		reasons.push(
			`sub-agents are running: ${subagents.map((agent) => `${agent.displayName} (${agent.lifecycle})`).join(", ")}`,
		);
	if (jobs.length > 0) reasons.push(`background jobs are running: ${jobs.map((job) => job.displayName).join(", ")}`);
	if (reasons.length > 0) throw new MoveError("not_idle", `Only an idle session can move: ${reasons.join("; ")}.`);
}

/** The session's transcript, then the transcripts of its sub-agents (often compressed) that exist on disk. */
function collectFiles(sessionPath: string): [MovedFile, ...MovedFile[]] {
	const controlDbPath = getControlDbPath();
	const movedFile = (path: string): MovedFile | undefined => {
		const metadata = readSessionMetadata(controlDbPath, path);
		const file = readSessionTranscriptPath(path);
		return metadata && existsSync(file) ? { sourcePath: file, size: statSync(file).size, metadata } : undefined;
	};
	const main = movedFile(sessionPath);
	if (!main) throw new MoveError("not_found", `The session transcript is missing: ${sessionPath}`);
	const parts = listDescendantSessionPaths(controlDbPath, sessionPath).map(movedFile);
	return [main, ...parts.filter((part) => part !== undefined)];
}

function megabytes(bytes: number): string {
	return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

async function requireTail(sessionPath: string, bytes: number): Promise<CompactionTail> {
	const tail = await findCompactionTail(sessionPath);
	if (tail) return tail;
	throw new MoveError(
		"no_compaction",
		`The session is ${megabytes(bytes)} on disk, over the ${megabytes(fullCopyMaxBytes())} limit for a full copy, ` +
			"and it has no compaction to move from. Compact it first.",
	);
}

function targetCaller(hubRequest: HubRequest, toHostId: string): TargetCall {
	return async (step, fields) => {
		const response = await hubRequest({ type: "move_session_receive", hostId: toHostId, step, ...fields });
		if (response.success === true) return (response.data ?? {}) as Frame;
		const error = response.error as { code?: unknown; message?: unknown } | undefined;
		throw new MoveError(String(error?.code ?? "move_failed"), `${toHostId}: ${String(error?.message ?? "refused")}`);
	};
}

/** Every check before anything changes: idle, size (a large session needs a compaction), target, and folder. */
async function planMove(session: MovingSession, worker: Worker | undefined, target: TargetCall): Promise<MovePlan> {
	await assertIdle(session, worker);
	const bytes = collectFiles(session.sessionPath).reduce((total, file) => total + file.size, 0);
	const mode = bytes > fullCopyMaxBytes() ? "tail" : "full";
	if (mode === "tail") await requireTail(session.sessionPath, bytes);
	const probe = await target("probe", { sessionId: session.sessionId, cwd: session.cwd });
	if (typeof probe.existingSession === "string")
		throw new MoveError("already_exists", `The session is already on the target: ${probe.existingSession}`);
	const folder = probe.cwdExists === true ? { action: "existing" as const } : await planMissingFolder(session.cwd);
	return { mode, bytes, folder };
}

async function sendFile(target: TargetCall, transferId: string, index: number, file: TransferFile): Promise<void> {
	const handle = await open(file.readPath, "r");
	try {
		const buffer = Buffer.alloc(CHUNK_BYTES);
		for (let offset = 0; offset < file.size; ) {
			const { bytesRead } = await handle.read(buffer, 0, Math.min(CHUNK_BYTES, file.size - offset), offset);
			if (bytesRead === 0) throw new MoveError("move_failed", `${file.readPath} ended at byte ${offset}`);
			await target("chunk", { transferId, index, offset, data: buffer.toString("base64", 0, bytesRead) });
			offset += bytesRead;
		}
	} finally {
		await handle.close();
	}
}

/** Streams the files to the target and commits them there; the target discards them if any step fails. */
async function transfer(target: TargetCall, files: TransferFile[]): Promise<string> {
	const wire = files.map(({ sourcePath, size, metadata }) => ({ sourcePath, size, metadata }));
	const transferId = String((await target("begin", { files: wire })).transferId);
	try {
		for (const [index, file] of files.entries()) await sendFile(target, transferId, index, file);
		return String((await target("commit", { transferId })).sessionPath);
	} catch (error) {
		await target("abort", { transferId }).catch(() => undefined);
		throw error;
	}
}

/** Moves the stopped session's files: in full, or for a large session a new transcript from its latest compaction. */
async function moveFiles(
	target: TargetCall,
	session: MovingSession,
	mode: MovePlan["mode"],
	olderHistory: OlderHistory,
): Promise<string> {
	const files = collectFiles(session.sessionPath);
	const [main] = files;
	if (mode === "full")
		return transfer(
			target,
			files.map((file) => ({ ...file, readPath: file.sourcePath })),
		);
	const bytes = files.reduce((total, file) => total + file.size, 0);
	const tail = await requireTail(session.sessionPath, bytes);
	const tailPath = join(tmpdir(), `pi-move-${randomUUID()}.jsonl`);
	try {
		await writeCompactionTail(main.sourcePath, tail, olderHistory, tailPath);
		return await transfer(target, [{ ...main, readPath: tailPath, size: statSync(tailPath).size }]);
	} finally {
		rmSync(tailPath, { force: true });
	}
}

async function moveSession(context: CommandContext): Promise<void> {
	const { frame, workers, hubRequest, respond } = context;
	const fromHostId = context.hub?.hostId ?? serverHostId();
	const request = parseMoveRequest(frame, fromHostId);
	if (!hubRequest) throw new MoveError("not_linked", "This server has no hub: set server.hub to move sessions");
	const target = targetCaller(hubRequest, request.toHostId);
	const session = findSession(workers, request.sessionId);
	const plan = await planMove(session, workers.get(session.sessionId), target);
	const summary = { sessionId: session.sessionId, name: session.name, fromHostId, toHostId: request.toHostId };
	const described = { ...summary, cwd: session.cwd, mode: plan.mode, bytes: plan.bytes, folder: plan.folder };
	if (request.dryRun) return respond({ ...described, dryRun: true });

	const folderMessage = String((await target("prepare_cwd", { cwd: session.cwd, plan: plan.folder })).message);
	const worker = workers.get(session.sessionId);
	await assertIdle(session, worker);
	if (worker) await endWorker(worker, workers);
	const archivedPath = `${session.sessionPath}${ARCHIVED_SESSION_SUFFIX}`;
	const olderHistory = { hostId: fromHostId, sessionId: session.sessionId, sessionPath: archivedPath };
	const targetSessionPath = await moveFiles(target, session, plan.mode, olderHistory);
	try {
		archivePersistedSession(getControlDbPath(), session.sessionPath);
	} catch (error) {
		throw new MoveError(
			"archive_failed",
			`The session is on ${request.toHostId} now, but archiving it on ${fromHostId} failed: ${String(error)}`,
		);
	}
	context.publishUpdates();
	return respond({
		...described,
		folder: { ...plan.folder, message: folderMessage },
		targetSessionPath,
		archivedOn: fromHostId,
		archivedPath,
		...(plan.mode === "tail" ? { olderHistory } : {}),
	});
}

/**
 * `move_session { sessionId, toHostId, dryRun? }`: runs on the session's machine and moves an idle session to
 * another machine through the hub. `dryRun` returns the plan (mode, size, folder action) without changing anything.
 */
export async function handleMoveSession(context: CommandContext): Promise<void> {
	try {
		await moveSession(context);
	} catch (error) {
		if (error instanceof MoveError) return context.fail(error.code, error.message);
		throw error;
	}
}
