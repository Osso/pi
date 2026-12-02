import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/compat";
import { expect, it, vi } from "vitest";
import { archivePersistedSession } from "../../../src/core/session-archive-storage.ts";
import { getControlDbPath, readSessionMetadata } from "../../../src/core/session-control-db.ts";
import { SessionManager } from "../../../src/core/session-manager.ts";
import { requireHeadlessAgentSessionId, withHeadlessPi } from "../headless-pi.ts";

it("restarts a reopened archived session from the selected cwd while its child is live", async () => {
	await withHeadlessPi(async (agent) => {
		const selectedCwd = join(agent.paths.tempDir, "selected-workspace");
		const missingCwd = join(agent.paths.tempDir, "deleted-workspace");
		mkdirSync(selectedCwd);
		writeFileSync(join(selectedCwd, "restart-cwd.txt"), "Read from the selected workspace after restart");
		writeFileSync(
			join(agent.paths.agentDir, "extensions", "reopen-archive.ts"),
			`export default function (pi) {
	pi.registerCommand("reopen-archive", {
		handler: async (path, ctx) => { await ctx.switchSession(path, { cwdOverride: ${JSON.stringify(selectedCwd)} }); },
	});
}
`,
		);
		expect(await agent.send({ type: "prompt", message: "Save this transcript before archiving" })).toMatchObject({
			success: true,
		});
		const original = await agent.waitForLlmRequest((request) => request.agentId === null, 5_000);
		agent.respondToLlmRequest(original.id, fauxAssistantMessage("Original checkpoint"));
		await agent.waitForSessionEntry(
			null,
			(entry) => entry.type === "message" && JSON.stringify(entry.message).includes("Original checkpoint"),
		);
		await agent.restart();
		expect(await agent.send({ type: "new_session" })).toMatchObject({ success: true });

		const controlDbPath = getControlDbPath(agent.paths.agentDir);
		const archived = SessionManager.open(agent.sessionFile);
		archived.setMetadataControlDbPath(controlDbPath, { cwdOverride: missingCwd });
		const archivePath = archivePersistedSession(controlDbPath, agent.sessionFile);
		expect(readSessionMetadata(controlDbPath, archivePath)?.cwd).toBe(missingCwd);
		expect(await agent.send({ type: "prompt", message: `/reopen-archive ${archivePath}` })).toMatchObject({
			success: true,
		});
		await vi.waitFor(
			async () => {
				expect(readSessionMetadata(controlDbPath, agent.sessionFile)?.cwd).toBe(selectedCwd);
				expect(await agent.send({ type: "get_state" })).toMatchObject({
					success: true,
					data: { sessionId: agent.sessionId, sessionFile: agent.sessionFile },
				});
			},
			{ timeout: 5_000 },
		);

		const assignment = "Remain live across the reopened supervisor restart";
		expect(await agent.send({ type: "prompt", message: "Spawn a child and restart this supervisor" })).toMatchObject({
			success: true,
		});
		const main = await agent.waitForLlmRequest((request) =>
			request.userMessages.includes("Spawn a child and restart this supervisor"),
		);
		agent.respondToLlmRequest(
			main.id,
			fauxAssistantMessage(
				fauxToolCall("spawn_agent", { context: "fresh", displayName: "Reopen child", prompt: assignment }),
				{
					stopReason: "toolUse",
				},
			),
		);
		const child = await agent.waitForAgent(
			(candidate) => candidate.displayName === "Reopen child" && candidate.lifecycle === "running",
		);
		const childSessionId = requireHeadlessAgentSessionId(child);
		const pendingChild = await agent.waitForLlmRequest((request) => request.sessionId === childSessionId);
		expect(pendingChild.userMessages).toContain(assignment);
		await agent.waitForLlmRequest((request) => request.sessionId === agent.sessionId);

		// The production exec replaces the process before /restart can acknowledge the RPC prompt.
		void agent.send({ type: "prompt", message: "/restart" }).catch(() => undefined);
		const resumed = await agent.waitForLlmRequest(
			(request) =>
				request.agentId === null && JSON.stringify(request.messages).includes("The agent process was restarted"),
		);
		expect(await agent.send({ type: "get_state" })).toMatchObject({
			success: true,
			data: { sessionId: agent.sessionId, sessionFile: agent.sessionFile },
		});
		const resumedChild = await agent.waitForLlmRequest((request) => request.sessionId === childSessionId);
		expect(resumedChild.agentId).toBe(child.id);
		expect(resumedChild.userMessages).toContain(assignment);
		agent.respondToLlmRequest(
			resumed.id,
			fauxAssistantMessage(fauxToolCall("read", { path: "restart-cwd.txt" }), { stopReason: "toolUse" }),
		);
		const afterRead = await agent.waitForLlmRequest(
			(request) =>
				request.agentId === null &&
				request.messages.some((message) => message.role === "toolResult" && message.toolName === "read"),
		);
		expect(afterRead.messages).toContainEqual(
			expect.objectContaining({
				role: "toolResult",
				toolName: "read",
				isError: false,
				content: [expect.objectContaining({ text: "Read from the selected workspace after restart" })],
			}),
		);
	});
}, 60_000);
