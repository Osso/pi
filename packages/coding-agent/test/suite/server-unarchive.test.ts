import { randomUUID } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { fauxAssistantMessage } from "@earendil-works/pi-ai/compat";
import { expect, it } from "vitest";
import { archivePersistedSession } from "../../src/core/session-archive-storage.ts";
import {
	getControlDbPath,
	listDescendantSessionPaths,
	writeSessionMetadata,
} from "../../src/core/session-control-db.ts";
import { type HeadlessPi, withHeadlessPi } from "./headless-pi.ts";
import { type Frame, localHubCommand, type ServerClient, startDaemon, stopDaemon } from "./server-daemon-fixture.ts";

async function waitForSpoke(hub: ServerClient): Promise<void> {
	const deadline = Date.now() + 30_000;
	while (Date.now() < deadline) {
		const machines = ((await hub.request("list_machines")).data as { machines: Frame[] }).machines;
		if (machines.some((machine) => machine.hostId === "spoke-id" && machine.status === "online")) return;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error("Timed out waiting for spoke server");
}

/** Writes an ended session transcript and indexes it, as a session closed in a terminal leaves it. */
function writeEndedSession(
	agent: HeadlessPi,
	firstMessage: string,
	options: { parent?: string; timestamp?: string; sessionId?: string } = {},
): { sessionId: string; sessionPath: string } {
	const sessionId = options.sessionId ?? randomUUID();
	const timestamp = options.timestamp ?? new Date().toISOString();
	const cwd = agent.paths.workspaceDir;
	const header = { type: "session", version: 3, id: sessionId, timestamp, cwd, parentSession: options.parent };
	const user = {
		type: "message",
		id: "e1",
		parentId: null,
		timestamp,
		message: { role: "user", content: [{ type: "text", text: firstMessage }], timestamp: Date.now() },
	};
	// Answered by a model the headless worker has, so resuming the session restores it.
	const message = {
		...fauxAssistantMessage("Done."),
		api: "headless-faux",
		provider: "headless-faux",
		model: "headless-faux-1",
	};
	const assistant = { type: "message", id: "e2", parentId: "e1", timestamp, message };
	const entries = firstMessage ? [header, user, assistant] : [header];
	const text = `${entries.map((entry) => JSON.stringify(entry)).join("\n")}\n`;
	// A sub-agent transcript is compressed, as a finished sub-agent leaves it.
	const name = `${timestamp.replace(/[:.]/g, "-")}_${sessionId}.jsonl${options.parent ? ".zst" : ""}`;
	const sessionPath = join(agent.paths.sessionDir, name);
	writeFileSync(sessionPath, options.parent ? zstdCompressSync(Buffer.from(text)) : text);
	writeSessionMetadata(getControlDbPath(agent.paths.agentDir), {
		sessionPath,
		id: sessionId,
		cwd,
		parentSessionPath: options.parent,
		isSubagent: options.parent !== undefined,
		subagentName: options.parent ? "helper" : undefined,
		createdAt: timestamp,
		modifiedAt: timestamp,
		messageCount: entries.length - 1,
		firstMessage,
	});
	return { sessionId, sessionPath };
}

it("archives a spoke session through the hub, lists it as archived, restores it, and resumes it", async () => {
	await withHeadlessPi(async (hubAgent) => {
		await withHeadlessPi(async (spokeAgent) => {
			const hubDaemon = await startDaemon(hubAgent, null, { hostId: "hub-id", hub: "hub-id" });
			const spokeDaemon = await startDaemon(spokeAgent, null, {
				hostId: "spoke-id",
				hub: "hub-id",
				hubCommand: localHubCommand(hubDaemon.runtimeDir),
			});
			const hub = hubDaemon.client;
			const listOn = async (type: string) => {
				const response = await hub.request(type, { hostId: "spoke-id" });
				if (response.success !== true) throw new Error(JSON.stringify(response.error));
				return (response.data as { sessions: Frame[] }).sessions;
			};
			const ids = (sessions: Frame[]) => sessions.map((session) => session.sessionId);
			try {
				await waitForSpoke(hub);
				const main = writeEndedSession(spokeAgent, "fix the footer");
				const child = writeEndedSession(spokeAgent, "child task", { parent: main.sessionPath });
				const older = writeEndedSession(spokeAgent, "older work", { timestamp: "2026-01-01T00:00:00.000Z" });
				// Subscribes this client to every machine's session updates.
				await hub.request("list_sessions");

				for (const sessionId of [older.sessionId, main.sessionId]) {
					expect(await hub.request("archive_session", { hostId: "spoke-id", sessionId })).toMatchObject({
						success: true,
					});
				}
				const removed = await hub.waitForEvent(
					(event) => event.type === "session_removed" && event.sessionId === main.sessionId,
				);
				expect(existsSync(`${main.sessionPath}.zst`)).toBe(true);
				expect(ids(await listOn("list_sessions"))).not.toContain(main.sessionId);
				const archived = await listOn("list_archived_sessions");
				// Sub-agents are not listed; the newest first.
				expect(ids(archived)).toEqual([main.sessionId, older.sessionId]);
				expect(archived[0]).toMatchObject({
					sessionId: main.sessionId,
					name: null,
					firstMessage: "fix the footer",
					cwd: spokeAgent.paths.workspaceDir,
					status: "ended",
					owner: "external",
					attachment: "none",
					sessionPath: `${main.sessionPath}.zst`,
				});
				expect(await hub.request("list_archived_sessions")).toMatchObject({
					success: true,
					data: { sessions: [] },
				});

				const restored = await hub.request("unarchive_session", { hostId: "spoke-id", sessionId: main.sessionId });
				expect(restored).toMatchObject({
					success: true,
					data: { session: { sessionId: main.sessionId, status: "ended", sessionPath: main.sessionPath } },
				});
				await hub.waitForEvent(
					(event) =>
						event.type === "session_updated" &&
						(event.session as Frame).sessionId === main.sessionId &&
						Number(event.revision) > Number(removed.revision),
				);
				expect(existsSync(main.sessionPath)).toBe(true);
				expect(existsSync(`${main.sessionPath}.zst`)).toBe(false);
				expect(listDescendantSessionPaths(getControlDbPath(spokeAgent.paths.agentDir), main.sessionPath)).toEqual([
					child.sessionPath,
				]);
				expect(existsSync(child.sessionPath)).toBe(true);
				expect(ids(await listOn("list_sessions"))).toContain(main.sessionId);
				expect(ids(await listOn("list_archived_sessions"))).toEqual([older.sessionId]);
				expect(
					await hub.request("unarchive_session", { hostId: "spoke-id", sessionId: main.sessionId }),
				).toMatchObject({ success: false, error: { code: "not_found" } });

				const resumed = await hub.request("start_session", {
					hostId: "spoke-id",
					cwd: spokeAgent.paths.workspaceDir,
					resumeSessionId: main.sessionId,
				});
				expect(resumed).toMatchObject({
					success: true,
					data: { session: { sessionId: main.sessionId, status: "running", owner: "server" } },
				});
				const attached = await hub.request("attach_session", {
					hostId: "spoke-id",
					sessionId: main.sessionId,
					mode: "observe",
				});
				const snapshot = (attached.data as { snapshot: Frame }).snapshot;
				expect(JSON.stringify(snapshot.get_messages)).toContain("fix the footer");
			} finally {
				hub.close();
				spokeDaemon.client.close();
				await stopDaemon(spokeDaemon.daemon, spokeDaemon.runtimeDir);
				await stopDaemon(hubDaemon.daemon, hubDaemon.runtimeDir);
			}
		});
	});
}, 120_000);

it("hides an archived copy only when the active copy is visible and lists the newest archive once", async () => {
	await withHeadlessPi(async (agent) => {
		const { daemon, client, runtimeDir } = await startDaemon(agent, null);
		try {
			const controlDbPath = getControlDbPath(agent.paths.agentDir);
			const visible = writeEndedSession(agent, "visible active copy");
			const empty = writeEndedSession(agent, "");
			const archiveCopy = (sessionId: string, firstMessage: string, timestamp: string) => {
				const { sessionPath } = writeEndedSession(agent, firstMessage, { sessionId, timestamp });
				return archivePersistedSession(controlDbPath, sessionPath);
			};
			archiveCopy(visible.sessionId, "hidden archive", "2026-01-03T00:00:00.000Z");
			const newest = archiveCopy(empty.sessionId, "newer archive", "2026-01-02T00:00:00.000Z");
			archiveCopy(empty.sessionId, "older archive", "2026-01-01T00:00:00.000Z");

			const active = await client.request("list_sessions");
			expect(active.success).toBe(true);
			const activeCopies = (active.data as { sessions: Frame[] }).sessions.filter(
				(session) => session.sessionId === visible.sessionId || session.sessionId === empty.sessionId,
			);
			expect(activeCopies).toMatchObject([{ sessionId: visible.sessionId, sessionPath: visible.sessionPath }]);
			expect(await client.request("list_archived_sessions")).toMatchObject({
				success: true,
				data: { sessions: [{ sessionId: empty.sessionId, firstMessage: "newer archive", sessionPath: newest }] },
			});
			expect(await client.request("unarchive_session", { sessionId: visible.sessionId })).toMatchObject({
				success: false,
				error: { code: "not_found" },
			});
		} finally {
			client.close();
			await stopDaemon(daemon, runtimeDir);
		}
	});
}, 120_000);
