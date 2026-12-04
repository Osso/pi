import { ChildProcess } from "node:child_process";
import { PassThrough } from "node:stream";
import { fauxAssistantMessage } from "@earendil-works/pi-ai/compat";
import { expect, it } from "vitest";
import { type Client, handleCommand, type Worker } from "../src/cli/server-command.ts";
import { parseWorkerLine } from "../src/cli/server-worker.ts";
import { attachJsonlLineReader, serializeJsonLine } from "../src/modes/rpc/jsonl.ts";

it("replays assistant updates and completion in the same stdout chunk as attach history", async () => {
	const sessionId = "session-batch";
	const partial = fauxAssistantMessage("First part");
	const completed = { ...partial, content: [{ type: "text", text: "First part, then the rest." }] };
	const completedPayload = { role: "assistant", timestamp: partial.timestamp, content: completed.content };
	const history = { messages: [], toolCallStarts: {}, streamingMessage: partial };
	const dialog = { type: "extension_ui_request", method: "confirm", id: "release", title: "Reply paused" };
	const dismiss = { type: "extension_ui_dismiss", id: dialog.id };
	const update = {
		type: "message_update",
		message: completed,
		assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: ", then the rest.", partial: completed },
	};
	const end = { type: "message_end", message: completed };

	const child = new ChildProcess();
	const stdin = new PassThrough();
	const stdout = new PassThrough();
	child.stdin = stdin;
	const worker: Worker = {
		child,
		sessionId,
		name: null,
		cwd: process.cwd(),
		runtimeInstanceId: "runtime-batch",
		turn: { busy: true, since: "2026-12-04T00:00:00Z" },
		sequence: 0,
		requestNumber: 0,
		pending: new Map(),
		clients: new Set(),
		directQuestions: new Map(),
		answeredDirectQuestions: new Map(),
		pendingDialogs: new Map(),
		stderr: "",
	};
	const replies = { get_state: { isStreaming: true }, get_messages: history, get_agents: { agents: [] } };
	const detachStdout = attachJsonlLineReader(stdout, (line) => parseWorkerLine(worker, line));
	const detachStdin = attachJsonlLineReader(stdin, (line) => {
		const { id, type } = JSON.parse(line) as { id: string; type: keyof typeof replies };
		const response = { type: "response", id, command: type, success: true, data: replies[type] };
		const frames = type === "get_messages" ? [dialog, response, dismiss, update, end] : [response];
		stdout.write(frames.map(serializeJsonLine).join(""));
	});

	const frames: unknown[] = [];
	const client: Client = { send: (frame) => frames.push(frame), attachments: new Map(), subscriptions: new Set() };
	try {
		await handleCommand({ type: "attach_session", id: "attach", mode: "observe", sessionId }, client, {
			workers: new Map([[sessionId, worker]]),
			workerExecutables: new Map(),
			serverInstanceId: "server-batch",
			revisions: { questions: 0, sessions: 0 },
			publishUpdates: () => {},
			allowRemoteExecution: false,
		});
		expect(frames).toMatchObject([
			{ type: "session_event", sessionId, sequence: 2, event: dismiss },
			{
				type: "session_event",
				sessionId,
				sequence: 3,
				event: { type: "message_update", message: completedPayload },
			},
			{ type: "session_event", sessionId, sequence: 4, event: { type: "message_end", message: completedPayload } },
			{
				type: "response",
				id: "attach",
				success: true,
				data: {
					firstSequence: 2,
					snapshot: {
						get_messages: {
							messages: [],
							streamingMessage: { role: "assistant", timestamp: partial.timestamp, content: partial.content },
						},
						pending_dialogs: [dialog],
					},
				},
			},
		]);
	} finally {
		detachStdin();
		detachStdout();
		stdin.destroy();
		stdout.destroy();
	}
});
