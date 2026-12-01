import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/compat";
import { expect, it } from "vitest";
import { withHeadlessPi } from "./headless-pi.ts";
import { type Frame, localHubCommand, type ServerClient, startDaemon, stopDaemon } from "./server-daemon-fixture.ts";

function endTurn(text: string): ReturnType<typeof fauxAssistantMessage> {
	return fauxAssistantMessage([{ type: "text", text }, fauxToolCall("end_turn", { reason: text })], {
		stopReason: "toolUse",
	});
}

async function waitForSpoke(client: ServerClient): Promise<void> {
	const deadline = Date.now() + 30_000;
	while (Date.now() < deadline) {
		const machines = ((await client.request("list_machines")).data as { machines: Frame[] }).machines;
		if (machines.some((machine) => machine.hostId === "spoke-id" && machine.status === "online")) return;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error("Timed out waiting for spoke server");
}

/** The spoke's answer to a tool session that presents `grant` over the hub link, once it stops accepting it. */
async function waitForRefusedGrant(client: ServerClient, cwd: string, grant: string): Promise<Frame> {
	const deadline = Date.now() + 30_000;
	while (Date.now() < deadline) {
		const response = await client.request("start_session", { hostId: "spoke-id", cwd, toolSession: true, grant });
		if (response.success !== true) return response;
		const session = (response.data as { session: Frame }).session;
		await client.request("stop_session", {
			hostId: "spoke-id",
			sessionId: session.sessionId,
			runtimeInstanceId: session.runtimeInstanceId,
		});
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error("The spoke kept accepting the revoked grant");
}

it("lets a granted remote child run tools back on a spoke that refuses remote execution, until the child finishes", async () => {
	const hubRuntimeDir = mkdtempSync(join(tmpdir(), "pi-remote-grant-hub-"));
	const spokeRuntimeDir = mkdtempSync(join(tmpdir(), "pi-remote-grant-spoke-"));
	try {
		await withHeadlessPi(async (hubAgent) => {
			// The parent runs on the protected spoke: same host ID, server socket and agent dir as the spoke daemon.
			await withHeadlessPi(
				async (parent) => {
					const hub = await startDaemon(hubAgent, null, {
						hostId: "hub-id",
						hub: "hub-id",
						runtimeDir: hubRuntimeDir,
					});
					const spoke = await startDaemon(parent, null, {
						hostId: "spoke-id",
						hub: "hub-id",
						hubCommand: localHubCommand(hubRuntimeDir),
						allowRemoteExecution: false,
						runtimeDir: spokeRuntimeDir,
					});
					try {
						await waitForSpoke(hub.client);
						await parent.restart();
						expect(await parent.send({ type: "prompt", message: "Spawn a granted child" })).toMatchObject({
							success: true,
						});
						const initial = await parent.waitForLlmRequest((request) => request.agentId === null);
						parent.respondToLlmRequest(
							initial.id,
							fauxAssistantMessage(
								fauxToolCall("spawn_agent", {
									host: "hub-id",
									cwd: hubAgent.paths.workspaceDir,
									displayName: "granted-child",
									grantHostAccess: true,
									prompt: "Check the spoke.",
								}),
								{ stopReason: "toolUse" },
							),
						);
						const afterSpawn = await parent.waitForLlmRequest(
							(request) => request.agentId === null && request.id !== initial.id,
						);
						parent.respondToLlmRequest(afterSpawn.id, endTurn("Spawned"));
						const child = await parent.waitForAgent(
							(candidate) => candidate.displayName === "granted-child" && candidate.lifecycle === "running",
						);
						const childSessionId = child.transcript?.sessionId ?? "";

						// The spoke keeps only the token's hash; the hub keeps the token for that one session.
						const heldPath = join(hubAgent.paths.agentDir, "remote-grants", `${childSessionId}.json`);
						const token = (JSON.parse(readFileSync(heldPath, "utf8")) as Record<string, string>)["spoke-id"];
						expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
						const issuedDir = join(parent.paths.agentDir, "remote-grants-issued");
						const tokenHash = createHash("sha256")
							.update(token ?? "")
							.digest("hex");
						expect(readdirSync(issuedDir)).toEqual([`${tokenHash}.json`]);
						expect(readFileSync(join(issuedDir, `${tokenHash}.json`), "utf8")).not.toContain(token);

						// The child's bash call on the spoke runs there.
						const childRequest = await hubAgent.waitForLlmRequest(
							(request) => request.sessionId === childSessionId,
						);
						hubAgent.respondToLlmRequest(
							childRequest.id,
							fauxAssistantMessage(
								fauxToolCall("bash", {
									host: "spoke-id",
									cwd: parent.paths.workspaceDir,
									command: "echo ran-on-$PI_SERVER_HOST_ID",
								}),
								{ stopReason: "toolUse" },
							),
						);
						const afterBash = await hubAgent.waitForLlmRequest(
							(request) => request.sessionId === childSessionId && request.id !== childRequest.id,
						);
						const bashResult = JSON.stringify(afterBash.messages.at(-1));
						expect(bashResult).toContain("ran-on-spoke-id");
						expect(bashResult).not.toContain("remote_execution_refused");

						// Another session on the hub, without the token, is still refused.
						const ungranted = await hub.client.request("start_session", {
							hostId: "spoke-id",
							cwd: parent.paths.workspaceDir,
							toolSession: true,
							grant: "not-a-grant",
						});
						expect(ungranted).toMatchObject({ success: false, error: { code: "remote_execution_refused" } });

						// A local sub-agent of the granted child inherits the grant.
						hubAgent.respondToLlmRequest(
							afterBash.id,
							fauxAssistantMessage(
								fauxToolCall("spawn_agent", {
									context: "fresh",
									displayName: "grandchild",
									prompt: "Check the spoke again.",
								}),
								{ stopReason: "toolUse" },
							),
						);
						const grandchildRequest = await hubAgent.waitForLlmRequest(
							(request) =>
								request.sessionId !== childSessionId &&
								request.userMessages.some((text) => text.includes("Check the spoke again.")),
						);
						hubAgent.respondToLlmRequest(
							grandchildRequest.id,
							fauxAssistantMessage(
								fauxToolCall("bash", {
									host: "spoke-id",
									cwd: parent.paths.workspaceDir,
									command: "echo grandchild-on-$PI_SERVER_HOST_ID",
								}),
								{ stopReason: "toolUse" },
							),
						);
						const grandchildAfterBash = await hubAgent.waitForLlmRequest(
							(request) =>
								request.sessionId === grandchildRequest.sessionId && request.id !== grandchildRequest.id,
						);
						expect(JSON.stringify(grandchildAfterBash.messages.at(-1))).toContain("grandchild-on-spoke-id");
						hubAgent.respondToLlmRequest(grandchildAfterBash.id, endTurn("Grandchild checked"));
						const childAfterSpawn = await hubAgent.waitForLlmRequest(
							(request) =>
								request.sessionId === childSessionId &&
								request.id !== afterBash.id &&
								request.id !== childRequest.id,
						);

						// When the child finishes, the spoke revokes its grant.
						hubAgent.respondToLlmRequest(childAfterSpawn.id, endTurn("Spawned the grandchild"));
						const grandchildNotice = await hubAgent.waitForLlmRequest(
							(request) =>
								request.sessionId === childSessionId &&
								request.userMessages.some((text) => text.includes("Grandchild checked")),
						);
						hubAgent.respondToLlmRequest(grandchildNotice.id, endTurn("Checked"));
						await parent.waitForAgent(
							(candidate) => candidate.id === child.id && candidate.lifecycle === "completed",
						);
						const notice = await parent.waitForLlmRequest(
							(request) => request.agentId === null && JSON.stringify(request.messages).includes("Checked"),
						);
						parent.respondToLlmRequest(notice.id, endTurn("Done"));
						const revoked = await waitForRefusedGrant(hub.client, parent.paths.workspaceDir, token);
						expect(revoked).toMatchObject({ success: false, error: { code: "remote_execution_refused" } });
						expect(readdirSync(issuedDir)).toEqual([]);
					} finally {
						hub.client.close();
						spoke.client.close();
						await stopDaemon(spoke.daemon, spoke.runtimeDir);
						await stopDaemon(hub.daemon, hub.runtimeDir);
					}
				},
				{
					env: { PI_SERVER_HOST_ID: "spoke-id", XDG_RUNTIME_DIR: spokeRuntimeDir },
					settings: { server: { hub: "hub-id", hubCommand: localHubCommand(hubRuntimeDir) } },
				},
			);
		});
	} finally {
		rmSync(hubRuntimeDir, { recursive: true, force: true });
		rmSync(spokeRuntimeDir, { recursive: true, force: true });
	}
}, 180_000);
