import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/compat";
import { expect, it } from "vitest";
import {
	getControlDbPath,
	listArchivedSessionMetadata,
	listDescendantSessionPaths,
	readSessionMetadata,
	writeSessionMetadata,
} from "../../src/core/session-control-db.ts";
import { type HeadlessPi, withHeadlessPi } from "./headless-pi.ts";
import { type Frame, localHubCommand, type ServerClient, startDaemon, stopDaemon } from "./server-daemon-fixture.ts";

type Pair = { hub: ServerClient; hubAgent: HeadlessPi; spokeAgent: HeadlessPi };

async function waitForSpoke(hub: ServerClient): Promise<void> {
	const deadline = Date.now() + 30_000;
	while (Date.now() < deadline) {
		const machines = ((await hub.request("list_machines")).data as { machines: Frame[] }).machines;
		if (machines.some((machine) => machine.hostId === "spoke-id" && machine.status === "online")) return;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error("Timed out waiting for spoke server");
}

/** A hub and a linked spoke, each with its own agent directory and control database. */
async function withHubAndSpoke(
	run: (pair: Pair) => Promise<void>,
	env: { hub?: Record<string, string>; spoke?: Record<string, string> } = {},
): Promise<void> {
	await withHeadlessPi(async (hubAgent) => {
		await withHeadlessPi(async (spokeAgent) => {
			const hub = await startDaemon(hubAgent, null, { hostId: "hub-id", hub: "hub-id", env: env.hub });
			const spoke = await startDaemon(spokeAgent, null, {
				hostId: "spoke-id",
				hub: "hub-id",
				hubCommand: localHubCommand(hub.runtimeDir),
				env: env.spoke,
			});
			try {
				await waitForSpoke(hub.client);
				await run({ hub: hub.client, hubAgent, spokeAgent });
			} finally {
				hub.client.close();
				spoke.client.close();
				await stopDaemon(spoke.daemon, spoke.runtimeDir);
				await stopDaemon(hub.daemon, hub.runtimeDir);
			}
		});
	});
}

async function listOn(client: ServerClient, hostId: string): Promise<Frame[]> {
	return ((await client.request("list_sessions", { hostId })).data as { sessions: Frame[] }).sessions;
}

function move(client: ServerClient, sessionId: string, fields: Frame = {}): Promise<Frame> {
	return client.request("move_session", { sessionId, toHostId: "spoke-id", ...fields }, 120_000);
}

/** A hub worker that finished one exchange: idle, with a transcript. */
async function idleWorker(pair: Pair, message: string): Promise<{ session: Frame; sessionPath: string }> {
	const started = await pair.hub.request("start_session", { cwd: pair.hubAgent.paths.workspaceDir });
	const session = (started.data as { session: Frame }).session;
	const sessionId = String(session.sessionId);
	const runtimeInstanceId = String(session.runtimeInstanceId);
	await pair.hub.request("attach_session", { sessionId, mode: "control" });
	await pair.hub.request("session_rpc", { sessionId, runtimeInstanceId, command: { type: "prompt", message } });
	const request = await pair.hubAgent.waitForLlmRequest((item) => item.userMessages.includes(message));
	pair.hubAgent.respondToLlmRequest(
		request.id,
		fauxAssistantMessage([{ type: "text", text: "Noted." }, fauxToolCall("end_turn", { reason: "done" })], {
			stopReason: "toolUse",
		}),
	);
	await pair.hub.waitForEvent(
		(event) => event.sessionId === sessionId && (event.event as Frame | undefined)?.type === "agent_end",
	);
	const listed = (await listOn(pair.hub, "hub-id")).find((entry) => entry.sessionId === sessionId);
	return { session, sessionPath: String(listed?.sessionPath) };
}

function userEntry(id: string, parentId: string | null, text: string): Frame {
	const timestamp = new Date().toISOString();
	const message = { role: "user", content: [{ type: "text", text }], timestamp: Date.now() };
	return { type: "message", id, parentId, timestamp, message };
}

function assistantEntry(id: string, parentId: string, text: string): Frame {
	// Answered by a model the headless worker has, so resuming the session restores it.
	const message = {
		...fauxAssistantMessage(text),
		api: "headless-faux",
		provider: "headless-faux",
		model: "headless-faux-1",
	};
	return { type: "message", id, parentId, timestamp: new Date().toISOString(), message };
}

/** Writes an ended session transcript on the hub and indexes it, as a session closed in a terminal leaves it. */
function writeEndedSession(
	agent: HeadlessPi,
	cwd: string,
	entries: Frame[],
	options: { parent?: string; compress?: boolean } = {},
): { sessionId: string; sessionPath: string } {
	const sessionId = randomUUID();
	const timestamp = new Date().toISOString();
	const header = { type: "session", version: 3, id: sessionId, timestamp, cwd, parentSession: options.parent };
	const text = `${[header, ...entries].map((entry) => JSON.stringify(entry)).join("\n")}\n`;
	const name = `${timestamp.replace(/[:.]/g, "-")}_${sessionId}.jsonl${options.compress ? ".zst" : ""}`;
	const sessionPath = join(agent.paths.sessionDir, name);
	writeFileSync(sessionPath, options.compress ? zstdCompressSync(Buffer.from(text)) : text);
	writeSessionMetadata(getControlDbPath(agent.paths.agentDir), {
		sessionPath,
		id: sessionId,
		cwd,
		parentSessionPath: options.parent,
		isSubagent: options.parent !== undefined,
		subagentName: options.parent ? "helper" : undefined,
		createdAt: timestamp,
		modifiedAt: timestamp,
		messageCount: entries.length,
		firstMessage: "first",
	});
	return { sessionId, sessionPath };
}

function git(cwd: string, ...args: string[]): string {
	return execFileSync("git", args, {
		cwd,
		encoding: "utf8",
		env: {
			...process.env,
			GIT_AUTHOR_NAME: "Test",
			GIT_AUTHOR_EMAIL: "test@example.com",
			GIT_COMMITTER_NAME: "Test",
			GIT_COMMITTER_EMAIL: "test@example.com",
		},
	}).trim();
}

it("moves an idle session from the hub to a spoke, archives it on the hub, and opens it there", async () => {
	await withHubAndSpoke(async (pair) => {
		const { hub, hubAgent, spokeAgent } = pair;
		const { session, sessionPath } = await idleWorker(pair, "Remember the word heron.");
		const sessionId = String(session.sessionId);
		await hub.request("rename_session", { sessionId, name: "Heron session" });
		const part = writeEndedSession(hubAgent, hubAgent.paths.workspaceDir, [userEntry("a1", null, "helper task")], {
			parent: sessionPath,
			compress: true,
		});

		expect(await move(hub, sessionId, { dryRun: true })).toMatchObject({
			success: true,
			data: { dryRun: true, mode: "full", toHostId: "spoke-id", folder: { action: "existing" } },
		});
		expect(existsSync(sessionPath)).toBe(true);

		const moved = await move(hub, sessionId);
		expect(moved).toMatchObject({
			success: true,
			data: {
				sessionId,
				name: "Heron session",
				fromHostId: "hub-id",
				toHostId: "spoke-id",
				mode: "full",
				folder: { action: "existing" },
				archivedOn: "hub-id",
				archivedPath: `${sessionPath}.zst`,
			},
		});
		const targetPath = String((moved.data as Frame).targetSessionPath);
		expect(targetPath.startsWith(spokeAgent.paths.sessionDir)).toBe(true);
		// The hub keeps an archived copy; the session leaves its list and shows on the spoke with its name.
		expect(existsSync(`${sessionPath}.zst`)).toBe(true);
		expect(existsSync(sessionPath)).toBe(false);
		expect((await listOn(hub, "hub-id")).map((entry) => entry.sessionId)).not.toContain(sessionId);
		expect((await listOn(hub, "spoke-id")).find((entry) => entry.sessionId === sessionId)).toMatchObject({
			name: "Heron session",
			status: "ended",
			sessionPath: targetPath,
		});
		// The compressed sub-agent transcript moved with it and points at the session's path on the spoke.
		const spokeDb = getControlDbPath(spokeAgent.paths.agentDir);
		const [movedPart] = listDescendantSessionPaths(spokeDb, targetPath);
		expect(movedPart?.endsWith(`${part.sessionId}.jsonl.zst`)).toBe(true);
		const partHeader = JSON.parse(zstdDecompressSync(readFileSync(movedPart)).toString().split("\n")[0]);
		expect(partHeader).toMatchObject({ id: part.sessionId, parentSession: targetPath });
		expect(readSessionMetadata(spokeDb, movedPart)).toMatchObject({ isSubagent: true, subagentName: "helper" });

		const opened = await hub.request("start_session", {
			hostId: "spoke-id",
			cwd: hubAgent.paths.workspaceDir,
			resumeSessionId: sessionId,
		});
		expect(opened).toMatchObject({ success: true, data: { session: { sessionId } } });
		const attached = await hub.request("attach_session", { hostId: "spoke-id", sessionId, mode: "observe" });
		const snapshot = (attached.data as { snapshot: Frame }).snapshot;
		expect(JSON.stringify(snapshot.get_messages)).toContain("Remember the word heron.");
		expect(JSON.stringify(snapshot.get_messages)).toContain("Noted.");
	});
}, 180_000);

it("refuses to move a session while a turn is running", async () => {
	await withHubAndSpoke(async ({ hub, hubAgent }) => {
		const started = await hub.request("start_session", { cwd: hubAgent.paths.workspaceDir });
		const session = (started.data as { session: Frame }).session;
		const sessionId = String(session.sessionId);
		const runtimeInstanceId = String(session.runtimeInstanceId);
		await hub.request("attach_session", { sessionId, mode: "control" });
		await hub.request("session_rpc", {
			sessionId,
			runtimeInstanceId,
			command: { type: "prompt", message: "Think for a while." },
		});
		const request = await hubAgent.waitForLlmRequest((item) => item.userMessages.includes("Think for a while."));

		const refused = await move(hub, sessionId);
		expect(refused).toMatchObject({ success: false, error: { code: "not_idle" } });
		expect(String((refused.error as Frame).message)).toContain("a turn is running");
		expect((await listOn(hub, "hub-id")).find((entry) => entry.sessionId === sessionId)).toMatchObject({
			owner: "server",
		});
		expect((await listOn(hub, "spoke-id")).map((entry) => entry.sessionId)).not.toContain(sessionId);

		hubAgent.respondToLlmRequest(
			request.id,
			fauxAssistantMessage([{ type: "text", text: "Done." }, fauxToolCall("end_turn", { reason: "done" })], {
				stopReason: "toolUse",
			}),
		);
		await hub.waitForEvent(
			(event) => event.sessionId === sessionId && (event.event as Frame | undefined)?.type === "agent_end",
		);
	});
}, 120_000);

it("creates a missing folder that is not a git repository and reports it empty", async () => {
	await withHubAndSpoke(async ({ hub, hubAgent }) => {
		const cwd = join(hubAgent.paths.tempDir, "scratch", "notes");
		const { sessionId, sessionPath } = writeEndedSession(hubAgent, cwd, [userEntry("u1", null, "Scratch work.")]);
		expect(existsSync(cwd)).toBe(false);

		const moved = await move(hub, sessionId);
		expect(moved).toMatchObject({ success: true, data: { folder: { action: "create" } } });
		expect(String(((moved.data as Frame).folder as Frame).message)).toBe(`Created ${cwd}; the folder is empty.`);
		expect(existsSync(cwd)).toBe(true);
		expect((await listOn(hub, "spoke-id")).find((entry) => entry.sessionId === sessionId)).toMatchObject({ cwd });

		// Back from the spoke: the spoke sends the files to the hub over its link. The returning session replaces the
		// hub's archived copy, which leaves the archived list.
		const back = await hub.request("move_session", { hostId: "spoke-id", sessionId, toHostId: "hub-id" }, 120_000);
		expect(back).toMatchObject({
			success: true,
			hostId: "spoke-id",
			data: { fromHostId: "spoke-id", toHostId: "hub-id", folder: { action: "existing" }, archivedOn: "spoke-id" },
		});
		const returnedPath = String((back.data as Frame).targetSessionPath);
		expect(returnedPath).not.toBe(sessionPath);
		expect(returnedPath.endsWith(`_${sessionId}.jsonl`)).toBe(true);
		expect(existsSync(`${sessionPath}.zst`)).toBe(false);
		expect(existsSync(sessionPath)).toBe(false);
		expect(
			listArchivedSessionMetadata(getControlDbPath(hubAgent.paths.agentDir)).map((entry) => entry.id),
		).not.toContain(sessionId);
		expect((await listOn(hub, "hub-id")).find((entry) => entry.sessionId === sessionId)).toMatchObject({
			sessionPath: returnedPath,
		});
		expect((await listOn(hub, "spoke-id")).map((entry) => entry.sessionId)).not.toContain(sessionId);
	});
}, 120_000);

it("refuses a git folder with work that is not on origin, then clones it and adds its worktree", async () => {
	const targetRoot = mkdtempSync(join(tmpdir(), "pi-move-target-"));
	try {
		await withHubAndSpoke(
			async ({ hub, hubAgent }) => {
				const base = join(hubAgent.paths.tempDir, "git");
				const origin = join(base, "origin.git");
				const project = join(base, "project");
				mkdirSync(project, { recursive: true });
				git(base, "init", "--bare", "-b", "main", origin);
				git(project, "init", "-b", "main");
				writeFileSync(join(project, "README.md"), "hello\n");
				git(project, "add", "README.md");
				git(project, "commit", "-m", "Initial commit");
				git(project, "remote", "add", "origin", origin);
				git(project, "push", "-u", "origin", "main");
				const { sessionId } = writeEndedSession(hubAgent, project, [userEntry("u1", null, "Edit the readme.")]);

				writeFileSync(join(project, "README.md"), "changed\n");
				writeFileSync(join(project, "notes.txt"), "draft\n");
				const dirty = await move(hub, sessionId, { dryRun: true });
				expect(dirty).toMatchObject({ success: false, error: { code: "unpublished_changes" } });
				expect(String((dirty.error as Frame).message)).toContain(" M README.md");
				expect(String((dirty.error as Frame).message)).toContain("?? notes.txt");

				git(project, "add", "README.md", "notes.txt");
				git(project, "commit", "-m", "Local only change");
				const unpushed = await move(hub, sessionId);
				expect(unpushed).toMatchObject({ success: false, error: { code: "unpublished_changes" } });
				expect(String((unpushed.error as Frame).message)).toMatch(
					/Commits not on origin\/main:\n {2}\w+ Local only change/,
				);
				expect(existsSync(join(targetRoot, project))).toBe(false);

				git(project, "push");
				expect(await move(hub, sessionId)).toMatchObject({
					success: true,
					data: { folder: { action: "clone", origin, branch: "main", repoPath: project } },
				});
				const clone = join(targetRoot, project);
				expect(git(clone, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
				expect(readFileSync(join(clone, "README.md"), "utf8")).toBe("changed\n");

				const worktree = join(base, "project-feature");
				git(project, "worktree", "add", "-b", "feature", worktree);
				writeFileSync(join(worktree, "feature.txt"), "feature\n");
				git(worktree, "add", "feature.txt");
				git(worktree, "commit", "-m", "Feature work");
				git(worktree, "push", "-u", "origin", "feature");
				const branchSession = writeEndedSession(hubAgent, worktree, [userEntry("u1", null, "Build the feature.")]);
				expect(await move(hub, branchSession.sessionId)).toMatchObject({
					success: true,
					data: { folder: { action: "worktree", branch: "feature", repoPath: project, worktreePath: worktree } },
				});
				const movedWorktree = join(targetRoot, worktree);
				expect(git(movedWorktree, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feature");
				expect(readFileSync(join(movedWorktree, "feature.txt"), "utf8")).toBe("feature\n");
				expect(git(clone, "worktree", "list")).toContain(movedWorktree);
			},
			{ spoke: { PI_SERVER_MOVE_TARGET_ROOT: targetRoot } },
		);
	} finally {
		rmSync(targetRoot, { recursive: true, force: true });
	}
}, 180_000);

it("moves a session over the full-copy limit from its latest compaction, and refuses one without a compaction", async () => {
	await withHubAndSpoke(
		async ({ hub, hubAgent, spokeAgent }) => {
			const cwd = hubAgent.paths.workspaceDir;
			const padding = "x".repeat(3_000);
			const compacted = writeEndedSession(hubAgent, cwd, [
				userEntry("e1", null, `Old question ${padding}`),
				assistantEntry("e2", "e1", "Old answer"),
				userEntry("e3", "e2", "Kept question"),
				assistantEntry("e4", "e3", "Kept answer"),
				{
					type: "compaction",
					id: "e5",
					parentId: "e4",
					timestamp: new Date().toISOString(),
					summary: "Summary of the old work",
					firstKeptEntryId: "e3",
					tokensBefore: 1000,
				},
				userEntry("e6", "e5", "New question"),
				assistantEntry("e7", "e6", "New answer"),
			]);
			const moved = await move(hub, compacted.sessionId);
			expect(moved).toMatchObject({
				success: true,
				data: {
					mode: "tail",
					olderHistory: {
						hostId: "hub-id",
						sessionId: compacted.sessionId,
						sessionPath: `${compacted.sessionPath}.zst`,
					},
				},
			});
			const targetPath = String((moved.data as Frame).targetSessionPath);
			const entries = readFileSync(targetPath, "utf8")
				.trim()
				.split("\n")
				.map((line) => JSON.parse(line) as Frame);
			expect(entries.map((entry) => entry.id ?? entry.type)).toEqual([
				compacted.sessionId,
				entries[1]?.id,
				"e3",
				"e4",
				"e5",
				"e6",
				"e7",
			]);
			expect(entries[1]).toMatchObject({
				type: "custom",
				customType: "older_history",
				parentId: null,
				data: { hostId: "hub-id", sessionId: compacted.sessionId },
			});
			expect(entries[2]?.parentId).toBe(entries[1]?.id);

			await hub.request("start_session", { hostId: "spoke-id", cwd, resumeSessionId: compacted.sessionId });
			const attached = await hub.request("attach_session", {
				hostId: "spoke-id",
				sessionId: compacted.sessionId,
				mode: "observe",
			});
			const messages = JSON.stringify((attached.data as { snapshot: Frame }).snapshot.get_messages);
			expect(messages).toContain("Summary of the old work");
			expect(messages).toContain("Kept question");
			expect(messages).toContain("New answer");
			expect(messages).not.toContain("Old question");
			expect(targetPath.startsWith(spokeAgent.paths.sessionDir)).toBe(true);

			const uncompacted = writeEndedSession(hubAgent, cwd, [userEntry("e1", null, `Long question ${padding}`)]);
			const refused = await move(hub, uncompacted.sessionId);
			expect(refused).toMatchObject({ success: false, error: { code: "no_compaction" } });
			expect(existsSync(uncompacted.sessionPath)).toBe(true);
		},
		{ hub: { PI_SERVER_MOVE_FULL_COPY_MAX_BYTES: "2000" } },
	);
}, 180_000);
