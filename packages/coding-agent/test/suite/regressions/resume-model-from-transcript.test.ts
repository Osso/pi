import { writeFileSync } from "node:fs";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai/compat";
import { expect, it } from "vitest";
import type { SessionMessageEntry } from "../../../src/core/session-manager.ts";
import { type HeadlessPi, withHeadlessPi } from "../headless-pi.ts";

// A session whose model was never selected explicitly has no model in session metadata and no model_change entry.
// The configured default can change (or vanish from models.json) before it is resumed.
const DEFAULT_MODEL_SETTINGS = { defaultProvider: "headless-faux", defaultModel: "headless-faux-1" };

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
			agent.respondToLlmRequest(
				request.id,
				fauxAssistantMessage(fauxToolCall("end_turn", { reason: "answered" }, { id: "end-resumed" }), {
					stopReason: "toolUse",
				}),
			);
			await agent.waitForSessionEntry(
				null,
				(entry) =>
					entry.type === "message" &&
					entry.message.role === "toolResult" &&
					entry.message.toolCallId === "end-resumed",
			);
		},
		{ model: false, settings: DEFAULT_MODEL_SETTINGS },
	);
}, 30_000);

it("refuses to resume on another model when the session's model is no longer available", async () => {
	await withHeadlessPi(
		async (agent) => {
			await agent.crash();
			writeTranscriptAnsweredBy(agent, "headless-faux", "headless-faux-retired");

			await expect(agent.restart()).rejects.toThrow(
				"Could not restore model headless-faux/headless-faux-retired: it is not in the model registry",
			);
		},
		{ model: false, settings: DEFAULT_MODEL_SETTINGS },
	);
}, 30_000);
