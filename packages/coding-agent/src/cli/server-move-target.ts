import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { ENV_SESSION_DIR, expandTildePath, getAgentDir } from "../config.ts";
import type { SessionMetadata } from "../core/session-control-db/types.ts";
import {
	findActiveSessionMetadataById,
	getControlDbPath,
	listArchivedSessionMetadata,
	removeDeletedSessionsControlData,
	writeSessionGoal,
	writeSessionMetadata,
} from "../core/session-control-db.ts";
import { getDefaultSessionDir } from "../core/session-manager.ts";
import { SettingsManager } from "../core/settings-manager.ts";
import type { CommandContext } from "./server-command.ts";
import { type FolderPlan, isDirectory, MoveError, prepareFolder, targetFolder } from "./server-move-folder.ts";

/** One transcript of a moving session: the main one first, then its sub-agent transcripts. */
export type MovedFile = { sourcePath: string; size: number; metadata: SessionMetadata };

type ReceivingFile = MovedFile & { targetPath: string; tempPath: string; written: number };

/** Transfers this machine receives, by transfer ID, from `begin` until `commit` or `abort`. */
const transfers = new Map<string, ReceivingFile[]>();

/** The directory where a new session for `cwd` would be written on this machine. */
function sessionDirFor(cwd: string): string {
	const envDir = process.env[ENV_SESSION_DIR];
	const configured = envDir
		? expandTildePath(envDir)
		: SettingsManager.create(process.cwd(), getAgentDir(), { projectTrusted: false }).getSessionDir();
	if (!configured) return getDefaultSessionDir(cwd);
	mkdirSync(configured, { recursive: true });
	return configured;
}

function existingSessionPath(sessionId: string): string | undefined {
	return findActiveSessionMetadataById(getControlDbPath(), sessionId).find((entry) => entry.id === sessionId)
		?.sessionPath;
}

function plainAndArchived(path: string): [string, string] {
	return path.endsWith(".zst") ? [path.slice(0, -".zst".length), path] : [path, `${path}.zst`];
}

/** The source file name, or a new timestamped one when that name (or its archived twin) is taken here. */
function targetPathFor(file: MovedFile): string {
	const dir = sessionDirFor(file.metadata.cwd);
	const named = join(dir, basename(file.sourcePath));
	if (!plainAndArchived(named).some((path) => existsSync(path))) return named;
	const stamp = new Date().toISOString().replace(/[:.]/g, "-");
	return join(dir, `${stamp}_${file.metadata.id}.jsonl${file.sourcePath.endsWith(".zst") ? ".zst" : ""}`);
}

/**
 * A session moving back to a machine that archived it when it left: the archived copies of its transcripts are
 * replaced, since the arriving ones carry all of their history.
 */
function removeArchivedCopies(files: ReceivingFile[]): void {
	const ids = new Set(files.map((file) => file.metadata.id));
	const arriving = new Set(files.map((file) => file.targetPath));
	const stale = listArchivedSessionMetadata(getControlDbPath())
		.filter((entry) => ids.has(entry.id) && !arriving.has(entry.sessionPath))
		.map((entry) => entry.sessionPath);
	for (const path of stale) for (const alias of plainAndArchived(path)) rmSync(alias, { force: true });
	removeDeletedSessionsControlData(getControlDbPath(), stale);
}

/** Maps a source transcript path, plain or archived, to where it lands here. */
function mapSourcePath(files: ReceivingFile[], path: string | undefined): string | undefined {
	if (!path) return undefined;
	const aliases = plainAndArchived(path);
	return files.find((file) => plainAndArchived(file.sourcePath).some((alias) => aliases.includes(alias)))?.targetPath;
}

/** Points a received sub-agent transcript's header `parentSession` at the parent's path on this machine. */
function rewriteParentSession(file: ReceivingFile, files: ReceivingFile[]): void {
	const archived = file.sourcePath.endsWith(".zst");
	const raw = readFileSync(file.tempPath);
	const text = (archived ? zstdDecompressSync(raw) : raw).toString("utf8");
	const end = text.indexOf("\n");
	const header = JSON.parse(end < 0 ? text : text.slice(0, end)) as Record<string, unknown>;
	const parent = mapSourcePath(files, typeof header.parentSession === "string" ? header.parentSession : undefined);
	if (!parent || parent === header.parentSession) return;
	const rewritten = Buffer.from(
		`${JSON.stringify({ ...header, parentSession: parent })}${end < 0 ? "" : text.slice(end)}`,
	);
	writeFileSync(file.tempPath, archived ? zstdCompressSync(rewritten) : rewritten);
}

function registerFile(file: ReceivingFile, files: ReceivingFile[]): void {
	const { metadata } = file;
	const controlDbPath = getControlDbPath();
	writeSessionMetadata(controlDbPath, {
		sessionPath: file.targetPath,
		id: metadata.id,
		cwd: metadata.cwd,
		name: metadata.name,
		parentSessionPath: mapSourcePath(files, metadata.parentSessionPath) ?? metadata.parentSessionPath,
		archivedAt: metadata.archivedAt,
		isSubagent: metadata.isSubagent,
		subagentName: metadata.subagentName,
		modelProvider: metadata.modelProvider,
		modelId: metadata.modelId,
		thinkingLevel: metadata.thinkingLevel,
		createdAt: metadata.createdAt,
		modifiedAt: metadata.modifiedAt,
		messageCount: metadata.messageCount,
		firstMessage: metadata.firstMessage,
	});
	if (metadata.goalJson) writeSessionGoal(controlDbPath, file.targetPath, metadata.goalJson);
}

