import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/compat";
import { expect, it } from "vitest";
import { HubConnection } from "../../extensions/agents-core/src/remote-host.ts";
import { readFrames } from "../../src/cli/server-wire.ts";
import { type HeadlessPi, withHeadlessPi } from "./headless-pi.ts";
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

async function withLocalStdio(runtimeDir: string, run: (client: HubConnection) => Promise<void>): Promise<void> {
	const connector = spawn(
		process.execPath,
		[
			"--experimental-strip-types",
			...process.execArgv,
			join(import.meta.dirname, "../../src/cli.ts"),
			"server",
			"--stdio",
		],
		{ env: { ...process.env, XDG_RUNTIME_DIR: runtimeDir }, stdio: ["pipe", "pipe", "inherit"] },
	);
	const exited = once(connector, "exit");
	const client = new HubConnection(connector.stdout, connector.stdin, () => connector.stdin.end());
	try {
		expect(await client.request("hello", { version: 1 })).toMatchObject({ hostId: "spoke-id" });
		await run(client);
	} finally {
		client.close();
		await exited;
	}
}

type SessionRef = { sessionId: string; runtimeInstanceId: string };

async function startAttachedSession(client: ServerClient, cwd: string): Promise<SessionRef> {
	const started = await client.request("start_session", { cwd });
	expect(started.success, JSON.stringify(started.error)).toBe(true);
	const { sessionId, runtimeInstanceId } = (started.data as { session: SessionRef }).session;
	const attached = await client.request("attach_session", { sessionId, mode: "control" });
	expect(attached.success, JSON.stringify(attached.error)).toBe(true);
	return { sessionId, runtimeInstanceId };
}

async function callSessionTool(client: ServerClient, session: SessionRef, toolName: string, params: Frame) {
	const outer = await client.request("session_rpc", { ...session, command: { type: "call_tool", toolName, params } });
	expect(outer.success, JSON.stringify(outer.error)).toBe(true);
	const { response } = outer.data as { response: Frame };
	expect(response.success, JSON.stringify(response.error)).toBe(true);
	return (response.data as { result: Frame }).result;
}

async function persistSession(client: ServerClient, session: SessionRef, hub: HeadlessPi): Promise<void> {
	const sent = await client.request("session_rpc", {
		...session,
		command: { type: "prompt", message: "Start a session before granting access." },
	});
	expect(sent).toMatchObject({ success: true, data: { response: { success: true } } });
	const request = await hub.waitForLlmRequest((candidate) => candidate.sessionId === session.sessionId);
	hub.respondToLlmRequest(request.id, endTurn("Ready for the grant"));
	await client.waitForEvent(
		(frame) => frame.sessionId === session.sessionId && (frame.event as Frame | undefined)?.type === "agent_settled",
	);
}

async function checkRemoteSpawn(client: ServerClient, session: SessionRef, spoke: HeadlessPi) {
	const prompt = "Prove the granted session can start a remote child.";
	const spawned = await callSessionTool(client, session, "spawn_agent", {
		host: "spoke-id",
		cwd: spoke.paths.workspaceDir,
		context: "fresh",
		prompt,
	});
	expect(spawned, JSON.stringify(spawned)).toMatchObject({ details: { dispatched: true } });
	const child = await spoke.waitForLlmRequest((request) => request.userMessages.some((text) => text.includes(prompt)));
	spoke.respondToLlmRequest(child.id, endTurn("Remote child ran on the spoke"));
}

async function checkInheritedGrant(client: ServerClient, session: SessionRef, hub: HeadlessPi, bash: Frame) {
	const prompt = "Prove that this local child inherits the grant.";
	const spawned = await callSessionTool(client, session, "spawn_agent", { context: "fresh", prompt });
	expect(spawned, JSON.stringify(spawned)).toMatchObject({ details: { dispatched: true } });
	const child = await hub.waitForLlmRequest(
		(request) =>
			request.sessionId !== session.sessionId && request.userMessages.some((text) => text.includes(prompt)),
	);
	hub.respondToLlmRequest(child.id, fauxAssistantMessage(fauxToolCall("bash", bash), { stopReason: "toolUse" }));
	const afterBash = await hub.waitForLlmRequest(
		(request) => request.sessionId === child.sessionId && request.id !== child.id,
	);
	expect(JSON.stringify(afterBash.messages.at(-1))).toContain("ran-on-spoke-id");
	hub.respondToLlmRequest(afterBash.id, endTurn("Local child ran a tool on the spoke"));
}

