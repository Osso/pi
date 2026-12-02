import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/compat";
import { describe, expect, it } from "vitest";
import {
	claimNextSupervisorRequest,
	getControlDbPath,
	postSupervisorRequest,
	readSupervisorRequest,
	writeSessionHealth,
	writeSessionMetadata,
} from "../../src/core/session-control-db.ts";
import { emptySessionHealth } from "../../src/core/session-health.ts";
import { evaluateAndCompleteSupervisorRequest } from "../../src/supervisor/request-evaluation.ts";
import { withHeadlessPi } from "./headless-pi.ts";
import {
	FOREIGN_SUPERVISOR_HOST,
	type Frame,
	localHubCommand,
	ServerClient,
	spawnDaemon,
	startDaemon,
	stopDaemon,
} from "./server-daemon-fixture.ts";

async function list(client: ServerClient): Promise<Frame[]> {
	const response = await client.request("list_sessions", { includeEnded: true });
	if (response.success !== true) throw new Error(JSON.stringify(response.error));
	return (response.data as { sessions: Frame[] }).sessions;
}

describe("pi server process", () => {
	it("forwards hello and list_sessions through the stdio connector", async () => {
		await withHeadlessPi(async (agent) => {
			const { daemon, client, runtimeDir } = await startDaemon(agent, null);
			client.close();
			const cliPath = join(import.meta.dirname, "../../src/cli.ts");
			const connector = spawn(
				process.execPath,
				["--experimental-strip-types", ...process.execArgv, cliPath, "server", "--stdio"],
				{
					cwd: agent.paths.workspaceDir,
					env: {
						...process.env,
						XDG_RUNTIME_DIR: runtimeDir,
						PI_CODING_AGENT_DIR: agent.paths.agentDir,
						PI_CODING_AGENT_STATE_DIR: agent.paths.agentDir,
						PI_CODING_AGENT_SESSION_DIR: agent.paths.sessionDir,
					},
					stdio: ["pipe", "pipe", "pipe"],
				},
			);
			const stdout = connector.stdout;
			if (!stdout) throw new Error("stdio connector stdout is not piped");
			const lines = createInterface({ input: stdout, crlfDelay: Infinity });
			const pending = new Map<string, (frame: Frame) => void>();
			lines.on("line", (line) => {
				const frame = JSON.parse(line) as Frame;
				if (typeof frame.id === "string") pending.get(frame.id)?.(frame);
				if (typeof frame.id === "string") pending.delete(frame.id);
			});
			const request = (id: string, type: string, fields: Frame = {}) =>
				new Promise<Frame>((resolve, reject) => {
					const timeout = setTimeout(() => {
						pending.delete(id);
						reject(new Error(`Timed out waiting for stdio ${type}`));
					}, 10_000);
					pending.set(id, (frame) => {
						clearTimeout(timeout);
						resolve(frame);
					});
					connector.stdin?.write(`${JSON.stringify({ id, type, ...fields })}\n`);
				});
			try {
				const hello = await request("stdio-hello", "hello", { version: 1 });
				expect(hello).toMatchObject({ type: "response", command: "hello", success: true });
				const helloData = hello.data as Frame;
				expect(helloData.questionStoreHost).toBe(helloData.hostId);
				const sessions = await request("stdio-sessions", "list_sessions", { includeEnded: true });
				expect(sessions).toMatchObject({ type: "response", command: "list_sessions", success: true });
				expect((sessions.data as { sessions: Frame[] }).sessions).toContainEqual(
					expect.objectContaining({ sessionId: agent.sessionId }),
				);
				const unknownCommand = await request("stdio-unknown", "toString");
				expect(unknownCommand).toMatchObject({
					success: false,
					error: { code: "unknown_command" },
				});
			} finally {
				connector.stdin?.end();
				lines.close();
				if (connector.exitCode === null) {
					await new Promise<void>((resolve) => connector.once("exit", () => resolve()));
				}
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 60_000);

	it("lists the ended sessions pi -r offers, with their first message, and deletes an ended one", async () => {
		await withHeadlessPi(async (agent) => {
			const controlDbPath = getControlDbPath(agent.paths.agentDir);
			const ended = [
				{ id: "resumable", messageCount: 2, firstMessage: "fix the sidebar" },
				{ id: "empty", messageCount: 0, firstMessage: "(no messages)" },
				{ id: "child", messageCount: 3, firstMessage: "child task", isSubagent: true },
				{ id: "supervisor-main", messageCount: 1, firstMessage: '<file name="a.png">' },
			];
			const resumablePath = join(agent.paths.sessionDir, "resumable.jsonl");
			writeFileSync(resumablePath, "");
			for (const session of ended) {
				writeSessionMetadata(controlDbPath, {
					...session,
					sessionPath: join(agent.paths.sessionDir, `${session.id}.jsonl`),
					cwd: agent.paths.workspaceDir,
					createdAt: "2026-01-01T00:00:00.000Z",
					modifiedAt: "2026-01-01T00:10:00.000Z",
				});
				writeSessionHealth(controlDbPath, {
					...emptySessionHealth(session.id),
					agentGeneration: 1,
					checkStatus: "dead",
					checkedGeneration: 1,
				});
			}
			const { daemon, client, runtimeDir } = await startDaemon(agent, null);
			try {
				const sessions = await list(client);
				const ids = sessions.map((session) => session.sessionId);
				expect(ids).toContain(agent.sessionId);
				expect(ids).not.toContain("empty");
				expect(ids).not.toContain("child");
				expect(sessions).toContainEqual(
					expect.objectContaining({ sessionId: "resumable", status: "ended", firstMessage: "fix the sidebar" }),
				);
				expect(await client.request("delete_session", { sessionId: agent.sessionId })).toMatchObject({
					success: false,
					error: { code: "running" },
				});
				expect(await client.request("delete_session", { sessionId: "resumable" })).toMatchObject({
					success: true,
					data: { sessionId: "resumable" },
				});
				expect(existsSync(resumablePath)).toBe(false);
				expect((await list(client)).map((session) => session.sessionId)).not.toContain("resumable");
				const settingsPath = join(agent.paths.agentDir, "settings.json");
				const settings = JSON.parse(readFileSync(settingsPath, "utf8")) as Record<string, unknown>;
				writeFileSync(settingsPath, JSON.stringify({ ...settings, supervisor: { sessionId: "supervisor-main" } }));
				expect(await list(client)).toContainEqual(
					expect.objectContaining({ sessionId: "supervisor-main", name: "Supervisor", supervisor: true }),
				);
				expect((await list(client)).filter((session) => session.supervisor)).toHaveLength(1);
			} finally {
				client.close();
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 60_000);

	it("renames an ended session and archives it, refusing a running one", async () => {
		await withHeadlessPi(async (agent) => {
			const controlDbPath = getControlDbPath(agent.paths.agentDir);
			const endedPath = join(agent.paths.sessionDir, "old.jsonl");
			writeFileSync(endedPath, `${JSON.stringify({ type: "session", id: "old", cwd: agent.paths.workspaceDir })}\n`);
			writeSessionMetadata(controlDbPath, {
				id: "old",
				messageCount: 2,
				firstMessage: "fix the footer",
				sessionPath: endedPath,
				cwd: agent.paths.workspaceDir,
				createdAt: "2026-01-01T00:00:00.000Z",
				modifiedAt: "2026-01-01T00:10:00.000Z",
			});
			writeSessionHealth(controlDbPath, {
				...emptySessionHealth("old"),
				agentGeneration: 1,
				checkStatus: "dead",
				checkedGeneration: 1,
			});
			const { daemon, client, runtimeDir } = await startDaemon(agent, null);
			const named = async (sessionId: string) =>
				(await list(client)).find((session) => session.sessionId === sessionId)?.name;
			try {
				expect(await client.request("rename_session", { sessionId: "old", name: " Footer fix " })).toMatchObject({
					success: true,
					data: { sessionId: "old", name: "Footer fix" },
				});
				expect(await named("old")).toBe("Footer fix");
				expect(await client.request("rename_session", { sessionId: "old", name: "" })).toMatchObject({
					success: true,
				});
				expect(await named("old")).toBeNull();
				expect(await client.request("archive_session", { sessionId: agent.sessionId })).toMatchObject({
					success: false,
					error: { code: "running" },
				});
				expect(await client.request("archive_session", { sessionId: "old" })).toMatchObject({
					success: true,
					data: { sessionId: "old" },
				});
				expect(existsSync(endedPath)).toBe(false);
				expect(existsSync(`${endedPath}.zst`)).toBe(true);
				expect((await list(client)).map((session) => session.sessionId)).not.toContain("old");
			} finally {
				client.close();
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 60_000);

	it("drops a question answered in the session from the question list", async () => {
		await withHeadlessPi(async (agent) => {
			const { daemon, client, runtimeDir } = await startDaemon(agent, null);
			try {
				const started = await client.request("start_session", { cwd: agent.paths.workspaceDir });
				if (started.success !== true) throw new Error(JSON.stringify(started));
				const { session } = started.data as { session: Frame };
				const sessionId = session.sessionId as string;
				const runtimeInstanceId = session.runtimeInstanceId as string;
				expect((await client.request("attach_session", { sessionId, mode: "control" })).success).toBe(true);
				await client.request("list_questions");
				await client.request("session_rpc", {
					sessionId,
					runtimeInstanceId,
					command: { type: "prompt", message: "Ask in the session." },
				});
				const request = await agent.waitForLlmRequest((item) => item.userMessages.includes("Ask in the session."));
				agent.respondToLlmRequest(
					request.id,
					fauxAssistantMessage(
						[fauxToolCall("ask_questions", { blocking: true, questions: [{ question: "Answered here?" }] })],
						{ stopReason: "toolUse" },
					),
				);
				const dialog = await client.waitForEvent(
					(event) =>
						event.type === "session_event" &&
						(event.event as Frame | undefined)?.type === "extension_ui_request" &&
						(event.event as Frame | undefined)?.method === "questions",
				);
				const asked = await client.waitForEvent(
					(event) =>
						event.type === "question_updated" &&
						(event.question as Frame | undefined)?.sessionId === sessionId &&
						(event.question as Frame | undefined)?.state === "pending",
				);
				// No Supervisor configured: the session's dialog is the question's one entry.
				expect((dialog.event as Frame).review).toBeUndefined();
				const pending = await client.request("list_questions");
				expect((pending.data as { questions: Frame[] }).questions).toEqual([
					expect.objectContaining({ questionId: (asked.question as Frame).questionId, review: "none" }),
				]);
				// The session's own form answers through session_rpc, not answer_question.
				const answered = await client.request("session_rpc", {
					sessionId,
					runtimeInstanceId,
					command: {
						type: "extension_ui_response",
						id: (dialog.event as Frame).id,
						answers: { "Answered here?": "Yes" },
					},
				});
				expect(answered.success).toBe(true);
				await client.waitForEvent(
					(event) =>
						event.type === "question_updated" &&
						(event.question as Frame | undefined)?.questionId === (asked.question as Frame).questionId &&
						(event.question as Frame | undefined)?.state !== "pending",
				);
				const inbox = await client.request("list_questions");
				expect((inbox.data as { questions: Frame[] }).questions).toEqual([]);
			} finally {
				client.close();
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 60_000);

	it("lists a Supervisor question only as its dialog: hidden under review, escalated by the session", async () => {
		await withHeadlessPi(async (agent) => {
			const controlDbPath = getControlDbPath(agent.paths.agentDir);
			// The Supervisor, and so its question store, runs on this host.
			const { daemon, client, runtimeDir } = await startDaemon(agent, hostname());
			const listed = async (toolCallId: unknown) =>
				((await client.request("list_questions")).data as { questions: Frame[] }).questions.filter(
					(question) => question.toolCallId === toolCallId,
				);
			// What clients show: pending questions the user must answer.
			const shown = (questions: Frame[]) =>
				questions.filter((question) => question.review === "none" || question.review === "escalated");
			try {
				const started = await client.request("start_session", { cwd: agent.paths.workspaceDir });
				if (started.success !== true) throw new Error(JSON.stringify(started));
				const { session } = started.data as { session: Frame };
				const sessionId = session.sessionId as string;
				const runtimeInstanceId = session.runtimeInstanceId as string;
				expect((await client.request("attach_session", { sessionId, mode: "control" })).success).toBe(true);
				const ask = async (message: string, question: string): Promise<Frame> => {
					await client.request("session_rpc", {
						sessionId,
						runtimeInstanceId,
						command: { type: "prompt", message },
					});
					const request = await agent.waitForLlmRequest((item) => item.userMessages.includes(message));
					agent.respondToLlmRequest(
						request.id,
						fauxAssistantMessage([fauxToolCall("ask_questions", { blocking: true, questions: [{ question }] })], {
							stopReason: "toolUse",
						}),
					);
					const dialog = await client.waitForEvent((event) => {
						const ui = event.event as Frame | undefined;
						return ui?.method === "questions" && (ui.questions as Frame[])[0]?.question === question;
					});
					return dialog.event as Frame;
				};
				const finishTurn = async (answer: string, text: string) => {
					const followUp = await agent.waitForLlmRequest((item) => JSON.stringify(item.messages).includes(answer));
					agent.respondToLlmRequest(
						followUp.id,
						fauxAssistantMessage([{ type: "text", text }, fauxToolCall("end_turn", { reason: text })], {
							stopReason: "toolUse",
						}),
					);
					await client.waitForEvent(
						(event) =>
							(event.event as Frame | undefined)?.type === "agent_end" &&
							JSON.stringify(event.event).includes(text),
					);
				};

				// Under Supervisor review: the session's client gets the dialog, the user sees nothing.
				const first = await ask("Ask the Supervisor.", "Which runner?");
				const firstId = `${sessionId}:${first.id}`;
				expect(first.review).toBe("supervisor");
				const underReview = await listed(first.toolCallId);
				expect(underReview).toEqual([expect.objectContaining({ questionId: firstId, review: "supervisor" })]);
				expect(shown(underReview)).toEqual([]);

				// Escalated: the session's dialog becomes the one entry the user sees; the store record is not listed.
				const request = claimNextSupervisorRequest(controlDbPath, "test-claim");
				if (!request) throw new Error("The question did not reach the Supervisor");
				expect(request.payload).not.toHaveProperty("inbox");
				await evaluateAndCompleteSupervisorRequest(
					controlDbPath,
					request,
					async () => ({ kind: "escalate", reason: "A product tradeoff." }),
					"remote-supervisor",
				);
				const update = await client.waitForEvent(
					(event) => (event.event as Frame | undefined)?.type === "extension_ui_update",
				);
				expect(update.event).toEqual({ type: "extension_ui_update", id: first.id, review: "escalated" });
				await client.waitForEvent(
					(event) =>
						event.type === "question_updated" &&
						(event.question as Frame).questionId === firstId &&
						(event.question as Frame).review === "escalated",
				);
				expect(await listed(first.toolCallId)).toEqual([
					expect.objectContaining({ questionId: firstId, sessionId, state: "pending", review: "escalated" }),
				]);
				expect(
					await client.request("answer_question", {
						questionId: `a${request.id}`,
						answers: { "Which runner?": "jest" },
					}),
				).toMatchObject({ success: false, error: { code: "not_found" } });

				// Answered through the dialog's entry: the session's call settles and the store record is withdrawn.
				const answered = await client.request("answer_question", {
					questionId: firstId,
					answers: { "Which runner?": "vitest" },
				});
				expect(answered).toMatchObject({ success: true, data: { delivery: "accepted" } });
				await finishTurn("vitest", "Using vitest.");
				expect(await listed(first.toolCallId)).toEqual([]);
				expect(readSupervisorRequest(controlDbPath, request.id)).toMatchObject({
					status: "cancelled",
					response: { kind: "answer", answeredBy: "local", answers: { "Which runner?": { answer: "vitest" } } },
				});

				// Answered in the session while under review: the store entry is withdrawn, nothing is listed.
				const second = await ask("Ask again.", "Which linter?");
				expect(second.review).toBe("supervisor");
				await client.request("session_rpc", {
					sessionId,
					runtimeInstanceId,
					command: { type: "extension_ui_response", id: second.id, answers: { "Which linter?": "biome" } },
				});
				await finishTurn("biome", "Using biome.");
				expect(readSupervisorRequest(controlDbPath, request.id + 1)).toMatchObject({
					replyTo: { requestId: second.toolCallId },
					status: "cancelled",
				});
				expect(await listed(second.toolCallId)).toEqual([]);
			} finally {
				client.close();
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 120_000);

	it("lists an escalated store question only when a TUI session asked it", async () => {
		await withHeadlessPi(async (agent) => {
			const controlDbPath = getControlDbPath(agent.paths.agentDir);
			const post = (sessionId: string, question: string, inbox?: true) =>
				postSupervisorRequest(controlDbPath, {
					deadlineAt: "9999-12-31T23:59:59.999Z",
					kind: "question",
					payload: { blocking: true, questions: [{ question }], ...(inbox ? { inbox } : {}) },
					projectId: "test",
					replyTo: { sessionId, agentId: null, requestId: `call-${sessionId}` },
					senderSessionId: sessionId,
				});
			const fromTui = post("tui-session", "Asked in the TUI?", true);
			const fromServer = post("server-session", "Asked in a server session?");
			for (let claimed = claimNextSupervisorRequest(controlDbPath, "test-claim"); claimed; ) {
				await evaluateAndCompleteSupervisorRequest(
					controlDbPath,
					claimed,
					async () => ({ kind: "escalate", reason: "The user decides." }),
					"remote-supervisor",
				);
				claimed = claimNextSupervisorRequest(controlDbPath, "test-claim");
			}
			expect(readSupervisorRequest(controlDbPath, fromServer)?.status).toBe("escalated");
			const { daemon, client, runtimeDir } = await startDaemon(agent, hostname());
			try {
				const listed = await client.request("list_questions");
				expect((listed.data as { questions: Frame[] }).questions).toEqual([
					expect.objectContaining({ questionId: `a${fromTui}`, sessionId: "tui-session", review: "escalated" }),
				]);
			} finally {
				client.close();
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 60_000);

	it("lists a question whose Supervisor runs on another host only as under Supervisor review", async () => {
		await withHeadlessPi(async (agent) => {
			// The store entry is on the Supervisor host; this host must not show the session's dialog as well.
			const { daemon, client, runtimeDir } = await startDaemon(agent, FOREIGN_SUPERVISOR_HOST);
			try {
				const started = await client.request("start_session", { cwd: agent.paths.workspaceDir });
				if (started.success !== true) throw new Error(JSON.stringify(started));
				const { session } = started.data as { session: Frame };
				const sessionId = session.sessionId as string;
				const runtimeInstanceId = session.runtimeInstanceId as string;
				expect((await client.request("attach_session", { sessionId, mode: "control" })).success).toBe(true);
				await client.request("session_rpc", {
					sessionId,
					runtimeInstanceId,
					command: { type: "prompt", message: "Ask the remote Supervisor." },
				});
				const request = await agent.waitForLlmRequest((item) =>
					item.userMessages.includes("Ask the remote Supervisor."),
				);
				agent.respondToLlmRequest(
					request.id,
					fauxAssistantMessage(
						[fauxToolCall("ask_questions", { blocking: true, questions: [{ question: "Remote?" }] })],
						{ stopReason: "toolUse" },
					),
				);
				const dialog = await client.waitForEvent(
					(event) => (event.event as Frame | undefined)?.method === "questions",
				);
				const inbox = await client.request("list_questions");
				expect((inbox.data as { questions: Frame[] }).questions).toEqual([
					expect.objectContaining({
						questionId: `${sessionId}:${(dialog.event as Frame).id}`,
						review: "supervisor",
						answerable: true,
					}),
				]);
			} finally {
				client.close();
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 60_000);

	it("reports a pending question cancelled when its worker stops", async () => {
		await withHeadlessPi(async (agent) => {
			const { daemon, client, runtimeDir } = await startDaemon(agent, null);
			try {
				const started = await client.request("start_session", { cwd: agent.paths.workspaceDir });
				if (started.success !== true) throw new Error(JSON.stringify(started));
				const { session } = started.data as { session: Frame };
				const sessionId = session.sessionId as string;
				const runtimeInstanceId = session.runtimeInstanceId as string;
				expect((await client.request("attach_session", { sessionId, mode: "control" })).success).toBe(true);
				await client.request("list_questions");
				await client.request("session_rpc", {
					sessionId,
					runtimeInstanceId,
					command: { type: "prompt", message: "Ask, then get stopped." },
				});
				const request = await agent.waitForLlmRequest((item) =>
					item.userMessages.includes("Ask, then get stopped."),
				);
				agent.respondToLlmRequest(
					request.id,
					fauxAssistantMessage(
						[fauxToolCall("ask_questions", { blocking: true, questions: [{ question: "Never answered?" }] })],
						{ stopReason: "toolUse" },
					),
				);
				const asked = await client.waitForEvent(
					(event) =>
						event.type === "question_updated" &&
						(event.question as Frame | undefined)?.sessionId === sessionId &&
						(event.question as Frame | undefined)?.state === "pending",
				);
				const questionId = (asked.question as Frame).questionId;
				await client.request("detach_session", { sessionId, runtimeInstanceId });
				expect((await client.request("stop_session", { sessionId, runtimeInstanceId })).success).toBe(true);
				await client.waitForEvent(
					(event) =>
						event.type === "question_updated" &&
						(event.question as Frame | undefined)?.questionId === questionId &&
						(event.question as Frame | undefined)?.state === "cancelled",
				);
				const inbox = await client.request("list_questions");
				expect((inbox.data as { questions: Frame[] }).questions).toEqual([]);
			} finally {
				client.close();
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 60_000);

	it("runs /delete (after its confirm dialog) and /archive, then ends the worker", async () => {
		await withHeadlessPi(async (agent) => {
			const { daemon, client, runtimeDir } = await startDaemon(agent, null);
			const runCommand = async (command: "/delete" | "/archive") => {
				const started = await client.request("start_session", { cwd: agent.paths.workspaceDir });
				if (started.success !== true) throw new Error(JSON.stringify(started));
				const { session } = started.data as { session: Frame };
				const sessionId = session.sessionId as string;
				const runtimeInstanceId = session.runtimeInstanceId as string;
				expect((await client.request("attach_session", { sessionId, mode: "control" })).success).toBe(true);
				const rpc = (rpcCommand: Frame) =>
					client.request("session_rpc", { sessionId, runtimeInstanceId, command: rpcCommand });
				const firstMessage = `Before ${command}.`;
				await rpc({ type: "prompt", message: firstMessage });
				const request = await agent.waitForLlmRequest((item) => item.userMessages.includes(firstMessage));
				agent.respondToLlmRequest(
					request.id,
					fauxAssistantMessage([{ type: "text", text: "ok" }, fauxToolCall("end_turn", { reason: "done" })], {
						stopReason: "toolUse",
					}),
				);
				await client.waitForEvent(
					(event) => event.sessionId === sessionId && (event.event as Frame | undefined)?.type === "agent_end",
				);
				const sessionPath = (await list(client)).find((entry) => entry.sessionId === sessionId)
					?.sessionPath as string;
				expect(existsSync(sessionPath)).toBe(true);
				// /delete asks first: its prompt is answered only after the dialog, so answer the dialog before awaiting it.
				const prompt = rpc({ type: "prompt", message: command });
				if (command === "/delete") {
					const dialog = await client.waitForEvent(
						(event) =>
							event.sessionId === sessionId &&
							(event.event as Frame | undefined)?.type === "extension_ui_request" &&
							(event.event as Frame | undefined)?.method === "confirm",
					);
					const answer = await rpc({
						type: "extension_ui_response",
						id: (dialog.event as Frame).id,
						confirmed: true,
					});
					expect(answer).toMatchObject({ success: true });
				}
				expect(await prompt).toMatchObject({ success: true, data: { response: { success: true } } });
				const deadline = Date.now() + 20_000;
				while ((await list(client)).some((entry) => entry.sessionId === sessionId) && Date.now() < deadline)
					await new Promise((resolve) => setTimeout(resolve, 100));
				expect((await list(client)).map((entry) => entry.sessionId)).not.toContain(sessionId);
				return sessionPath;
			};
			try {
				expect(existsSync(await runCommand("/delete"))).toBe(false);
				const archivedPath = await runCommand("/archive");
				expect(existsSync(archivedPath)).toBe(false);
			} finally {
				client.close();
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 90_000);

	it("attaches to a session whose transcript is over 1 MiB", async () => {
		await withHeadlessPi(async (agent) => {
			const { daemon, client, runtimeDir } = await startDaemon(agent, null);
			try {
				const started = await client.request("start_session", { cwd: agent.paths.workspaceDir });
				if (started.success !== true) throw new Error(JSON.stringify(started));
				const { session } = started.data as { session: Frame };
				const sessionId = session.sessionId as string;
				const runtimeInstanceId = session.runtimeInstanceId as string;
				expect((await client.request("attach_session", { sessionId, mode: "control" })).success).toBe(true);
				const longPrompt = `Read this: ${"x".repeat(1_500_000)}`;
				await client.request("session_rpc", {
					sessionId,
					runtimeInstanceId,
					command: { type: "prompt", message: longPrompt },
				});
				const request = await agent.waitForLlmRequest((item) => item.userMessages.includes(longPrompt));
				agent.respondToLlmRequest(
					request.id,
					fauxAssistantMessage([{ type: "text", text: "Read." }, fauxToolCall("end_turn", { reason: "done" })], {
						stopReason: "toolUse",
					}),
				);
				await client.waitForEvent(
					(event) => event.sessionId === sessionId && (event.event as Frame | undefined)?.type === "agent_end",
				);
				const observer = await ServerClient.connect(join(runtimeDir, "pi", "server.sock"));
				try {
					const attached = await observer.request("attach_session", { sessionId, mode: "observe" });
					expect(attached.success).toBe(true);
					const snapshot = (attached.data as { snapshot: Frame }).snapshot;
					expect(JSON.stringify(snapshot.get_messages)).toContain(longPrompt);
				} finally {
					observer.close();
				}
			} finally {
				client.close();
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 90_000);

	it("restarts over a stale socket, refuses a live one, and releases a worker that exits on its own", async () => {
		await withHeadlessPi(async (agent) => {
			const first = await startDaemon(agent, null);
			first.client.close();
			// A second daemon must not take over a socket that a running server answers on.
			const second = spawnDaemon(
				agent,
				first.runtimeDir,
				join(import.meta.dirname, "fixtures/headless-pi-provider-preload.ts"),
				join(import.meta.dirname, "../../src/cli.ts"),
			);
			const secondExit = await new Promise<number | null>((resolve) => second.daemon.once("exit", resolve));
			expect(secondExit).not.toBe(0);
			expect(second.stderr()).toMatch(/already running/);
			// SIGKILL leaves the socket file behind, as a crash would.
			await new Promise<void>((resolve) => {
				first.daemon.once("exit", () => resolve());
				first.daemon.kill("SIGKILL");
			});
			expect(existsSync(join(first.runtimeDir, "pi", "server.sock"))).toBe(true);
			const { daemon, client, runtimeDir } = await startDaemon(agent, null);
			try {
				// A cwd that does not exist here is refused, and the daemon keeps serving.
				expect(
					await client.request("start_session", { cwd: join(agent.paths.tempDir, "no-such-dir") }),
				).toMatchObject({ success: false, error: { code: "invalid_cwd" } });
				const started = await client.request("start_session", { cwd: agent.paths.workspaceDir });
				if (started.success !== true) throw new Error(JSON.stringify(started));
				const session = (started.data as { session: Frame }).session;
				const sessionId = session.sessionId as string;
				// A session stopped before any prompt still reports its ended summary.
				const empty = await client.request("start_session", { cwd: agent.paths.workspaceDir });
				if (empty.success !== true) throw new Error(JSON.stringify(empty));
				const emptySession = (empty.data as { session: Frame }).session;
				expect(
					await client.request("stop_session", {
						sessionId: emptySession.sessionId,
						runtimeInstanceId: emptySession.runtimeInstanceId,
					}),
				).toMatchObject({
					success: true,
					data: { session: { sessionId: emptySession.sessionId, status: "ended" } },
				});
				const workerPids = readFileSync(`/proc/${daemon.pid}/task/${daemon.pid}/children`, "utf8")
					.trim()
					.split(/\s+/)
					.map(Number);
				for (const pid of workerPids) process.kill(pid, "SIGKILL");
				const deadline = Date.now() + 10_000;
				while (Date.now() < deadline) {
					const owned = (await list(client)).some(
						(entry) => entry.sessionId === sessionId && entry.owner === "server",
					);
					if (!owned) break;
					await new Promise((resolve) => setTimeout(resolve, 50));
				}
				expect(await list(client)).not.toContainEqual(expect.objectContaining({ sessionId, owner: "server" }));
				const stopped = await client.request("stop_session", {
					sessionId,
					runtimeInstanceId: session.runtimeInstanceId,
				});
				expect(stopped).toMatchObject({ success: false, error: { code: "not_managed" } });
			} finally {
				client.close();
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 90_000);

	it("reads a corrupt owned-sessions file as empty and rewrites it on the next start", async () => {
		await withHeadlessPi(async (agent) => {
			const ownedPath = join(agent.paths.agentDir, "server-sessions.json");
			writeFileSync(ownedPath, '[{"sessionId": "trunc');
			const { daemon, client, runtimeDir } = await startDaemon(agent, null);
			try {
				const started = await client.request("start_session", { cwd: agent.paths.workspaceDir });
				expect(started.success).toBe(true);
				const session = (started.data as { session: Frame }).session;
				expect(JSON.parse(readFileSync(ownedPath, "utf8"))).toEqual([
					{ sessionId: session.sessionId, cwd: agent.paths.workspaceDir },
				]);
			} finally {
				client.close();
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 60_000);

	it("reopens the sessions it owned after a restart and continues an interrupted run, but not a stopped one", async () => {
		await withHeadlessPi(async (agent) => {
			const first = await startDaemon(agent, null);
			const start = async () => {
				const started = await first.client.request("start_session", { cwd: agent.paths.workspaceDir });
				if (started.success !== true) throw new Error(JSON.stringify(started));
				const session = (started.data as { session: Frame }).session;
				expect(
					(await first.client.request("attach_session", { sessionId: session.sessionId, mode: "control" }))
						.success,
				).toBe(true);
				return session;
			};
			const prompt = (session: Frame, message: string) =>
				first.client.request("session_rpc", {
					sessionId: session.sessionId,
					runtimeInstanceId: session.runtimeInstanceId,
					command: { type: "prompt", message },
				});
			let restarted: Awaited<ReturnType<typeof startDaemon>> | undefined;
			try {
				// Stopped after a finished turn: it stays ended.
				const stopped = await start();
				await prompt(stopped, "Stop me after this.");
				const done = await agent.waitForLlmRequest((item) => item.userMessages.includes("Stop me after this."));
				agent.respondToLlmRequest(
					done.id,
					fauxAssistantMessage([{ type: "text", text: "ok" }, fauxToolCall("end_turn", { reason: "done" })], {
						stopReason: "toolUse",
					}),
				);
				await first.client.waitForEvent(
					(event) =>
						event.sessionId === stopped.sessionId && (event.event as Frame | undefined)?.type === "agent_end",
				);
				expect(
					await first.client.request("stop_session", {
						sessionId: stopped.sessionId,
						runtimeInstanceId: stopped.runtimeInstanceId,
					}),
				).toMatchObject({ success: true });
				// Interrupted mid-run by the server's restart: it reopens and continues.
				const interrupted = await start();
				await prompt(interrupted, "Keep working across the restart.");
				const cut = await agent.waitForLlmRequest((item) =>
					item.userMessages.includes("Keep working across the restart."),
				);
				// A long tool call is running (the transcript has its assistant message) when the server stops.
				agent.respondToLlmRequest(
					cut.id,
					fauxAssistantMessage([fauxToolCall("bash", { command: "sleep 5" })], { stopReason: "toolUse" }),
				);
				await first.client.waitForEvent(
					(event) =>
						event.sessionId === interrupted.sessionId &&
						(event.event as Frame | undefined)?.type === "tool_execution_start",
				);
				first.client.close();
				await new Promise<void>((resolve) => {
					first.daemon.once("exit", () => resolve());
					first.daemon.kill("SIGTERM");
				});
				// List while the restored worker is loading, before its first get_state reply.
				restarted = await startDaemon(agent, null, { env: { PI_TEST_RPC_WORKER_STARTUP_DELAY_MS: "2000" } });
				expect(await list(restarted.client)).toContainEqual(
					expect.objectContaining({ sessionId: interrupted.sessionId, owner: "server", attachment: "rpc" }),
				);
				const resumed = await agent.waitForLlmRequest(
					(item) => item !== cut && item.userMessages.includes("Keep working across the restart."),
				);
				agent.respondToLlmRequest(
					resumed.id,
					fauxAssistantMessage([fauxToolCall("end_turn", { reason: "continued" })], { stopReason: "toolUse" }),
				);
				const sessions = await list(restarted.client);
				expect(sessions).toContainEqual(
					expect.objectContaining({ sessionId: interrupted.sessionId, owner: "server" }),
				);
				expect(sessions).toContainEqual(
					expect.objectContaining({ sessionId: stopped.sessionId, owner: "external", status: "ended" }),
				);
			} finally {
				first.client.close();
				if (restarted) {
					restarted.client.close();
					await stopDaemon(restarted.daemon, restarted.runtimeDir);
				}
				await stopDaemon(first.daemon, first.runtimeDir);
			}
		});
	}, 90_000);

	it("starts, attaches, streams, reconnects, answers questions, lists external sessions, and stops workers", async () => {
		await withHeadlessPi(async (agent) => {
			const { daemon, client, runtimeDir } = await startDaemon(agent);
			try {
				expect(statSync(join(runtimeDir, "pi")).mode & 0o777).toBe(0o700);
				expect(statSync(join(runtimeDir, "pi", "server.sock")).mode & 0o777).toBe(0o600);
				const hello = await client.request("hello", { version: 1 });
				expect(hello).toMatchObject({
					success: true,
					data: { questionStoreHost: FOREIGN_SUPERVISOR_HOST },
				});
				const foreignQuestion = await client.request("answer_question", {
					questionId: "a999",
					answers: { question: "answer" },
				});
				expect(foreignQuestion).toMatchObject({
					success: false,
					error: { code: "not_found", message: expect.stringContaining(FOREIGN_SUPERVISOR_HOST) },
				});
				const initialSessions = await list(client);
				expect(initialSessions).toContainEqual(
					expect.objectContaining({ sessionId: agent.sessionId, owner: "external" }),
				);

				const started = await client.request("start_session", {
					cwd: agent.paths.workspaceDir,
					name: "server-test",
				});
				if (started.success !== true) throw new Error(JSON.stringify(started));
				const { session } = started.data as { session: Frame };
				const sessionId = session.sessionId as string;
				const runtimeInstanceId = session.runtimeInstanceId as string;
				const attached = await client.request("attach_session", { sessionId, mode: "control" });
				expect(attached.success).toBe(true);
				const snapshot = attached.data as { runtimeInstanceId: string; snapshot: Frame };
				expect(snapshot.runtimeInstanceId).toBe(runtimeInstanceId);

				const prompt = client.request("session_rpc", {
					sessionId,
					runtimeInstanceId,
					command: { type: "prompt", id: "prompt-inner", message: "Describe the server test." },
				});
				await prompt;
				const request = await agent.waitForLlmRequest((item) =>
					item.userMessages.includes("Describe the server test."),
				);
				agent.respondToLlmRequest(
					request.id,
					fauxAssistantMessage(
						[
							{ type: "text", text: "Server test complete." },
							fauxToolCall("end_turn", { reason: "Server test complete" }),
						],
						{ stopReason: "toolUse" },
					),
				);
				await client.waitForEvent(
					(event) =>
						event.type === "session_event" &&
						event.sessionId === sessionId &&
						(event.event as Frame | undefined)?.type === "agent_end",
				);
				await client.request("detach_session", { sessionId, runtimeInstanceId });
				client.close();

				const reconnected = await ServerClient.connect(join(runtimeDir, "pi", "server.sock"));
				try {
					const afterDisconnect = await list(reconnected);
					expect(afterDisconnect).toContainEqual(
						expect.objectContaining({ sessionId, owner: "server", status: expect.any(String) }),
					);
					const reattached = await reconnected.request("attach_session", { sessionId, mode: "control" });
					expect(reattached.success).toBe(true);
					const restoredSnapshot = (reattached.data as { snapshot: Frame }).snapshot;
					expect(JSON.stringify(restoredSnapshot.get_messages)).toContain("Describe the server test.");

					const questionRpc = reconnected.request("session_rpc", {
						sessionId,
						runtimeInstanceId,
						command: { type: "prompt", message: "Ask the operator for a value." },
					});
					await questionRpc;
					const questionRequest = await agent.waitForLlmRequest((item) =>
						item.userMessages.includes("Ask the operator for a value."),
					);
					agent.respondToLlmRequest(
						questionRequest.id,
						fauxAssistantMessage(
							[
								fauxToolCall("ask_questions", {
									blocking: true,
									questions: [{ question: "Which value should I use?" }],
								}),
							],
							{ stopReason: "toolUse" },
						),
					);
					await reconnected.waitForEvent(
						(event) =>
							event.type === "session_event" &&
							(event.event as Frame | undefined)?.type === "extension_ui_request" &&
							(event.event as Frame | undefined)?.method === "questions",
					);
					const inbox = await reconnected.request("list_questions");
					const questions = (inbox.data as { questions: Frame[] }).questions;
					const directQuestion = questions.find(
						(entry) => entry.sessionId === sessionId && entry.state === "pending",
					);
					expect(directQuestion).toMatchObject({
						blocking: true,
						toolCallId: expect.any(String),
						answerable: true,
					});
					const answer = await reconnected.request("answer_question", {
						questionId: directQuestion?.questionId,
						answers: { "Which value should I use?": "42" },
					});
					expect(answer).toMatchObject({ success: true, data: { delivery: "accepted" } });
					const answerRetry = await reconnected.request("answer_question", {
						questionId: directQuestion?.questionId,
						answers: { "Which value should I use?": "42" },
					});
					expect(answerRetry).toMatchObject({ success: true, data: { delivery: "accepted" } });
					const conflictingAnswer = await reconnected.request("answer_question", {
						questionId: directQuestion?.questionId,
						answers: { "Which value should I use?": "43" },
					});
					expect(conflictingAnswer).toMatchObject({ success: false, error: { code: "already_resolved" } });
					await reconnected.waitForEvent(
						(event) =>
							event.type === "question_updated" &&
							(event.question as Frame | undefined)?.questionId === directQuestion?.questionId &&
							(event.question as Frame | undefined)?.state === "answered",
					);
					const followUp = await agent.waitForLlmRequest((item) => JSON.stringify(item.messages).includes("42"));
					agent.respondToLlmRequest(
						followUp.id,
						fauxAssistantMessage(
							[{ type: "text", text: "I used 42." }, fauxToolCall("end_turn", { reason: "Answered with 42" })],
							{ stopReason: "toolUse" },
						),
					);
					await reconnected.waitForEvent(
						(event) => event.type === "session_event" && (event.event as Frame | undefined)?.type === "agent_end",
					);
					await reconnected.request("detach_session", { sessionId, runtimeInstanceId });
					const stopped = await reconnected.request("stop_session", { sessionId, runtimeInstanceId });
					expect(stopped).toMatchObject({
						success: true,
						data: { session: { sessionId, status: "ended", owner: "external" } },
					});
					const visibleSessions = await list(reconnected);
					expect(visibleSessions).toContainEqual(
						expect.objectContaining({ sessionId, status: "ended", owner: "external" }),
					);
					const currentSessions = await reconnected.request("list_sessions", { includeEnded: false });
					expect(
						(currentSessions.data as { sessions: Frame[] }).sessions.some(
							(entry) => entry.sessionId === sessionId,
						),
					).toBe(false);
					const reattachEnded = await reconnected.request("attach_session", { sessionId, mode: "observe" });
					expect(reattachEnded).toMatchObject({ success: false, error: { code: "not_running" } });
				} finally {
					reconnected.close();
				}
			} finally {
				client.close();
				await stopDaemon(daemon, runtimeDir);
			}
		});
	}, 120_000);

	it("routes a hub to a linked spoke: machines, tagged events, stale offline snapshot, reconnect, answers", async () => {
		await withHeadlessPi(async (hubAgent) => {
			await withHeadlessPi(async (spokeAgent) => {
				const hub = await startDaemon(hubAgent, null, { hostId: "hub-id", hub: "hub-id" });
				const hubCommand = localHubCommand(hub.runtimeDir);
				const startSpoke = () => startDaemon(spokeAgent, null, { hostId: "spoke-id", hub: "hub-id", hubCommand });
				const client = hub.client;
				const poll = async <T>(read: () => Promise<T | undefined>, what: string): Promise<T> => {
					const deadline = Date.now() + 30_000;
					while (Date.now() < deadline) {
						const value = await read();
						if (value !== undefined) return value;
						await new Promise((resolve) => setTimeout(resolve, 50));
					}
					throw new Error(`Timed out waiting for ${what}`);
				};
				const machines = async () =>
					((await client.request("list_machines")).data as { machines: Frame[] }).machines;
				const spokeStatus = (status: string) =>
					poll(async () => ((await machines())[1]?.status === status ? true : undefined), `spoke ${status}`);
				const aggregated = async (type: "list_sessions" | "list_questions", fields: Frame = {}) => {
					const response = await client.request(type, fields);
					return (response.data as Record<string, Frame[]>)[type === "list_sessions" ? "sessions" : "questions"];
				};
				const findSession = (sessionId: string, stale: boolean) =>
					poll(
						async () =>
							(await aggregated("list_sessions")).find(
								(entry) =>
									entry.sessionId === sessionId && entry.hostId === "spoke-id" && entry.stale === stale,
							),
						`${sessionId} stale=${stale}`,
					);
				let spoke = await startSpoke();
				try {
					expect(await client.request("hello", { version: 1 })).toMatchObject({
						data: { hostId: "hub-id", features: expect.arrayContaining(["machines"]) },
					});
					await spokeStatus("online");
					expect(await machines()).toEqual([
						expect.objectContaining({ hostId: "hub-id", status: "online" }),
						expect.objectContaining({
							hostId: "spoke-id",
							status: "online",
							serverInstanceId: expect.any(String),
						}),
					]);

					const started = await client.request("start_session", {
						hostId: "spoke-id",
						cwd: spokeAgent.paths.workspaceDir,
					});
					expect(started).toMatchObject({ success: true, command: "start_session", hostId: "spoke-id" });
					const firstSession = (started.data as { session: Frame }).session;
					const firstId = firstSession.sessionId as string;
					const firstRuntime = firstSession.runtimeInstanceId as string;
					const attached = await client.request("attach_session", {
						hostId: "spoke-id",
						sessionId: firstId,
						mode: "control",
					});
					expect(attached).toMatchObject({
						success: true,
						hostId: "spoke-id",
						data: { runtimeInstanceId: firstRuntime },
					});
					const prompt = await client.request("session_rpc", {
						hostId: "spoke-id",
						sessionId: firstId,
						runtimeInstanceId: firstRuntime,
						command: { type: "prompt", id: "hub-prompt", message: "Reply through the hub." },
					});
					expect(prompt).toMatchObject({
						success: true,
						hostId: "spoke-id",
						data: { response: { id: "hub-prompt" } },
					});
					const request = await spokeAgent.waitForLlmRequest((item) =>
						item.userMessages.includes("Reply through the hub."),
					);
					spokeAgent.respondToLlmRequest(
						request.id,
						fauxAssistantMessage(
							[
								{ type: "text", text: "Hub route works." },
								fauxToolCall("end_turn", { reason: "Hub route works" }),
							],
							{ stopReason: "toolUse" },
						),
					);
					await client.waitForEvent(
						(event) =>
							event.type === "session_event" &&
							event.hostId === "spoke-id" &&
							event.sessionId === firstId &&
							JSON.stringify(event.event).includes("Hub route works."),
					);
					await client.waitForEvent(
						(event) =>
							event.type === "session_event" &&
							event.hostId === "spoke-id" &&
							(event.event as Frame).type === "agent_end",
					);
					// No hostId: every machine; the hub's own id is the same as no forwarding.
					await findSession(firstId, false);
					expect(await aggregated("list_sessions")).toContainEqual(
						expect.objectContaining({ sessionId: hubAgent.sessionId, hostId: "hub-id" }),
					);
					const hubOnly = await aggregated("list_sessions", { hostId: "hub-id" });
					expect(hubOnly.length).toBeGreaterThan(0);
					expect(hubOnly.every((entry) => entry.hostId === "hub-id")).toBe(true);

					// A crashed spoke goes offline; its last snapshot stays, marked stale.
					await new Promise<void>((resolve) => {
						spoke.daemon.once("exit", () => resolve());
						spoke.daemon.kill("SIGKILL");
					});
					await spokeStatus("offline");
					expect(
						await client.waitForEvent(
							(event) => event.type === "machine_updated" && (event.machine as Frame).status === "offline",
						),
					).toMatchObject({
						machine: { hostId: "spoke-id", lastSeenAt: expect.any(String) },
					});
					expect(await machines()).toContainEqual({
						hostId: "spoke-id",
						status: "offline",
						lastSeenAt: expect.any(String),
						home: expect.any(String),
					});
					await findSession(firstId, true);
					expect(await client.request("list_sessions", { hostId: "spoke-id" })).toMatchObject({
						success: false,
						error: { code: "machine_offline" },
					});

					spoke.client.close();
					spoke = await startSpoke();
					await spokeStatus("online");
					await findSession(firstId, false);
					const fromSpoke = await client.request("list_sessions", { hostId: "spoke-id" });
					expect(fromSpoke).toMatchObject({ success: true, hostId: "spoke-id" });
					expect((fromSpoke.data as { sessions: Frame[] }).sessions).toContainEqual(
						expect.objectContaining({ sessionId: firstId, hostId: "spoke-id" }),
					);

					const questionSession = await client.request("start_session", {
						hostId: "spoke-id",
						cwd: spokeAgent.paths.workspaceDir,
					});
					const session = (questionSession.data as { session: Frame }).session;
					const sessionId = session.sessionId as string;
					const runtimeInstanceId = session.runtimeInstanceId as string;
					await client.request("attach_session", { hostId: "spoke-id", sessionId, mode: "control" });
					await client.request("session_rpc", {
						hostId: "spoke-id",
						sessionId,
						runtimeInstanceId,
						command: { type: "prompt", message: "Ask through the hub." },
					});
					const questionRequest = await spokeAgent.waitForLlmRequest((item) =>
						item.userMessages.includes("Ask through the hub."),
					);
					spokeAgent.respondToLlmRequest(
						questionRequest.id,
						fauxAssistantMessage(
							[fauxToolCall("ask_questions", { blocking: true, questions: [{ question: "Hub answer?" }] })],
							{ stopReason: "toolUse" },
						),
					);
					const question = await poll(
						async () =>
							(await aggregated("list_questions")).find(
								(item) => item.hostId === "spoke-id" && item.sessionId === sessionId,
							),
						"spoke question in the hub inbox",
					);
					expect(question).toMatchObject({ state: "pending", answerable: true, stale: false });
					const answer = await client.request("answer_question", {
						hostId: "spoke-id",
						questionId: question.questionId,
						answers: { "Hub answer?": "42" },
					});
					expect(answer).toMatchObject({ success: true, hostId: "spoke-id", data: { delivery: "accepted" } });
					const followUp = await spokeAgent.waitForLlmRequest((item) =>
						JSON.stringify(item.messages).includes("42"),
					);
					spokeAgent.respondToLlmRequest(
						followUp.id,
						fauxAssistantMessage([fauxToolCall("end_turn", { reason: "Answered 42" })], {
							stopReason: "toolUse",
						}),
					);
					await poll(
						async () =>
							(await aggregated("list_questions")).some((item) => item.questionId === question.questionId)
								? undefined
								: true,
						"answered question to leave the hub inbox",
					);
				} finally {
					client.close();
					spoke.client.close();
					await stopDaemon(spoke.daemon, spoke.runtimeDir);
					await stopDaemon(hub.daemon, hub.runtimeDir);
				}
			});
		});
	}, 180_000);
});
