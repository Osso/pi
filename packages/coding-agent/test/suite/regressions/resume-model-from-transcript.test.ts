import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/compat";
import { expect, it } from "vitest";
import type { SessionMessageEntry } from "../../../src/core/session-manager.ts";
import { type HeadlessPi, withHeadlessPi } from "../headless-pi.ts";

// A session whose model was never selected explicitly has no model in session metadata and no model_change entry.
// The configured default can change (or vanish from models.json) before it is resumed.
const DEFAULT_MODEL_SETTINGS = { defaultProvider: "headless-faux", defaultModel: "headless-faux-1" };
const RETIRED_MODEL_ERROR =
	"Could not restore model headless-faux/headless-faux-retired: it is not in the model registry. Select a model.";

function writeTranscriptAnsweredBy(agent: HeadlessPi, provider: string, model: string): void {
	const user: SessionMessageEntry = {
		type: "message",
		id: "user-1",
		parentId: null,
		timestamp: "2026-11-28T21:48:00.000Z",
		message: { role: "user", content: "first question", timestamp: 1 },
	};
	const assistant: SessionMessageEntry = {
		type: "message",
		id: "assistant-1",
		parentId: "user-1",
		timestamp: "2026-11-28T21:48:01.000Z",
		message: { ...fauxAssistantMessage("first answer", { timestamp: 2 }), api: "headless-faux", provider, model },
	};
	const header = {
		type: "session",
		version: 3,
		id: agent.sessionId,
		timestamp: "2026-11-28T21:47:48.000Z",
		cwd: agent.paths.workspaceDir,
	};
	writeFileSync(agent.sessionFile, `${[header, user, assistant].map((entry) => JSON.stringify(entry)).join("\n")}\n`);
}

it("resumes a session without a stored model on the model of its last assistant message", async () => {
	await withHeadlessPi(
		async (agent) => {
			await agent.crash();
			writeTranscriptAnsweredBy(agent, "headless-faux", "headless-faux-reasoning");
			expect(agent.readSessionMetadata(null).modelId).toBeUndefined();

			await agent.restart();

			expect(await agent.send({ type: "get_state" })).toMatchObject({
				success: true,
				data: { model: { provider: "headless-faux", id: "headless-faux-reasoning" } },
			});
			await agent.send({ type: "prompt", message: "second question" });
			const request = await agent.waitForLlmRequest((candidate) => candidate.agentId === null);
			expect(request.modelId).toBe("headless-faux-reasoning");
			await answerWithEndTurn(agent, request.id, "end-resumed");
		},
		{ model: false, settings: DEFAULT_MODEL_SETTINGS },
	);
}, 30_000);

function answerWithEndTurn(agent: HeadlessPi, requestId: string, toolCallId: string): Promise<unknown> {
	agent.respondToLlmRequest(
		requestId,
		fauxAssistantMessage(fauxToolCall("end_turn", { reason: "answered" }, { id: toolCallId }), {
			stopReason: "toolUse",
		}),
	);
	return agent.waitForSessionEntry(
		null,
		(entry) =>
			entry.type === "message" && entry.message.role === "toolResult" && entry.message.toolCallId === toolCallId,
	);
}

it("starts an RPC worker without a model when the session's model is no longer available, until set_model", async () => {
	await withHeadlessPi(
		async (agent) => {
			await agent.crash();
			writeTranscriptAnsweredBy(agent, "headless-faux", "headless-faux-retired");

			await agent.restart();

			const state = await agent.send({ type: "get_state" });
			expect(state).toMatchObject({ success: true, data: { modelError: RETIRED_MODEL_ERROR } });
			expect(state.success && state.command === "get_state" && state.data.model).toBeUndefined();
			expect(await agent.send({ type: "prompt", message: "second question" })).toMatchObject({
				success: false,
				error: RETIRED_MODEL_ERROR,
			});

			expect(
				await agent.send({ type: "set_model", provider: "headless-faux", modelId: "headless-faux-reasoning" }),
			).toMatchObject({ success: true });
			const selected = await agent.send({ type: "get_state" });
			expect(selected).toMatchObject({
				success: true,
				data: { model: { provider: "headless-faux", id: "headless-faux-reasoning" } },
			});
			expect(selected.success && selected.command === "get_state" && selected.data.modelError).toBeUndefined();
			expect(await agent.send({ type: "prompt", message: "second question" })).toMatchObject({ success: true });
			const request = await agent.waitForLlmRequest((candidate) => candidate.agentId === null);
			expect(request.modelId).toBe("headless-faux-reasoning");
			expect(request.userMessages).toContain("second question");
			await answerWithEndTurn(agent, request.id, "end-selected");
		},
		{ model: false, settings: DEFAULT_MODEL_SETTINGS },
	);
}, 30_000);

it("exits in print mode when the session's model is no longer available", async () => {
	await withHeadlessPi(
		async (agent) => {
			await agent.crash();
			writeTranscriptAnsweredBy(agent, "headless-faux", "headless-faux-retired");

			const preloadPath = join(import.meta.dirname, "..", "fixtures", "headless-pi-provider-preload.ts");
			const cliPath = join(import.meta.dirname, "..", "..", "..", "src", "cli.ts");
			const run = spawnSync(
				"node",
				[
					...["--experimental-strip-types", "--import", pathToFileURL(preloadPath).href, cliPath],
					...["--session", agent.sessionFile, "--no-context-files", "--no-skills", "--no-themes"],
					...["-p", "second question"],
				],
				{
					cwd: agent.paths.workspaceDir,
					encoding: "utf8",
					timeout: 25_000,
					env: {
						...process.env,
						PI_CODING_AGENT_DIR: agent.paths.agentDir,
						PI_CODING_AGENT_STATE_DIR: agent.paths.agentDir,
						PI_CODING_AGENT_SESSION_DIR: agent.paths.sessionDir,
						// The process exits before any model request; no provider listens here.
						PI_HEADLESS_PROVIDER_SOCKET: join(agent.paths.tempDir, "no-provider.sock"),
					},
				},
			);

			expect(run.status).toBe(1);
			expect(run.stderr).toContain(RETIRED_MODEL_ERROR);
			expect(run.stdout).toBe("");
		},
		{ model: false, settings: DEFAULT_MODEL_SETTINGS },
	);
}, 30_000);
