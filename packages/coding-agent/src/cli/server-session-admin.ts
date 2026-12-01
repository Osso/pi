import { isResidentSession } from "../core/resident-session.ts";
import { archivePersistedSession, restoreArchivedSession } from "../core/session-archive-storage.ts";
import type { SessionMetadata } from "../core/session-control-db/types.ts";
import {
	getControlDbPath,
	listResumeSessionMetadata,
	listSessionHealth,
	retainControlDbConnection,
	writeSessionName,
} from "../core/session-control-db.ts";
import type { CommandContext, ServerSessionSummary, Worker } from "./server-command.ts";
import { listVisibleSessionIdsAmong, rpcCommand, sessionSummaries } from "./server-worker.ts";

/** `list_archived_sessions` returns at most this many sessions. */
const ARCHIVED_SESSIONS_LIMIT = 500;

/** Renames a session as the `pi -r` selector does; `name` absent or empty clears it. A server worker renames its own session. */
export async function handleRenameSession({
	frame,
	workers,
	publishUpdates,
	respond,
	fail,
}: CommandContext): Promise<void> {
	if (frame.name !== undefined && typeof frame.name !== "string")
		return fail("invalid_request", "name must be a string");
	const name = typeof frame.name === "string" && frame.name.trim() ? frame.name.trim() : undefined;
	const session = sessionSummaries(workers).find((entry) => entry.sessionId === frame.sessionId);
	if (!session?.sessionPath) return fail("not_found", "Session is not in the session directory");
	const worker = workers.get(session.sessionId);
	if (worker) {
		const command = name ? { type: "set_session_name", name } : { type: "clear_session_name" };
		const response = await rpcCommand(worker, command);
		if (!response.success) return fail("rename_failed", String(response.error ?? "the worker refused the name"));
	} else if (session.status !== "ended") {
		return fail("running", "The session runs in a terminal: rename it there");
	} else {
		writeSessionName(getControlDbPath(), session.sessionPath, name);
	}
	publishUpdates();
	return respond({ sessionId: session.sessionId, name: name ?? null });
}

/** Archives an ended session as `pi -r` does: its transcript is compressed and leaves the session list. */
export async function handleArchiveSession({
	frame,
	workers,
	publishUpdates,
	respond,
	fail,
}: CommandContext): Promise<void> {
	const session = sessionSummaries(workers).find((entry) => entry.sessionId === frame.sessionId);
	if (!session?.sessionPath) return fail("not_found", "Session is not in the session directory");
	if (session.status !== "ended") return fail("running", "Stop the session before archiving it");
	try {
		archivePersistedSession(getControlDbPath(), session.sessionPath);
	} catch (error) {
		return fail("archive_failed", error instanceof Error ? error.message : String(error));
	}
	publishUpdates();
	return respond({ sessionId: session.sessionId });
}

/**
 * The archived main sessions `pi -r` offers under Archived (with messages, not a sub-agent or resident), newest
 * first, one per session ID. A session ID that `list_sessions` lists (an archived copy left by a move) is left out:
 * restoring that copy would list the ID twice.
 */
function archivedSessions(controlDbPath: string, workers: Map<string, Worker>): SessionMetadata[] {
	const candidates = listResumeSessionMetadata(controlDbPath, { archived: true }).filter(
		(session) => session.messageCount !== 0 && !isResidentSession({ id: session.id, path: session.sessionPath }),
	);
	const seen = listVisibleSessionIdsAmong(controlDbPath, workers, new Set(candidates.map((session) => session.id)));
	return candidates.filter((session) => {
		if (seen.has(session.id)) return false;
		seen.add(session.id);
		return true;
	});
}

function listArchivedSessionSummaries(controlDbPath: string, workers: Map<string, Worker>): ServerSessionSummary[] {
	const health = new Map(listSessionHealth(controlDbPath).map((record) => [record.sessionId, record] as const));
	return archivedSessions(controlDbPath, workers)
		.slice(0, ARCHIVED_SESSIONS_LIMIT)
		.map((session): ServerSessionSummary => {
			const record = health.get(session.id);
			return {
				...(session.firstMessage ? { firstMessage: session.firstMessage } : {}),
				sessionId: session.id,
				name: session.name ?? null,
				cwd: session.cwd || null,
				status: "ended",
				checkStatus: record?.checkStatus ?? "never",
				eligibleToReceive: false,
				agentGeneration: record?.agentGeneration ?? 0,
				lastActiveAt: record?.lastActiveAt ?? session.modifiedAt,
				owner: "external",
				attachment: "none",
				sessionPath: session.sessionPath,
			};
		});
}

/** Lists archived sessions as `list_sessions` entries: ended, with no attachment. */
export async function handleListArchivedSessions({ workers, respond }: CommandContext): Promise<void> {
	const controlDbPath = getControlDbPath();
	const release = retainControlDbConnection(controlDbPath);
	try {
		return respond({ sessions: listArchivedSessionSummaries(controlDbPath, workers) });
	} finally {
		release();
	}
}

/** Restores an archived session as `pi -r` does: it returns to `list_sessions`, ended, and resumes with `start_session`. */
export async function handleUnarchiveSession({
	frame,
	workers,
	publishUpdates,
	respond,
	fail,
}: CommandContext): Promise<void> {
	if (typeof frame.sessionId !== "string") return fail("invalid_request", "sessionId must be a string");
	const controlDbPath = getControlDbPath();
	const archived = archivedSessions(controlDbPath, workers).find((session) => session.id === frame.sessionId);
	if (!archived) return fail("not_found", "No archived session has this ID");
	try {
		restoreArchivedSession(controlDbPath, archived.sessionPath);
	} catch (error) {
		return fail("unarchive_failed", error instanceof Error ? error.message : String(error));
	}
	publishUpdates();
	return respond({ session: sessionSummaries(workers).find((session) => session.sessionId === archived.id) });
}