it("grants, lists, and revokes access for an existing hub session from the spoke's local stdio", async () => {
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
				const session = await startAttachedSession(hub.client, hubAgent.paths.workspaceDir);
				await persistSession(hub.client, session, hubAgent);
				const grantee = { hostId: "hub-id", sessionId: session.sessionId };
				const bash = {
					host: "spoke-id",
					cwd: spokeAgent.paths.workspaceDir,
					command: "echo ran-on-$PI_SERVER_HOST_ID",
				};
				const runBash = (ref: SessionRef) => callSessionTool(hub.client, ref, "bash", bash);
				expect(JSON.stringify(await runBash(session))).toContain("remote_execution_refused");

				await withLocalStdio(spoke.runtimeDir, async (local) => {
					expect(await local.request("list_remote_grants", {})).toEqual({ grants: [] });
					expect(await local.request("grant_remote_execution", grantee)).toEqual({});
					expect(await local.request("list_remote_grants", {})).toEqual({
						grants: [{ ...grantee, createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.*Z$/) }],
					});
					expect(JSON.stringify(await runBash(session))).toContain("ran-on-spoke-id");
					await checkRemoteSpawn(hub.client, session, spokeAgent);
					await checkInheritedGrant(hub.client, session, hubAgent, bash);
					// The faux provider sends responses to its latest worker connection. Start this worker last.
					const unrelated = await startAttachedSession(hub.client, hubAgent.paths.workspaceDir);
					expect(JSON.stringify(await runBash(unrelated))).toContain("remote_execution_refused");

					expect(await local.request("revoke_remote_execution", grantee)).toEqual({});
					expect(await local.request("list_remote_grants", {})).toEqual({ grants: [] });
					// Same host and cwd, so the call uses the remote tool worker already open before the revocation.
					expect(JSON.stringify(await runBash(session))).toContain("remote_execution_refused");
					const refusedSpawn = await callSessionTool(hub.client, session, "spawn_agent", {
						host: "spoke-id",
						context: "fresh",
						prompt: "Try to start a child after the grant was revoked.",
					});
					expect(refusedSpawn).toMatchObject({ details: { dispatched: false } });
					expect(JSON.stringify(refusedSpawn)).toContain("remote_execution_refused");

					expect(await local.request("grant_remote_execution", grantee)).toEqual({});
					const previous = await local.request("list_remote_grants", {});
					const stopped = await hub.client.request("stop_session", session);
					expect(stopped).toMatchObject({ success: true, data: { session: { status: "ended" } } });
					await expect(local.request("grant_remote_execution", grantee)).rejects.toThrow(
						/not_managed: .* is not a running server worker/,
					);
					expect(await local.request("list_remote_grants", {})).toEqual(previous);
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

const LOCAL_GRANT_COMMANDS = [
	{ id: "grant", type: "grant_remote_execution", hostId: "hub-id", sessionId: "session-1" },
	{ id: "revoke", type: "revoke_remote_execution", hostId: "hub-id", sessionId: "session-1" },
	{ id: "list", type: "list_remote_grants" },
];

it("refuses all local grant commands arriving at the spoke over its hub link", async () => {
	const hubRuntimeDir = mkdtempSync(join(tmpdir(), "pi-remote-grant-link-"));
	const hubSocketDir = join(hubRuntimeDir, "pi");
	mkdirSync(hubSocketDir);
	const responses = new Map<string, Frame>();
	const sockets = new Set<Socket>();
	const hub = createServer((socket) => {
		sockets.add(socket);
		socket.once("close", () => sockets.delete(socket));
		readFrames(
			socket,
			(frame) => {
				if (frame.type === "link_hello") {
					socket.write(`${JSON.stringify({ type: "link_hello_ack", version: 1, hostId: "hub-id" })}\n`);
					for (const command of LOCAL_GRANT_COMMANDS)
						socket.write(`${JSON.stringify({ ...command, client: "hub-c1" })}\n`);
				} else if (frame.type === "response") responses.set(String(frame.id), frame);
			},
			(line) => socket.destroy(new Error(`Invalid link frame: ${line}`)),
		);
	});
	try {
		hub.listen(join(hubSocketDir, "server.sock"));
		await once(hub, "listening");
		await withHeadlessPi(async (spokeAgent) => {
			const spoke = await startDaemon(spokeAgent, null, {
				hostId: "spoke-id",
				hub: "hub-id",
				hubCommand: localHubCommand(hubRuntimeDir),
				allowRemoteExecution: false,
			});
			try {
				await expect.poll(() => responses.size, { timeout: 30_000 }).toBe(LOCAL_GRANT_COMMANDS.length);
				for (const { id, type } of LOCAL_GRANT_COMMANDS) {
					expect(responses.get(id)).toMatchObject({
						command: type,
						success: false,
						error: { code: "not_allowed" },
					});
				}
			} finally {
				spoke.client.close();
				await stopDaemon(spoke.daemon, spoke.runtimeDir);
			}
		});
	} finally {
		for (const socket of sockets) socket.destroy();
		if (hub.listening) await new Promise<void>((resolve) => hub.close(() => resolve()));
		rmSync(hubRuntimeDir, { recursive: true, force: true });
	}
}, 60_000);
