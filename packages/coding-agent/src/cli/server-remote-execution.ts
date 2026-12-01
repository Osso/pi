import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { getAgentDir } from "../config.ts";
import { errorMessage, serverHostId } from "./server-wire.ts";

const ALLOW_LIST_FILE = "remote-execution-allow.json";
export const REMOTE_EXECUTION_REQUESTER_ENV = "PI_SERVER_REMOTE_EXECUTION_REQUESTER";

export type RemoteExecutionRequester = { hostId: string; sessionId: string };

function isNonEmptyId(value: unknown): value is string {
	return typeof value === "string" && value.trim() !== "";
}

export function isRemoteExecutionRequester(value: unknown): value is RemoteExecutionRequester {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const { hostId, sessionId } = value as Record<string, unknown>;
	return isNonEmptyId(hostId) && isNonEmptyId(sessionId);
}

/** The inherited requester of a remote worker, retained when the worker restarts. */
export function readInheritedRemoteExecutionRequester(): RemoteExecutionRequester | undefined {
	const encoded = process.env[REMOTE_EXECUTION_REQUESTER_ENV];
	if (encoded === undefined) return undefined;
	const requester: unknown = JSON.parse(encoded);
	if (!isRemoteExecutionRequester(requester)) throw new Error(`Invalid ${REMOTE_EXECUTION_REQUESTER_ENV}`);
	return requester;
}

function parseAllowList(text: string): RemoteExecutionRequester[] {
	const value = JSON.parse(text) as { sessions?: unknown } | null;
	const sessions = value?.sessions;
	if (!Array.isArray(sessions) || !sessions.every(isRemoteExecutionRequester)) {
		throw new Error("expected { sessions: [{ hostId, sessionId }] } with non-empty string IDs");
	}
	return sessions;
}

async function readAllowList(path: string): Promise<RemoteExecutionRequester[]> {
	let text: string;
	try {
		text = await readFile(path, "utf8");
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
		throw error;
	}
	return parseAllowList(text);
}

/** Reads local policy for each new remote worker and returns the refusal message, if any. */
export async function readRemoteExecutionRefusal(
	requester: RemoteExecutionRequester | undefined,
): Promise<string | undefined> {
	const path = join(getAgentDir(), ALLOW_LIST_FILE);
	const refusal = `${serverHostId()} refuses remote tools and sub-agents (server.allowRemoteExecution is false)`;
	try {
		const sessions = await readAllowList(path);
		const listed =
			requester &&
			sessions.some(({ hostId, sessionId }) => hostId === requester.hostId && sessionId === requester.sessionId);
		if (listed) return;
	} catch (error) {
		const message = `${refusal}: cannot read remote execution allow list ${path}: ${errorMessage(error)}`;
		console.error(`pi server: ${message}`);
		return message;
	}
	return `${refusal}: requester is not in the remote execution allow list (${ALLOW_LIST_FILE})`;
}
