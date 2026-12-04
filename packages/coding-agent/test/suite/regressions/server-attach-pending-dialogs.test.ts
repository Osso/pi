import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/compat";
import { describe, expect, it } from "vitest";
import { type HeadlessPi, withHeadlessPi } from "../headless-pi.ts";
import { type Frame, ServerClient, startDaemon, stopDaemon } from "../server-daemon-fixture.ts";

// pi server forwarded a dialog only to the clients attached when the worker sent it, and the attach snapshot
// did not carry it. An ask_secret prompt sent while pi-desktop showed another session never appeared, and the
// tool call stayed pending.

const SECRET = "replayed-secret-4c1d";
const LABEL = "Deploy token";

type Attached = { firstSequence: number; snapshot: { pending_dialogs: Frame[] } };

async function startSession(client: ServerClient, agent: HeadlessPi) {
	const started = await client.request("start_session", { cwd: agent.paths.workspaceDir });
	if (started.success !== true) throw new Error(JSON.stringify(started));
	const { session } = started.data as { session: Frame };
	return { sessionId: session.sessionId as string, runtimeInstanceId: session.runtimeInstanceId as string };
}

/** Prompts the session and answers the model call with an ask_secret call that writes `destination`. */
async function askForSecret(
	client: ServerClient,
	agent: HeadlessPi,
	session: { sessionId: string; runtimeInstanceId: string },
	destination: string,
	beforeToolCall: () => Promise<void> = async () => {},
): Promise<void> {
	const message = `Store the deploy token in ${destination}.`;
	await client.request("session_rpc", { ...session, command: { type: "prompt", message } });
	const request = await agent.waitForLlmRequest((item) => item.userMessages.includes(message));
	await beforeToolCall();
	agent.respondToLlmRequest(
		request.id,
		fauxAssistantMessage([fauxToolCall("ask_secret", { path: destination, label: LABEL })], {
			stopReason: "toolUse",
		}),
	);
}

/**
 * Attaches until the snapshot has a pending dialog, detaching after each empty one: with no client attached between
 * tries, the dialog is sent to nobody and reaches this client only through the snapshot.
 */
async function attachUntilDialog(
	client: ServerClient,
	session: { sessionId: string; runtimeInstanceId: string },
): Promise<Frame[]> {
	const deadline = Date.now() + 30_000;
	while (Date.now() < deadline) {
		const attached = await client.request("attach_session", { ...session, mode: "control" });
		if (attached.success !== true) throw new Error(JSON.stringify(attached));
		const dialogs = (attached.data as Attached).snapshot.pending_dialogs;
		if (dialogs.length > 0) return dialogs;
		await client.request("detach_session", session);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error("No pending dialog in the attach snapshot");
}

describe("pi server attach with a pending dialog", () => {
	it("gives a dialog sent while no client was attached to a client that attaches later", async () => {
		await withHeadlessPi(async (agent) => {
			const { daemon, client, runtimeDir } = await startDaemon(agent, null);
			const socketPath = join(runtimeDir, "pi", "server.sock");
			let late: ServerClient | undefined;
			let observer: ServerClient | undefined;
			try {
				const session = await startSession(client, agent);
				expect((await client.request("attach_session", { ...session, mode: "control" })).success).toBe(true);
				const destination = join(agent.paths.tempDir, "secrets", "deploy.token");
				// The only client leaves before the worker asks.
				await askForSecret(client, agent, session, destination, async () => {
					expect((await client.request("detach_session", session)).success).toBe(true);
				});
				late = await ServerClient.connect(socketPath);
				const dialogs = await attachUntilDialog(late, session);
				expect(dialogs).toEqual([
					expect.objectContaining({ type: "extension_ui_request", method: "input", title: LABEL, secret: true }),
				]);

				observer = await ServerClient.connect(socketPath);
				const observing = await observer.request("attach_session", { ...session, mode: "observe" });
				expect(observing.success).toBe(true);
				const { snapshot, firstSequence } = observing.data as Attached;
				expect(snapshot.pending_dialogs).toEqual(dialogs);

				const unknown = await late.request("session_rpc", {
					...session,
					command: { type: "extension_ui_response", id: "unknown-dialog", value: SECRET },
				});
				expect(unknown.success).toBe(true);
				const answered = await late.request("session_rpc", {
					...session,
					command: { type: "extension_ui_response", id: dialogs[0].id, value: SECRET },
				});
				expect(answered.success).toBe(true);
				const dismissed = await observer.waitForEvent(
					(event) => (event.event as Frame | undefined)?.type === "extension_ui_dismiss",
				);
				expect(dismissed).toEqual({
					type: "session_event",
					...session,
					sequence: expect.any(Number),
					event: { type: "extension_ui_dismiss", id: dialogs[0].id },
				});
				expect(dismissed.sequence).toBeGreaterThanOrEqual(firstSequence);
				const duplicate = await late.request("session_rpc", {
					...session,
					command: { type: "extension_ui_response", id: dialogs[0].id, value: "duplicate" },
				});
				expect(duplicate.success).toBe(true);
				const followUp = await agent.waitForLlmRequest((item) =>
					JSON.stringify(item.messages).includes("Saved secret"),
				);
				expect(readFileSync(destination, "utf8")).toBe(`${SECRET}\n`);
				agent.respondToLlmRequest(
					followUp.id,
					fauxAssistantMessage(
						[{ type: "text", text: "Saved." }, fauxToolCall("end_turn", { reason: "Saved." })],
						{
							stopReason: "toolUse",
						},
					),
				);

				// Check every event up to turn settlement: no unknown or duplicate dismiss is published.
				await observer.waitForEvent((event) => {
					const payload = event.event as Frame | undefined;
					if (payload?.type === "extension_ui_dismiss") expect(event).toEqual(dismissed);
					return payload?.type === "agent_settled";
				});

				// Answered: a client that attaches now gets no dialog.
				const again = await observer.request("attach_session", { ...session, mode: "observe" });
				expect(again.success).toBe(true);
				expect((again.data as Attached).snapshot.pending_dialogs).toEqual([]);
			} finally {
				observer?.close();
				late?.close();
				client.close();
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 90_000);

	it("does not give a dismissed dialog to a client that attaches later", async () => {
		await withHeadlessPi(async (agent) => {
			const { daemon, client, runtimeDir } = await startDaemon(agent, null);
			const observer = await ServerClient.connect(join(runtimeDir, "pi", "server.sock"));
			try {
				const session = await startSession(client, agent);
				expect((await client.request("attach_session", { ...session, mode: "control" })).success).toBe(true);
				await askForSecret(client, agent, session, join(agent.paths.tempDir, "secrets", "never.token"));
				const dialog = await client.waitForEvent((event) => (event.event as Frame | undefined)?.method === "input");
				const dialogId = (dialog.event as Frame).id;
				// Aborting the turn withdraws the dialog.
				await client.request("session_rpc", { ...session, command: { type: "abort" } });
				await client.waitForEvent(
					(event) =>
						(event.event as Frame | undefined)?.type === "extension_ui_dismiss" &&
						(event.event as Frame).id === dialogId,
				);

				const attached = await observer.request("attach_session", { ...session, mode: "observe" });
				expect(attached.success).toBe(true);
				expect((attached.data as Attached).snapshot.pending_dialogs).toEqual([]);
			} finally {
				observer.close();
				client.close();
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 90_000);
});
