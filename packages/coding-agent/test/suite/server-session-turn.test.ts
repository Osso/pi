import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/compat";
import { expect, it } from "vitest";
import { withHeadlessPi } from "./headless-pi.ts";
import { type Frame, type ServerClient, startDaemon, stopDaemon } from "./server-daemon-fixture.ts";

type Turn = { busy: boolean; since: string };
type Summary = Frame & { sessionId: string; runtimeInstanceId?: string; turn?: Turn };

async function listSessions(client: ServerClient): Promise<Summary[]> {
	const response = await client.request("list_sessions");
	if (response.success !== true) throw new Error(JSON.stringify(response));
	return (response.data as { sessions: Summary[] }).sessions;
}

async function waitForTurnUpdate(client: ServerClient, sessionId: string, busy: boolean, afterRevision = 0) {
	const pushed = await client.waitForEvent((event) => {
		if (event.type !== "session_updated" || (event.revision as number) <= afterRevision) return false;
		const session = event.session as Summary;
		return session.sessionId === sessionId && session.turn?.busy === busy;
	});
	return pushed as { session: Summary & { turn: Turn }; revision: number };
}

function expectTurnTime(turn: Turn, earliest: number): number {
	const since = Date.parse(turn.since);
	expect(since).toBeGreaterThanOrEqual(earliest);
	expect(since).toBeLessThanOrEqual(Date.now());
	expect(new Date(since).toISOString()).toBe(turn.since);
	return since;
}

it("lists and pushes turn activity for live server workers only", async () => {
	await withHeadlessPi(async (agent) => {
		const { daemon, client, runtimeDir } = await startDaemon(agent, null);
		try {
			const visible = await listSessions(client);
			const external = visible.find((session) => session.sessionId === agent.sessionId);
			expect(external).toMatchObject({ owner: "external" });
			expect(external).not.toHaveProperty("turn");

			const startedAt = Date.now();
			const started = await client.request("start_session", { cwd: agent.paths.workspaceDir });
			if (started.success !== true) throw new Error(JSON.stringify(started));
			const { sessionId, runtimeInstanceId } = (started.data as { session: Summary }).session;
			const idle = await waitForTurnUpdate(client, sessionId, false);
			expectTurnTime(idle.session.turn, startedAt);
			const findSession = async () =>
				(await listSessions(client)).find((session) => session.sessionId === sessionId);
			expect(await findSession()).toMatchObject({ owner: "server", turn: idle.session.turn });

			expect((await client.request("attach_session", { sessionId, mode: "control" })).success).toBe(true);
			const message = "Hold this turn open until the busy update arrives.";
			const promptedAt = Date.now();
			const prompted = await client.request("session_rpc", {
				sessionId,
				runtimeInstanceId,
				command: { type: "prompt", message },
			});
			expect(prompted).toMatchObject({ success: true, data: { response: { success: true } } });
			const request = await agent.waitForLlmRequest(
				(request) => request.sessionId === sessionId && request.userMessages.includes(message),
			);
			const busy = await waitForTurnUpdate(client, sessionId, true, idle.revision);
			const busySince = expectTurnTime(busy.session.turn, promptedAt);
			expect(await findSession()).toMatchObject({ turn: busy.session.turn });

			const repliedAt = Date.now();
			agent.respondToLlmRequest(
				request.id,
				fauxAssistantMessage(
					[{ type: "text", text: "Turn complete." }, fauxToolCall("end_turn", { reason: "Turn complete." })],
					{ stopReason: "toolUse" },
				),
			);
			// Settle just after the busy push. Do not poll list_sessions to trigger the idle push.
			const settled = await waitForTurnUpdate(client, sessionId, false, busy.revision);
			const idleSince = expectTurnTime(settled.session.turn, repliedAt);
			expect(idleSince).toBeGreaterThan(busySince);
			expect(await findSession()).toMatchObject({ turn: settled.session.turn });

			const stopped = await client.request("stop_session", { sessionId, runtimeInstanceId });
			expect(stopped).toMatchObject({ success: true, data: { session: { status: "ended" } } });
			const ended = await client.waitForEvent((event) => {
				if (event.type !== "session_updated" || (event.revision as number) <= settled.revision) return false;
				const session = event.session as Summary;
				return session.sessionId === sessionId && session.status === "ended";
			});
			expect(ended.session).not.toHaveProperty("turn");
			const listed = await findSession();
			expect(listed).toMatchObject({ status: "ended" });
			expect(listed).not.toHaveProperty("turn");
		} finally {
			client.close();
			await stopDaemon(daemon, runtimeDir);
		}
	});
}, 60_000);
