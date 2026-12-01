import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { getAgentDir } from "../config.ts";

/**
 * Remote execution grants. A machine with `server.allowRemoteExecution: false` (the grantor) can let one session on
 * another machine (the grantee) run tools and sub-agents on it. The grantor keeps only the SHA-256 of the token; the
 * grantee's machine keeps the token for that session and sends it with its `start_session` requests to the grantor.
 */

type IssuedGrant = { hostId: string; sessionId: string; createdAt: string };

const SESSION_ID = /^[A-Za-z0-9._-]+$/;

function hashToken(token: string): string {
	return createHash("sha256").update(token).digest("hex");
}

function issuedGrantsPath(agentDir: string): string {
	return join(agentDir, "remote-grants-issued.json");
}

function heldGrantPath(agentDir: string, sessionId: string): string {
	if (!SESSION_ID.test(sessionId)) throw new Error(`Invalid session ID for a remote grant: ${sessionId}`);
	return join(agentDir, "remote-grants", `${sessionId}.json`);
}

function readJson<T>(path: string): Record<string, T> {
	if (!existsSync(path)) return {};
	return JSON.parse(readFileSync(path, "utf8")) as Record<string, T>;
}

/** Writes the file readable only by this user, replacing it in one rename. */
function writePrivateJson(path: string, value: unknown): void {
	mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	const temporary = `${path}.${process.pid}.tmp`;
	writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
	renameSync(temporary, path);
}

/** On the grantor: mints a token for the grantee session and records only its hash. */
export function issueRemoteGrant(grantee: { hostId: string; sessionId: string }, agentDir = getAgentDir()): string {
	const token = randomBytes(32).toString("base64url");
	const path = issuedGrantsPath(agentDir);
	const issued = readJson<IssuedGrant>(path);
	issued[hashToken(token)] = { ...grantee, createdAt: new Date().toISOString() };
	writePrivateJson(path, issued);
	return token;
}

/** On the grantor: drops every grant issued to the grantee session. */
export function revokeRemoteGrants(grantee: { hostId: string; sessionId: string }, agentDir = getAgentDir()): void {
	const path = issuedGrantsPath(agentDir);
	const issued = readJson<IssuedGrant>(path);
	const kept = Object.fromEntries(
		Object.entries(issued).filter(
			([, grant]) => grant.hostId !== grantee.hostId || grant.sessionId !== grantee.sessionId,
		),
	);
	if (Object.keys(kept).length !== Object.keys(issued).length) writePrivateJson(path, kept);
}

/** On the grantor: whether `token` is a grant this machine issued and has not revoked. */
export function isIssuedRemoteGrant(token: unknown, agentDir = getAgentDir()): boolean {
	if (typeof token !== "string" || !token) return false;
	return Object.hasOwn(readJson<IssuedGrant>(issuedGrantsPath(agentDir)), hashToken(token));
}

/** On the grantee's machine: keeps the token the grantor host issued to this session. */
export function storeHeldRemoteGrant(
	sessionId: string,
	grantorHostId: string,
	token: string,
	agentDir = getAgentDir(),
): void {
	const path = heldGrantPath(agentDir, sessionId);
	writePrivateJson(path, { ...readJson<string>(path), [grantorHostId]: token });
}

/** On the grantee's machine: the token this session holds for `grantorHostId`, if any. */
export function readHeldRemoteGrant(
	sessionId: string,
	grantorHostId: string,
	agentDir = getAgentDir(),
): string | undefined {
	if (!sessionId || !SESSION_ID.test(sessionId)) return undefined;
	return readJson<string>(heldGrantPath(agentDir, sessionId))[grantorHostId];
}

/** On the grantee's machine: gives a sub-agent session the grants its parent session holds. */
export function copyHeldRemoteGrants(fromSessionId: string, toSessionId: string, agentDir = getAgentDir()): void {
	if (!SESSION_ID.test(fromSessionId)) return;
	const held = readJson<string>(heldGrantPath(agentDir, fromSessionId));
	if (Object.keys(held).length > 0) writePrivateJson(heldGrantPath(agentDir, toSessionId), held);
}
