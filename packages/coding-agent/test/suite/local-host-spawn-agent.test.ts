import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/compat";
import { expect, it } from "vitest";
import { withHeadlessPi } from "./headless-pi.ts";
import { type Frame, type ServerClient, startDaemon, stopDaemon } from "./server-daemon-fixture.ts";

const HOST_ID = "hub-id";
const MODEL = { model: "headless-faux/headless-faux-1", thinkingLevel: "off" };

function endTurn(text: string): ReturnType<typeof fauxAssistantMessage> {
	return fauxAssistantMessage([{ type: "text", text }, fauxToolCall("end_turn", { reason: text })], {
		stopReason: "toolUse",
	});
}

async function listSessions(client: ServerClient): Promise<Frame[]> {
	const response = await client.request("list_sessions", { includeEnded: true });
	if (response.success !== true) throw new Error(JSON.stringify(response.error));
	return (response.data as { sessions: Frame[] }).sessions;
}

function configureProfiles(agentDir: string): void {
	const settingsPath = join(agentDir, "settings.json");
	const settings = JSON.parse(readFileSync(settingsPath, "utf8")) as Record<string, unknown>;
	writeFileSync(
		settingsPath,
		JSON.stringify({ ...settings, agents: { implement: MODEL, explore: { ...MODEL, tools: ["read"] } } }),
	);
}

// A child's explore consultation with `host` set to its own machine (as a child does to pick a cwd) once ran as a
// hub-started main session, so pi server listed it as a top-level session and again under its parent.
it("runs a child's consultation with the local host ID as a sub-agent, not a listed main session", async () => {
	const runtimeDir = mkdtempSync(join(tmpdir(), "pi-local-host-"));
	try {
		await withHeadlessPi(
			async (agent) => {
				configureProfiles(agent.paths.agentDir);
				const consultationCwd = join(agent.paths.tempDir, "consultation-cwd");
				mkdirSync(consultationCwd);
				const server = await startDaemon(agent, null, { hostId: HOST_ID, hub: HOST_ID, runtimeDir });
				try {
					await agent.restart();
					await agent.send({ type: "prompt", message: "Spawn an implement child." });
					const initial = await agent.waitForLlmRequest((request) => request.agentId === null);
					agent.respondToLlmRequest(
						initial.id,
						fauxAssistantMessage(
							fauxToolCall("spawn_agent", {
								agentType: "implement",
								context: "fresh",
								displayName: "requester",
								prompt: "Ask an explore consultation, then report.",
							}),
							{ stopReason: "toolUse" },
						),
					);
					const requester = await agent.waitForAgent((candidate) => candidate.displayName === "requester");
					const requesterRequest = await agent.waitForLlmRequest((request) => request.agentId === requester.id);
					agent.respondToLlmRequest(
						requesterRequest.id,
						fauxAssistantMessage(
							fauxToolCall("spawn_agent", {
								agentType: "explore",
								host: HOST_ID,
								cwd: consultationCwd,
								displayName: "inspect-consultation",
								prompt: "Inspect the consultation directory.",
							}),
							{ stopReason: "toolUse" },
						),
					);
					const consultation = await agent.waitForAgent(
						(candidate) => candidate.displayName === "inspect-consultation" && candidate.lifecycle === "running",
					);
					const consultationSessionId = consultation.transcript?.sessionId;
					expect(consultationSessionId).toBeTruthy();
					const sessions = await listSessions(server.client);
					expect(sessions.map((session) => session.sessionId)).not.toContain(consultationSessionId);
					const parent = sessions.find((session) => String(session.sessionPath).includes(agent.sessionId));
					expect((parent?.agents as Frame[] | undefined)?.map((child) => child.displayName)).toEqual([
						"requester",
						"inspect-consultation",
					]);
					expect(consultation).toMatchObject({ parentId: requester.id, cwd: consultationCwd });
					expect(consultation.transcript?.host).toBeUndefined();
					expect(consultation.transcript?.path).toContain(String(consultationSessionId));
					const consultationRequest = await agent.waitForLlmRequest(
						(request) => request.agentId === consultation.id,
					);

					// A restart while the consultation is live restores it as the same local sub-agent.
					await agent.crash();
					await agent.restart();
					const restoredRequest = await agent.waitForLlmRequest(
						(request) => request.agentId === consultation.id && request.id !== consultationRequest.id,
					);
					expect(agent.listAgents().find((candidate) => candidate.id === consultation.id)?.transcript).toEqual(
						consultation.transcript,
					);
					const recoveredRequester = await agent.waitForLlmRequest((request) => request.agentId === requester.id);
					agent.respondToLlmRequest(recoveredRequester.id, endTurn("Waiting for the consultation."));

					const finding = "The consultation directory is empty.";
					agent.respondToLlmRequest(restoredRequest.id, endTurn(finding));
					const requesterAfter = await agent.waitForLlmRequest(
						(request) => request.agentId === requester.id && request.userMessages.join("\n").includes(finding),
					);
					agent.respondToLlmRequest(requesterAfter.id, endTurn("Reported."));
					expect((await listSessions(server.client)).map((session) => session.sessionId)).not.toContain(
						consultationSessionId,
					);
				} finally {
					server.client.close();
					await stopDaemon(server.daemon, server.runtimeDir);
				}
			},
			{ env: { PI_SERVER_HOST_ID: HOST_ID, XDG_RUNTIME_DIR: runtimeDir }, settings: { server: { hub: HOST_ID } } },
		);
	} finally {
		rmSync(runtimeDir, { recursive: true, force: true });
	}
}, 120_000);