function discard(files: ReceivingFile[]): void {
	for (const file of files) rmSync(file.tempPath, { force: true });
}

function isMovedFile(value: unknown): value is MovedFile {
	const file = value as MovedFile | undefined;
	return (
		typeof file?.sourcePath === "string" &&
		Number.isSafeInteger(file.size) &&
		file.size >= 0 &&
		typeof file.metadata?.id === "string" &&
		typeof file.metadata.cwd === "string"
	);
}

function parseFolderPlan(value: unknown): FolderPlan | undefined {
	const plan = value as Record<string, unknown> | undefined;
	const text = (key: string) => typeof plan?.[key] === "string" && !String(plan[key]).startsWith("-");
	if (plan?.action === "create" || plan?.action === "existing") return { action: plan.action };
	if (plan?.action === "clone" && text("origin") && text("branch") && text("repoPath")) return plan as FolderPlan;
	if (plan?.action === "worktree" && text("origin") && text("branch") && text("repoPath") && text("worktreePath"))
		return plan as FolderPlan;
	return undefined;
}

function probe({ frame, respond }: CommandContext): void {
	if (typeof frame.sessionId !== "string" || typeof frame.cwd !== "string")
		throw new MoveError("invalid_request", "sessionId and cwd are required");
	respond({
		cwdExists: isDirectory(targetFolder(frame.cwd)),
		existingSession: existingSessionPath(frame.sessionId) ?? null,
	});
}

async function prepareCwd({ frame, respond }: CommandContext): Promise<void> {
	const plan = parseFolderPlan(frame.plan);
	if (typeof frame.cwd !== "string" || !plan)
		throw new MoveError("invalid_request", "cwd and a folder plan are required");
	respond({ message: await prepareFolder(frame.cwd, plan) });
}

function begin({ frame, respond }: CommandContext): void {
	const files = frame.files;
	const main: unknown = Array.isArray(files) ? files[0] : undefined;
	if (!Array.isArray(files) || !isMovedFile(main) || !files.every(isMovedFile))
		throw new MoveError("invalid_request", "files must list the session's transcripts, the main one first");
	const existing = existingSessionPath(main.metadata.id);
	if (existing) throw new MoveError("already_exists", `The session is already on this machine: ${existing}`);
	const transferId = randomUUID();
	const receiving = files.map((file): ReceivingFile => {
		const targetPath = targetPathFor(file);
		return { ...file, targetPath, tempPath: `${targetPath}.move-temp-${transferId}`, written: 0 };
	});
	try {
		for (const file of receiving) writeFileSync(file.tempPath, "", { flag: "wx", mode: 0o600 });
	} catch (error) {
		discard(receiving);
		throw error;
	}
	transfers.set(transferId, receiving);
	respond({ transferId, paths: receiving.map((file) => file.targetPath) });
}

function receivingTransfer(frame: Record<string, unknown>): ReceivingFile[] {
	const files = transfers.get(String(frame.transferId));
	if (!files) throw new MoveError("not_found", "No transfer with this transferId is open here");
	return files;
}

function chunk({ frame, respond }: CommandContext): void {
	const file = receivingTransfer(frame)[Number(frame.index)];
	if (!file || typeof frame.data !== "string") throw new MoveError("invalid_request", "index and data are required");
	if (frame.offset !== file.written)
		throw new MoveError("invalid_request", `Expected offset ${file.written}, got ${String(frame.offset)}`);
	const bytes = Buffer.from(frame.data, "base64");
	if (file.written + bytes.length > file.size)
		throw new MoveError("invalid_request", "The chunk exceeds the file size");
	appendFileSync(file.tempPath, bytes);
	file.written += bytes.length;
	respond({ written: file.written });
}

/** Puts every received transcript in place and registers it in this machine's control database. */
function commit({ frame, respond }: CommandContext): void {
	const files = receivingTransfer(frame);
	transfers.delete(String(frame.transferId));
	try {
		const incomplete = files.find((file) => file.written !== file.size);
		if (incomplete)
			throw new MoveError(
				"incomplete",
				`Received ${incomplete.written} of ${incomplete.size} bytes of ${incomplete.sourcePath}`,
			);
		for (const file of files) rewriteParentSession(file, files);
		for (const file of files) renameSync(file.tempPath, file.targetPath);
	} catch (error) {
		discard(files);
		throw error;
	}
	removeArchivedCopies(files);
	for (const file of files) registerFile(file, files);
	respond({ sessionPath: files[0]?.targetPath });
}

function abort({ frame, respond }: CommandContext): void {
	const files = transfers.get(String(frame.transferId)) ?? [];
	transfers.delete(String(frame.transferId));
	discard(files);
	respond({ aborted: files.length > 0 });
}

const steps: Record<string, (context: CommandContext) => void | Promise<void>> = {
	probe,
	prepare_cwd: prepareCwd,
	begin,
	chunk,
	commit,
	abort,
};

/** The receiving side of `move_session`, sent by the source machine through the hub, one `step` per frame. */
export async function handleMoveSessionReceive(context: CommandContext): Promise<void> {
	const step = Object.hasOwn(steps, String(context.frame.step)) ? steps[String(context.frame.step)] : undefined;
	if (!step) return context.fail("invalid_request", `Unknown move step: ${String(context.frame.step)}`);
	try {
		await step(context);
	} catch (error) {
		if (error instanceof MoveError) return context.fail(error.code, error.message);
		throw error;
	}
}
