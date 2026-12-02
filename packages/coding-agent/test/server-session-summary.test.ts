import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Worker } from "../src/cli/server-command.ts";
import { sessionSummaries, sessionSummaryForId } from "../src/cli/server-worker.ts";
import {
	getControlDbPath,
	readRuntimeMailboxListener,
	readSessionHealth,
	registerRuntimeMailboxListener,
	type WritableSessionMetadata,
	withControlDb,
	writeSessionHealth,
	writeSessionMetadata,
} from "../src/core/session-control-db.ts";
import { emptySessionHealth } from "../src/core/session-health.ts";

const start = "2026-01-01T00:00:00.000Z";
const workers = new Map<string, Worker>();

describe("exact server session summary", () => {
	let tempDir: string;
	let controlDbPath: string;

	beforeEach(() => {
		tempDir = mkdtempSync(join(tmpdir(), "pi-server-summary-"));
		vi.stubEnv("PI_CODING_AGENT_DIR", tempDir);
		vi.stubEnv("PI_CODING_AGENT_STATE_DIR", tempDir);
		vi.useFakeTimers();
		vi.setSystemTime(new Date(start));
		controlDbPath = getControlDbPath();
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
		rmSync(tempDir, { force: true, recursive: true });
	});

	function writeSession(id: string, overrides: Partial<WritableSessionMetadata> = {}): void {
		writeSessionMetadata(controlDbPath, {
			id,
			sessionPath: join(tempDir, `${id}.jsonl`),
			cwd: tempDir,
			createdAt: start,
			modifiedAt: start,
			messageCount: 1,
			firstMessage: "first prompt",
			modelProvider: "provider",
			modelId: "model",
			...overrides,
		});
	}

	it("keeps duplicate-path directory and resume selections and matches only the exact ID", () => {
		writeSession("target", { sessionPath: "/sessions/a.jsonl", firstMessage: "oldest prompt", modelId: "oldest" });
		writeSession("target", { sessionPath: "/sessions/z.jsonl", name: "Newest", modelId: "newest" });
		writeSession("target", { sessionPath: "/sessions/zz.jsonl", archivedAt: start });
		writeSession("target-extra", { name: "Prefix collision" });

		const summary = sessionSummaryForId(workers, "target");
		expect(summary).toMatchObject({
			sessionId: "target",
			sessionPath: "/sessions/z.jsonl",
			name: "Newest",
			model: "provider/oldest",
			firstMessage: "oldest prompt",
			status: "ended",
		});
		expect(summary).toEqual(sessionSummaries(workers).find((session) => session.sessionId === "target"));
		expect(sessionSummaryForId(workers, "tar")).toBeUndefined();
	});

	it("includes non-resumable active rows without their resume metadata and excludes archived-only IDs", () => {
		writeSession("child", { isSubagent: true });
		writeSession("empty", { messageCount: 0 });
		writeSession("resident", { sessionPath: "/supervisor-sessions/resident.jsonl" });
		writeSession("supervisor");
		writeSession("archived", { archivedAt: start });
		for (const id of ["child", "empty", "resident", "supervisor"]) {
			const summary = sessionSummaryForId(workers, id);
			expect(summary).toMatchObject({ sessionId: id, status: "ended" });
			expect(summary).not.toHaveProperty("model");
			expect(summary).not.toHaveProperty("firstMessage");
		}
		expect(sessionSummaryForId(workers, "archived")).toBeUndefined();
		expect(sessionSummaries(workers)).toEqual([]);
	});

	it("uses the newest directory path even when only an older duplicate is resumable", () => {
		writeSession("mixed", { sessionPath: "/sessions/a.jsonl", modelId: "main", firstMessage: "main prompt" });
		writeSession("mixed", { sessionPath: "/sessions/z.jsonl", isSubagent: true, modelId: "child" });
		expect(sessionSummaryForId(workers, "mixed")).toMatchObject({
			sessionPath: "/sessions/z.jsonl",
			model: "provider/main",
			firstMessage: "main prompt",
		});
	});

	it("synchronizes the target heartbeat but leaves unrelated historical health untouched", () => {
		writeSession("target");
		writeSession("unrelated");
		registerRuntimeMailboxListener(controlDbPath, { sessionId: "target", agentId: null }, process.pid);
		const unrelatedHealth = {
			...emptySessionHealth("unrelated", start),
			pid: process.pid,
			agentGeneration: 1,
			checkedGeneration: 1,
			checkStatus: "ok" as const,
			lastActiveAt: start,
		};
		writeSessionHealth(controlDbPath, unrelatedHealth);

		expect(sessionSummaryForId(workers, "target")).toMatchObject({
			status: "running",
			checkStatus: "ok",
			eligibleToReceive: true,
			agentGeneration: 1,
			attachment: "terminal",
		});
		expect(readSessionHealth(controlDbPath, "unrelated")).toEqual(unrelatedHealth);
		vi.setSystemTime(new Date("2026-01-01T00:11:00.000Z"));
		const stale = sessionSummaryForId(workers, "target");
		expect(stale).toMatchObject({
			status: "ended",
			checkStatus: "timeout",
			eligibleToReceive: false,
			agentGeneration: 1,
		});
		expect(readRuntimeMailboxListener(controlDbPath, { sessionId: "target", agentId: null })?.pid).toBe(process.pid);
		expect(readSessionHealth(controlDbPath, "unrelated")).toEqual(unrelatedHealth);
		expect(stale).toEqual(sessionSummaries(workers).find((session) => session.sessionId === "target"));
		expect(readSessionHealth(controlDbPath, "unrelated")).toMatchObject({ pid: null, checkStatus: "dead" });
	});

	it("retires dead target bindings and does not confuse sub-agent listeners with main bindings", () => {
		writeSession("dead");
		writeSession("child", { isSubagent: true });
		registerRuntimeMailboxListener(controlDbPath, { sessionId: "child", agentId: "agent-1" }, process.pid);
		const missingPid = 2_147_483_647;
		registerRuntimeMailboxListener(controlDbPath, { sessionId: "dead", agentId: null }, missingPid);
		expect(sessionSummaryForId(workers, "child")).toMatchObject({
			status: "ended",
			checkStatus: "never",
			eligibleToReceive: false,
		});
		expect(sessionSummaryForId(workers, "dead")).toMatchObject({
			status: "ended",
			checkStatus: "dead",
			eligibleToReceive: false,
		});
		expect(readRuntimeMailboxListener(controlDbPath, { sessionId: "dead", agentId: null })).toBeUndefined();
		expect(readRuntimeMailboxListener(controlDbPath, { sessionId: "child", agentId: "agent-1" })?.pid).toBe(
			process.pid,
		);
	});

	it("retires a superseded same-PID binding without letting PID existence revive it", () => {
		writeSession("older");
		writeSession("current");
		registerRuntimeMailboxListener(controlDbPath, { sessionId: "current", agentId: null }, process.pid);
		// Model a historical duplicate from before registration retired superseded bindings.
		withControlDb(controlDbPath, (db) => {
			db.prepare(`INSERT INTO runtime_mailbox_listeners (recipient_session_id, recipient_agent_id_key, pid, updated_at)
				VALUES (?, '', ?, ?)`).run("older", process.pid, "2025-12-31T23:59:00.000Z");
		});
		writeSessionHealth(controlDbPath, {
			...emptySessionHealth("older", start),
			pid: process.pid,
			agentGeneration: 1,
			checkedGeneration: 1,
			checkStatus: "ok",
			lastActiveAt: start,
		});

		expect(sessionSummaryForId(workers, "older")).toMatchObject({
			status: "ended",
			checkStatus: "dead",
			eligibleToReceive: false,
		});
		expect(readRuntimeMailboxListener(controlDbPath, { sessionId: "older", agentId: null })).toBeUndefined();
		expect(sessionSummaryForId(workers, "current")).toMatchObject({
			status: "running",
			checkStatus: "ok",
			eligibleToReceive: true,
		});
	});
});
