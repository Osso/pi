import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/compat";
import { expect, it } from "vitest";
import { getControlDbPath } from "../../src/core/session-control-db.ts";
import { SessionManager } from "../../src/core/session-manager.ts";
import { withHeadlessPi } from "./headless-pi.ts";
import { type Frame, localHubCommand, type ServerClient, startDaemon, stopDaemon } from "./server-daemon-fixture.ts";

function endTurn(text: string): ReturnType<typeof fauxAssistantMessage> {
	return fauxAssistantMessage([{ type: "text", text }, fauxToolCall("end_turn", { reason: text })], {
		stopReason: "toolUse",
	});
}

async function listSessions(client: ServerClient, hostId?: string): Promise<Frame[]> {
	const response = await client.request("list_sessions", { ...(hostId ? { hostId } : {}), includeEnded: true });
	if (response.success !== true) throw new Error(JSON.stringify(response.error));
	return (response.data as { sessions: Frame[] }).sessions;
}

async function waitForSpokeOnline(client: ServerClient): Promise<void> {
	const deadline = Date.now() + 30_000;
	while (Date.now() < deadline) {
		const machines = ((await client.request("list_machines")).data as { machines: Frame[] }).machines;
		if (machines.some((machine) => machine.hostId === "spoke-id" && machine.status === "online")) return;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error("Timed out waiting for the spoke link");
}

/** Reopens the remote child once its worker is stopped; until then start_session fails with already_running. */
async function reopenStoppedChild(client: ServerClient, cwd: string, sessionId: string): Promise<Frame> {
	const deadline = Date.now() + 30_000;
	while (Date.now() < deadline) {
		const response = await client.request("start_session", { hostId: "spoke-id", cwd, resumeSessionId: sessionId });
		if (response.success === true) return (response.data as { session: Frame }).session;
		if ((response.error as Frame).code !== "already_running") throw new Error(JSON.stringify(response.error));
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error(`Timed out waiting for the worker of ${sessionId} to stop`);
}

function countUserMessages(sessionPath: string): number {
	return readFileSync(sessionPath, "utf8")
		.split("\n")
		.filter((line) => line.trim())
		.map((line) => JSON.parse(line) as { type?: string; message?: { role?: string } })
		.filter((entry) => entry.type === "message" && entry.message?.role === "user").length;
}

// A hub-started child on another machine was a main session there, so that machine's list_sessions and `pi -r`
// listed it on its own as well as under its parent's agents.
it("runs a spawn_agent child on another host as a sub-agent session there and routes its result across a parent restart", async () => {
	const hubRuntimeDir = mkdtempSync(join(tmpdir(), "pi-remote-spawn-hub-"));
	try {
		await withHeadlessPi(async (spokeAgent) => {
			// The parent runs on the hub machine: same host ID, server socket and control database as the hub daemon.
			await withHeadlessPi(
				async (parent) => {
					const hub = await startDaemon(parent, null, {
						hostId: "hub-id",
						hub: "hub-id",
						runtimeDir: hubRuntimeDir,
					});
					const spoke = await startDaemon(spokeAgent, null, {
						hostId: "spoke-id",
						hub: "hub-id",
						hubCommand: localHubCommand(hubRuntimeDir),
					});
					try {
						await waitForSpokeOnline(hub.client);
						// Restart to load the daemon's settings; the unsaved session reopens at its file with a new session ID.
						await parent.restart();
						const assignment = "Count the files in the spoke workspace.";
						expect(await parent.send({ type: "prompt", message: "Spawn a child on the spoke" })).toMatchObject({
							success: true,
						});
						const initial = await parent.waitForLlmRequest((request) => request.agentId === null);
						parent.respondToLlmRequest(
							initial.id,
							fauxAssistantMessage(
								fauxToolCall("spawn_agent", {
									host: "spoke-id",
									cwd: spokeAgent.paths.workspaceDir,
									displayName: "remote-child",
									prompt: assignment,
								}),
								{ stopReason: "toolUse" },
							),
						);
						const afterDispatch = await parent.waitForLlmRequest(
							(request) => request.agentId === null && request.id !== initial.id,
						);
						expect(JSON.stringify(afterDispatch.messages)).toContain("context: fresh, host: spoke-id");
						const child = await parent.waitForAgent(
							(candidate) => candidate.displayName === "remote-child" && candidate.lifecycle === "running",
						);
						const remoteSessionId = child.transcript?.sessionId ?? "";
						expect(child.transcript).toEqual({ host: "spoke-id", sessionId: remoteSessionId });
						expect(child.cwd).toBe(spokeAgent.paths.workspaceDir);
						const childRequest = await spokeAgent.waitForLlmRequest(
							(request) => request.sessionId === remoteSessionId,
						);
						const childPrompt = childRequest.userMessages.join("\n");
						expect(childPrompt).toContain(assignment);

						// The running child is listed once: as an agent of its parent, not as a session of the spoke.
						const spokeSessions = await listSessions(hub.client, "spoke-id");
						expect(spokeSessions.map((session) => session.sessionId)).not.toContain(remoteSessionId);
						const allSessions = await listSessions(hub.client);
						expect(allSessions.map((session) => session.sessionId)).not.toContain(remoteSessionId);
						const parentEntry = allSessions.find((session) => session.sessionPath === parent.sessionFile);
						expect(parentEntry).toMatchObject({ hostId: "hub-id" });
						expect(childPrompt).toContain(`toSessionId "${String(parentEntry?.sessionId)}", toHost "hub-id"`);
						expect((parentEntry?.agents as Frame[] | undefined)?.map((agent) => agent.displayName)).toEqual([
							"remote-child",
						]);

						// Restart the parent while the remote child's model request is outstanding.
						void parent.send({ type: "prompt", message: "/restart" }).catch(() => undefined);
						const restoredMain = await parent.waitForLlmRequest(
							(request) =>
								request.agentId === null &&
								JSON.stringify(request.messages).includes("The agent process was restarted"),
						);
						expect(parent.listAgents().find((candidate) => candidate.id === child.id)).toMatchObject({
							lifecycle: "running",
							transcript: child.transcript,
						});
						parent.respondToLlmRequest(restoredMain.id, endTurn("Parent recovered"));
						await parent.waitForEvent((event) => event.type === "agent_end");

						const completion = "The spoke workspace has 3 files.";
						spokeAgent.respondToLlmRequest(childRequest.id, endTurn(completion));
						const completed = await parent.waitForAgent(
							(candidate) => candidate.id === child.id && candidate.lifecycle === "completed",
						);
						expect(completed.result?.summary).toBe(completion);
						expect(completed.transcript).toEqual(child.transcript);
						const notification = await parent.waitForLlmRequest(
							(request) =>
								request.agentId === null && request.userMessages.some((text) => text.includes(completion)),
						);
						expect(notification.userMessages.filter((text) => text.includes(completion))).toHaveLength(1);
						parent.respondToLlmRequest(notification.id, endTurn("Completion received once"));

						// `pi -r` on the spoke does not offer the child.
						const spokeControlDb = getControlDbPath(spokeAgent.paths.agentDir);
						const resumable = await SessionManager.listAll(
							spokeAgent.paths.sessionDir,
							undefined,
							spokeControlDb,
						);
						expect(resumable.map((session) => session.id)).not.toContain(remoteSessionId);

						// The finished child's worker is stopped; it reopens through its ID, still unlisted, and the
						// parent's reattach did not prompt it again.
						const reopened = await reopenStoppedChild(hub.client, spokeAgent.paths.workspaceDir, remoteSessionId);
						expect(reopened).toMatchObject({ sessionId: remoteSessionId, owner: "server", attachment: "rpc" });
						expect(countUserMessages(String(reopened.sessionPath))).toBe(1);
						expect(
							(await listSessions(hub.client, "spoke-id")).map((session) => session.sessionId),
						).not.toContain(remoteSessionId);
						const stopped = await hub.client.request("stop_session", {
							hostId: "spoke-id",
							sessionId: remoteSessionId,
							runtimeInstanceId: reopened.runtimeInstanceId,
						});
						expect(stopped).toMatchObject({
							success: true,
							data: { session: { sessionId: remoteSessionId, status: "ended" } },
						});
					} finally {
						hub.client.close();
						spoke.client.close();
						await stopDaemon(spoke.daemon, spoke.runtimeDir);
						await stopDaemon(hub.daemon, hub.runtimeDir);
					}
				},
				{
					env: { PI_SERVER_HOST_ID: "hub-id", XDG_RUNTIME_DIR: hubRuntimeDir },
					settings: { server: { hub: "hub-id" } },
				},
			);
		});
	} finally {
		rmSync(hubRuntimeDir, { recursive: true, force: true });
	}
}, 180_000);
