import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type CreateAgentSessionRuntimeFactory, createAgentSessionRuntime } from "../src/core/agent-session-runtime.ts";
import { getMissingSessionCwdIssue, MissingSessionCwdError, reopenSessionWithCwd } from "../src/core/session-cwd.ts";
import { SessionManager } from "../src/core/session-manager.ts";

function createTempDir(name: string): string {
	const dir = join(tmpdir(), `${name}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
	mkdirSync(dir, { recursive: true });
	return dir;
}

function writeSessionFile(path: string, cwd: string): void {
	writeFileSync(
		path,
		`${JSON.stringify({
			type: "session",
			version: 3,
			id: "session-id",
			timestamp: new Date().toISOString(),
			cwd,
		})}\n`,
	);
}

describe("session cwd handling", () => {
	const cleanupPaths: string[] = [];

	afterEach(() => {
		for (const path of cleanupPaths.splice(0)) {
			rmSync(path, { recursive: true, force: true });
		}
	});

	it("detects missing session cwd from persisted sessions", () => {
		const fallbackCwd = createTempDir("pi-session-cwd-fallback");
		const missingCwd = join(fallbackCwd, "does-not-exist");
		const sessionDir = createTempDir("pi-session-cwd-session-dir");
		const sessionFile = join(sessionDir, "session.jsonl");
		cleanupPaths.push(fallbackCwd, sessionDir);
		writeSessionFile(sessionFile, missingCwd);

		const sessionManager = SessionManager.open(sessionFile);
		const issue = getMissingSessionCwdIssue(sessionManager, fallbackCwd);
		expect(issue).toEqual({
			sessionFile: sessionManager.getSessionFile(),
			sessionCwd: missingCwd,
			fallbackCwd,
		});
	});

	it("uses the nearest existing parent when the current cwd was deleted", () => {
		const fallbackParent = createTempDir("pi-session-cwd-deleted-fallback");
		const deletedCwd = join(fallbackParent, "deleted-worktree");
		const sessionDir = createTempDir("pi-session-cwd-deleted-session-dir");
		const sessionFile = join(sessionDir, "session.jsonl");
		mkdirSync(deletedCwd);
		cleanupPaths.push(fallbackParent, sessionDir);
		writeSessionFile(sessionFile, deletedCwd);
		rmSync(deletedCwd, { recursive: true });

		const sessionManager = SessionManager.open(sessionFile);
		const issue = getMissingSessionCwdIssue(sessionManager, deletedCwd);
		expect(issue?.fallbackCwd).toBe(fallbackParent);
	});

	it("supports overriding the effective cwd when opening a session", () => {
		const fallbackCwd = createTempDir("pi-session-cwd-override");
		const missingCwd = join(fallbackCwd, "does-not-exist");
		const sessionDir = createTempDir("pi-session-cwd-override-session-dir");
		const sessionFile = join(sessionDir, "session.jsonl");
		cleanupPaths.push(fallbackCwd, sessionDir);
		writeSessionFile(sessionFile, missingCwd);

		const sessionManager = SessionManager.open(sessionFile, undefined, fallbackCwd);
		expect(sessionManager.getCwd()).toBe(fallbackCwd);
		expect(getMissingSessionCwdIssue(sessionManager, fallbackCwd)).toBeUndefined();
	});

	it("preserves the selected cwd when reopening with persisted metadata", () => {
		const root = createTempDir("pi-session-cwd-reopen");
		const selectedCwd = join(root, "selected");
		const metadataCwd = join(root, "metadata");
		const sessionDir = createTempDir("pi-session-cwd-reopen-session-dir");
		const sessionFile = join(sessionDir, "session.jsonl");
		const controlDbPath = join(root, "control.sqlite");
		mkdirSync(selectedCwd);
		mkdirSync(metadataCwd);
		cleanupPaths.push(root, sessionDir);
		writeSessionFile(sessionFile, join(root, "missing"));

		const originalSession = SessionManager.open(sessionFile);
		originalSession.setMetadataControlDbPath(controlDbPath, { cwdOverride: metadataCwd });

		const reopenedSession = reopenSessionWithCwd(
			{
				sessionFile,
				sessionCwd: join(root, "missing"),
				fallbackCwd: selectedCwd,
			},
			undefined,
			selectedCwd,
			controlDbPath,
		);

		expect(reopenedSession.getCwd()).toBe(selectedCwd);
		expect(reopenedSession.getMetadataControlDbPath()).toBe(controlDbPath);
	});

	it("throws a controlled error before runtime creation when the stored cwd is missing", async () => {
		const fallbackCwd = createTempDir("pi-session-cwd-runtime");
		const missingCwd = join(fallbackCwd, "does-not-exist");
		const sessionDir = createTempDir("pi-session-cwd-runtime-session-dir");
		const sessionFile = join(sessionDir, "session.jsonl");
		cleanupPaths.push(fallbackCwd, sessionDir);
		writeSessionFile(sessionFile, missingCwd);

		const sessionManager = SessionManager.open(sessionFile);
		let createRuntimeCalled = false;
		const createRuntime: CreateAgentSessionRuntimeFactory = async () => {
			createRuntimeCalled = true;
			throw new Error("should not be called");
		};

		await expect(
			createAgentSessionRuntime(createRuntime, {
				cwd: fallbackCwd,
				agentDir: fallbackCwd,
				sessionManager,
			}),
		).rejects.toBeInstanceOf(MissingSessionCwdError);
		expect(createRuntimeCalled).toBe(false);
	});
});
