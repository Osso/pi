import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { getAgentDir } from "../config.ts";

/**
 * Remote execution grants. A machine with `server.allowRemoteExecution: false` (the grantor) can let one session on
 * another machine (the grantee) run tools and sub-agents on it. The grantor keeps only the SHA-256 of the token; the
 * grantee's machine keeps the token for that session and sends it with its `start_session` requests to the grantor.
 */

type Grantee = { hostId: string; sessionId: string };
type IssuedGrant = Grantee & { createdAt: string };

const SESSION_ID = /^[A-Za-z0-9._-]+$/;

function hashToken(token: string): string {
	return createHash("sha256").update(token).digest("hex");
}

/** One file per issued grant, named by the token's hash, so concurrent issue and revoke never rewrite each other. */
function issuedGrantsDir(agentDir: string): string {
	return join(agentDir, "remote-grants-issued");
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
export function issueRemoteGrant(grantee: Grantee, agentDir = getAgentDir()): string {
	const token = randomBytes(32).toString("base64url");
	const grant = { ...grantee, createdAt: new Date().toISOString() };
	writePrivateJson(join(issuedGrantsDir(agentDir), `${hashToken(token)}.json`), grant);
	return token;
}

/** On the grantor: lists issued grants without their hashes. */
export function listIssuedRemoteGrants(agentDir = getAgentDir()): IssuedGrant[] {
	const dir = issuedGrantsDir(agentDir);
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((name) => name.endsWith(".json"))
		.map((name) => JSON.parse(readFileSync(join(dir, name), "utf8")) as IssuedGrant);
}

/** On the grantor: rolls back only the token whose delivery failed. */
export function revokeRemoteGrantToken(token: string, agentDir = getAgentDir()): void {
	rmSync(join(issuedGrantsDir(agentDir), `${hashToken(token)}.json`), { force: true });
}

/** On the grantor: drops every grant issued to the grantee session. */
export function revokeRemoteGrants(grantee: Grantee, agentDir = getAgentDir()): void {
	const dir = issuedGrantsDir(agentDir);
	if (!existsSync(dir)) return;
	for (const name of readdirSync(dir)) {
		if (!name.endsWith(".json")) continue;
		const path = join(dir, name);
		const grant = readJson<string>(path);
		if (grant.hostId === grantee.hostId && grant.sessionId === grantee.sessionId) rmSync(path, { force: true });
	}
}

/** On the grantor: the hash of a valid token, for checking later calls without keeping the token. */
export function findIssuedRemoteGrantHash(token: unknown): string | undefined {
	if (typeof token !== "string" || !token) return undefined;
	const hash = hashToken(token);
	return isIssuedRemoteGrantHash(hash) ? hash : undefined;
}

/** On the grantor: whether the grant with this token hash is issued and not revoked. */
export function isIssuedRemoteGrantHash(hash: string, agentDir = getAgentDir()): boolean {
	return existsSync(join(issuedGrantsDir(agentDir), `${hash}.json`));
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
