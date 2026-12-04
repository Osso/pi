import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/compat";
import { expect, it } from "vitest";
import type { RpcCommand, RpcResponse } from "../../src/modes/rpc/rpc-types.ts";
import { withHeadlessPi } from "./headless-pi.ts";
import { type Frame, ServerClient, startDaemon, stopDaemon } from "./server-daemon-fixture.ts";

type MessagesResponse = Extract<RpcResponse, { command: "get_messages" }>;
type SessionIdentity = { sessionId: string; runtimeInstanceId: string };

async function attachMessages(client: ServerClient, sessionId: string): Promise<MessagesResponse["data"]> {
	const attached = await client.request("attach_session", { sessionId, mode: "observe" });
	expect(attached).toMatchObject({ success: true, data: { mode: "observe" } });
	return (attached.data as { snapshot: { get_messages: MessagesResponse["data"] } }).snapshot.get_messages;
}

async function readMessages(client: ServerClient, session: SessionIdentity, includeStreaming?: boolean) {
	const command = { type: "get_messages", includeStreaming } satisfies RpcCommand;
	const reply = await client.request("session_rpc", { ...session, command });
	expect(reply).toMatchObject({ success: true, data: { response: { success: true, command: "get_messages" } } });
	return (reply.data as { response: MessagesResponse }).response.data;
}

it("attaches with a separate assistant partial during a paused reply and history only after completion", async () => {
	await withHeadlessPi(async (agent) => {
		const extensionsDir = join(agent.paths.agentDir, "extensions");
		mkdirSync(extensionsDir, { recursive: true });
		copyFileSync(
			join(import.meta.dirname, "fixtures", "pause-first-streamed-text.ts"),
			join(extensionsDir, "pause-first-streamed-text.ts"),
		);
		const { daemon, client, runtimeDir } = await startDaemon(agent, null);
		const observer = await ServerClient.connect(join(runtimeDir, "pi", "server.sock"));
		try {
			const started = await client.request("start_session", { cwd: agent.paths.workspaceDir });
			expect(started.success).toBe(true);
			const { session } = started.data as { session: SessionIdentity };
			const { sessionId } = session;
			const control = await client.request("attach_session", { sessionId, mode: "control" });
			expect(control.success).toBe(true);

			const prompt = "Show both stages of the reply.";
			const firstBlock = { type: "text", text: "Visible before release." } as const;
			const secondBlock = { type: "text", text: "Visible after release." } as const;
			const reply = fauxAssistantMessage([firstBlock, secondBlock, fauxToolCall("end_turn", { reason: "done" })], {
				stopReason: "toolUse",
			});
			await client.request("session_rpc", { ...session, command: { type: "prompt", message: prompt } });
			const request = await agent.waitForLlmRequest((item) => item.userMessages.includes(prompt));
			agent.respondToLlmRequest(request.id, reply);
			const pause = await client.waitForEvent((frame) => {
				const event = frame.event as Frame | undefined;
				return event?.type === "extension_ui_request" && event.title === "Reply paused";
			});

			const paused = await attachMessages(observer, sessionId);
			const { streamingMessage, ...history } = paused;
			expect(streamingMessage).toMatchObject({ role: "assistant", content: [firstBlock] });
			expect(history.messages.map((message) => message.role)).toContain("user");
			expect(history.messages.filter((message) => message.role === "assistant")).toEqual([]);
			expect(await readMessages(observer, session)).toEqual(history);
			expect(await readMessages(observer, session, true)).toEqual(paused);

			const released = await client.request("session_rpc", {
				...session,
				command: { type: "extension_ui_response", id: (pause.event as Frame).id, confirmed: true },
			});
			expect(released.success).toBe(true);
			await observer.waitForEvent((frame) => (frame.event as Frame | undefined)?.type === "agent_settled");
			const completed = await attachMessages(observer, sessionId);
			expect(completed).not.toHaveProperty("streamingMessage");
			expect(completed.messages.filter((message) => message.role === "assistant")).toMatchObject([
				{ timestamp: streamingMessage?.timestamp, content: reply.content },
			]);
		} finally {
			observer.close();
			client.close();
			await stopDaemon(daemon, runtimeDir);
		}
	});
}, 120_000);
