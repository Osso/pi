import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/compat";
import { expect, it } from "vitest";
import { getControlDbPath } from "../../src/core/session-control-db.ts";
import { listSessions } from "../../src/core/session-directory.ts";
import { type HeadlessPi, withHeadlessPi } from "./headless-pi.ts";
import { type Frame, localHubCommand, type ServerClient, startDaemon, stopDaemon } from "./server-daemon-fixture.ts";

const REFUSAL = "spoke-id refuses remote tools and sub-agents (server.allowRemoteExecution is false)";
const ALLOW_LIST = "remote-execution-allow.json";

async function waitForSpoke(client: ServerClient): Promise<void> {
	const deadline = Date.now() + 30_000;
	while (Date.now() < deadline) {
		const machines = ((await client.request("list_machines")).data as { machines: Frame[] }).machines;
		if (machines.some((machine) => machine.hostId === "spoke-id" && machine.status === "online")) return;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error("Timed out waiting for spoke server");
}

/** The spoke's live sessions other than its own headless pi. */
function liveSpokeSessions(spoke: { sessionId: string; paths: { agentDir: string } }) {
	return listSessions(getControlDbPath(spoke.paths.agentDir)).filter(
		(session) => session.status !== "ended" && session.sessionId !== spoke.sessionId,
	);
}

function endTurn(text: string): ReturnType<typeof fauxAssistantMessage> {
	return fauxAssistantMessage([{ type: "text", text }, fauxToolCall("end_turn", { reason: text })], {
		stopReason: "toolUse",
	});
}

it("refuses remote tool sessions and sub-agents on a spoke with server.allowRemoteExecution false, and still runs normal sessions there", async () => {
	await withHeadlessPi(async (hubAgent) => {
		await withHeadlessPi(async (spokeAgent) => {
			const hub = await startDaemon(hubAgent, null, { hostId: "hub-id", hub: "hub-id" });
			const spoke = await startDaemon(spokeAgent, null, {
				hostId: "spoke-id",
				hub: "hub-id",
				hubCommand: localHubCommand(hub.runtimeDir),
				allowRemoteExecution: false,
			});
			try {
				await waitForSpoke(hub.client);

				// A session on the hub: its remote bash call and its remote spawn_agent both get the refusal.
				await withHeadlessPi(
					async (parent) => {
						expect(await parent.send({ type: "prompt", message: "Work on the spoke" })).toMatchObject({
							success: true,
						});
						const first = await parent.waitForLlmRequest((request) => request.agentId === null);
						parent.respondToLlmRequest(
							first.id,
							fauxAssistantMessage(
								fauxToolCall("bash", {
									host: "spoke-id",
									cwd: spokeAgent.paths.workspaceDir,
									command: "echo ran-on-spoke",
								}),
								{ stopReason: "toolUse" },
							),
						);
						const afterBash = await parent.waitForLlmRequest(
							(request) => request.agentId === null && request.id !== first.id,
						);
						const bashResult = JSON.stringify(afterBash.messages.at(-1));
						expect(bashResult).toContain(`remote_execution_refused: ${REFUSAL}`);
						expect(bashResult).toContain(ALLOW_LIST);
						expect(bashResult).not.toContain("ran-on-spoke");

						parent.respondToLlmRequest(
							afterBash.id,
							fauxAssistantMessage(
								fauxToolCall("spawn_agent", {
									host: "spoke-id",
									cwd: spokeAgent.paths.workspaceDir,
									displayName: "remote-child",
									prompt: "Count the files.",
								}),
								{ stopReason: "toolUse" },
							),
						);
						const afterSpawn = await parent.waitForLlmRequest(
							(request) => request.agentId === null && request.id !== first.id && request.id !== afterBash.id,
						);
						// The spawn_agent result carries the refusal; the failed agent's mailbox notice follows it.
						const spawnMessages = JSON.stringify(afterSpawn.messages);
						expect(spawnMessages).toContain(
							`spawn_agent failed to construct child session: start_session failed: remote_execution_refused: ${REFUSAL}`,
						);
						expect(JSON.stringify(afterSpawn.messages.at(-1))).toContain(
							`remote-child failed: start_session failed: remote_execution_refused: ${REFUSAL}`,
						);
						parent.respondToLlmRequest(afterSpawn.id, endTurn("Refused as expected"));
						await parent.waitForEvent((event) => event.type === "agent_end");
					},
					{
						env: { PI_SERVER_HOST_ID: "hub-id", XDG_RUNTIME_DIR: hub.runtimeDir },
						settings: { server: { hub: "hub-id" } },
					},
				);
				// Neither refused request started a worker on the spoke.
				expect(liveSpokeSessions(spokeAgent)).toHaveLength(0);

				// A normal session on the spoke still starts and takes a prompt through the hub.
				const started = await hub.client.request("start_session", {
					hostId: "spoke-id",
					cwd: spokeAgent.paths.workspaceDir,
				});
				expect(started.success, JSON.stringify(started.error)).toBe(true);
				const sessionId = String((started.data as { session: Frame }).session.sessionId);
				const attached = await hub.client.request("attach_session", {
					hostId: "spoke-id",
					sessionId,
					mode: "control",
				});
				const runtimeInstanceId = String((attached.data as Frame).runtimeInstanceId);
				const prompted = await hub.client.request("session_rpc", {
					hostId: "spoke-id",
					sessionId,
					runtimeInstanceId,
					command: { type: "prompt", message: "Hello from the hub" },
				});
				expect(((prompted.data as Frame).response as Frame).success).toBe(true);
				const request = await spokeAgent.waitForLlmRequest((candidate) => candidate.sessionId === sessionId);
				expect(request.userMessages.join("\n")).toContain("Hello from the hub");
				spokeAgent.respondToLlmRequest(request.id, endTurn("Hello back"));
				const stopped = await hub.client.request("stop_session", {
					hostId: "spoke-id",
					sessionId,
					runtimeInstanceId,
				});
				expect(stopped).toMatchObject({ success: true, data: { session: { sessionId, status: "ended" } } });

				// The setting covers only the hub link: a local client of the spoke still starts a tool session.
				const local = await spoke.client.request("start_session", {
					cwd: spokeAgent.paths.workspaceDir,
					toolSession: true,
				});
				expect(local.success, JSON.stringify(local.error)).toBe(true);
				const localSession = (local.data as { session: Frame }).session;
				await spoke.client.request("stop_session", {
					sessionId: localSession.sessionId,
					runtimeInstanceId: localSession.runtimeInstanceId,
				});
			} finally {
				hub.client.close();
				spoke.client.close();
				await stopDaemon(spoke.daemon, spoke.runtimeDir);
				await stopDaemon(hub.daemon, hub.runtimeDir);
			}
		});
	});
}, 180_000);

function remoteBashParams(cwd: string) {
	return { host: "spoke-id", cwd, command: 'printf "worker-host=%s\\n" "$PI_SERVER_HOST_ID"' };
}

async function callRemoteBash(parent: HeadlessPi, cwd: string) {
	const response = await parent.send({ type: "call_tool", toolName: "bash", params: remoteBashParams(cwd) });
	if (response.command !== "call_tool" || !response.success) throw new Error(JSON.stringify(response));
	return response.data.result;
}

async function checkAllowedChild(parent: HeadlessPi, cwd: string): Promise<void> {
	const displayName = "spoke-probe";
	const spawned = await parent.send({
		type: "call_tool",
		toolName: "spawn_agent",
		params: { context: "fresh", displayName, prompt: "Check the spoke's host ID." },
	});
	expect(spawned).toMatchObject({ success: true, data: { result: { details: { dispatched: true } } } });
	const child = await parent.waitForAgent(
		(agent) => agent.displayName === displayName && agent.lifecycle === "running",
	);
	const first = await parent.waitForLlmRequest((request) => request.agentId === child.id);
	expect(first.sessionId).not.toBe(parent.sessionId);
	parent.respondToLlmRequest(
		first.id,
		fauxAssistantMessage(fauxToolCall("bash", remoteBashParams(cwd)), { stopReason: "toolUse" }),
	);
	const afterBash = await parent.waitForLlmRequest(
		(request) => request.agentId === child.id && request.id !== first.id,
	);
	expect(JSON.stringify(afterBash.messages.at(-1))).toContain("worker-host=spoke-id");
	parent.respondToLlmRequest(afterBash.id, endTurn("Spoke checked"));
	await parent.waitForAgent((agent) => agent.id === child.id && agent.lifecycle === "completed");
}

it("uses the local allow list for new remote workers, including requests from a listed session's local child", async () => {
	await withHeadlessPi(async (hubAgent) => {
		await withHeadlessPi(async (spokeAgent) => {
			const hub = await startDaemon(hubAgent, null, { hostId: "hub-id", hub: "hub-id" });
			const spoke = await startDaemon(spokeAgent, null, {
				hostId: "spoke-id",
				hub: "hub-id",
				hubCommand: localHubCommand(hub.runtimeDir),
				allowRemoteExecution: false,
			});
			try {
				await waitForSpoke(hub.client);
				await withHeadlessPi(
					async (parent) => {
						const path = join(spokeAgent.paths.agentDir, ALLOW_LIST);
						const requester = { hostId: "hub-id", sessionId: parent.sessionId };
						const cwd = spokeAgent.paths.workspaceDir;
						writeFileSync(
							path,
							JSON.stringify({
								sessions: [
									{ ...requester, hostId: "other-host" },
									{ ...requester, sessionId: "other-session" },
								],
							}),
						);
						const unlisted = await callRemoteBash(parent, cwd);
						expect(JSON.stringify(unlisted.content)).toContain("remote_execution_refused");
						expect(liveSpokeSessions(spokeAgent)).toHaveLength(0);

						writeFileSync(path, JSON.stringify({ sessions: [requester, { hostId: "missing-session" }] }));
						const malformed = await callRemoteBash(parent, cwd);
						expect(JSON.stringify(malformed.content)).toContain(
							`remote_execution_refused: ${REFUSAL}: cannot read remote execution allow list ${path}`,
						);
						expect(liveSpokeSessions(spokeAgent)).toHaveLength(0);

						writeFileSync(path, JSON.stringify({ sessions: [requester] }));
						const allowed = await callRemoteBash(parent, cwd);
						expect(JSON.stringify(allowed.content)).toContain("worker-host=spoke-id");
						await checkAllowedChild(parent, cwd);

						writeFileSync(path, JSON.stringify({ sessions: [] }));
						// A different cwd requires a new worker rather than using the already authorized tool session.
						const revoked = await callRemoteBash(parent, spokeAgent.paths.tempDir);
						expect(JSON.stringify(revoked.content)).toContain("remote_execution_refused");
						expect(JSON.stringify(revoked.content)).not.toContain("worker-host=spoke-id");
					},
					{
						env: { PI_SERVER_HOST_ID: "hub-id", XDG_RUNTIME_DIR: hub.runtimeDir },
						settings: { server: { hub: "hub-id" } },
					},
				);
			} finally {
				hub.client.close();
				spoke.client.close();
				await stopDaemon(spoke.daemon, spoke.runtimeDir);
				await stopDaemon(hub.daemon, hub.runtimeDir);
			}
		});
	});
}, 180_000);
