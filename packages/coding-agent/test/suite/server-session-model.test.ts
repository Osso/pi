import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/compat";
import { describe, expect, it } from "vitest";
import { withHeadlessPi } from "./headless-pi.ts";
import { type Frame, type ServerClient, startDaemon, stopDaemon } from "./server-daemon-fixture.ts";

/** The session in `list_sessions`, which also subscribes the client to session updates. */
async function listedSession(client: ServerClient, sessionId: string): Promise<Frame | undefined> {
	const response = await client.request("list_sessions", { includeEnded: true });
	if (response.success !== true) throw new Error(JSON.stringify(response.error));
	return (response.data as { sessions: Frame[] }).sessions.find((session) => session.sessionId === sessionId);
}

describe("pi server session model", () => {
	it("lists the model the main thread answered with, for a session that never chose one", async () => {
		await withHeadlessPi(async (agent) => {
			const { daemon, client, runtimeDir } = await startDaemon(agent, null);
			try {
				const started = await client.request("start_session", { cwd: agent.paths.workspaceDir });
				if (started.success !== true) throw new Error(JSON.stringify(started));
				const { session } = started.data as { session: Frame };
				const sessionId = session.sessionId as string;
				expect(await listedSession(client, sessionId)).not.toHaveProperty("model");
				expect((await client.request("attach_session", { sessionId, mode: "control" })).success).toBe(true);
				await client.request("session_rpc", {
					sessionId,
					runtimeInstanceId: session.runtimeInstanceId,
					command: { type: "prompt", message: "Say hi." },
				});
				const request = await agent.waitForLlmRequest(
					(llm) => llm.sessionId === sessionId && llm.userMessages.includes("Say hi."),
				);
				agent.respondToLlmRequest(
					request.id,
					fauxAssistantMessage([{ type: "text", text: "Hi." }, fauxToolCall("end_turn", { reason: "Hi." })], {
						stopReason: "toolUse",
					}),
				);
				const pushed = await client.waitForEvent(
					(event) =>
						event.type === "session_updated" &&
						(event.session as Frame | undefined)?.sessionId === sessionId &&
						"model" in (event.session as Frame),
				);
				expect((pushed.session as Frame).model).toBe("headless-faux/headless-faux-1");
				expect((await listedSession(client, sessionId))?.model).toBe("headless-faux/headless-faux-1");
			} finally {
				client.close();
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 90_000);
});
