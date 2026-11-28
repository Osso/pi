import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AuthStorage } from "../src/core/auth-storage.ts";
import { DefaultResourceLoader } from "../src/core/resource-loader.ts";
import { createAgentSession } from "../src/core/sdk.ts";
import { SessionManager } from "../src/core/session-manager.ts";
import { SettingsManager } from "../src/core/settings-manager.ts";

/** Anthropic Messages server that records each request body and rejects it. */
async function startRecordingServer(): Promise<{ server: Server; baseUrl: string; bodies: Record<string, unknown>[] }> {
	const bodies: Record<string, unknown>[] = [];
	const server = createServer((req, res) => {
		let raw = "";
		req.on("data", (chunk: Buffer) => {
			raw += chunk.toString();
		});
		req.on("end", () => {
			bodies.push(JSON.parse(raw) as Record<string, unknown>);
			res.writeHead(400, { "content-type": "application/json" });
			res.end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "recorded" } }));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;
	return { server, baseUrl: `http://127.0.0.1:${port}`, bodies };
}

function writeProxyModels(agentDir: string, baseUrl: string, adaptiveMetadata: Record<string, unknown>): void {
	const model = {
		id: "claude-opus-5-5",
		api: "anthropic-messages",
		reasoning: true,
		baseUrl,
		input: ["text"],
		contextWindow: 1_000_000,
		maxTokens: 128_000,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		...adaptiveMetadata,
	};
	const config = { providers: { proxy: { baseUrl, api: "anthropic-messages", apiKey: "test-key", models: [model] } } };
	writeFileSync(join(agentDir, "models.json"), JSON.stringify(config));
}

describe("AgentSession reload applies models.json to the current model", () => {
	let tempDir: string;
	let agentDir: string;
	let recorder: Awaited<ReturnType<typeof startRecordingServer>>;

	beforeEach(async () => {
		tempDir = mkdtempSync(join(tmpdir(), "pi-reload-models-json-"));
		agentDir = join(tempDir, "agent");
		mkdirSync(agentDir, { recursive: true });
		recorder = await startRecordingServer();
	});

	afterEach(async () => {
		await new Promise<void>((resolve) => recorder.server.close(() => resolve()));
		rmSync(tempDir, { recursive: true, force: true });
	});

	it("sends adaptive summarized thinking after models.json gains forceAdaptiveThinking and off: null", async () => {
		writeProxyModels(agentDir, recorder.baseUrl, {});
		writeFileSync(
			join(agentDir, "settings.json"),
			JSON.stringify({ defaultProvider: "proxy", defaultModel: "claude-opus-5-5", defaultThinkingLevel: "off" }),
		);
		const settingsManager = SettingsManager.create(tempDir, agentDir);
		const resourceLoader = new DefaultResourceLoader({ cwd: tempDir, agentDir, settingsManager });
		await resourceLoader.reload();
		const { session } = await createAgentSession({
			cwd: tempDir,
			agentDir,
			settingsManager,
			sessionManager: SessionManager.inMemory(),
			authStorage: AuthStorage.create(join(agentDir, "auth.json")),
			resourceLoader,
		});

		try {
			await session.prompt("hello");
			expect(session.thinkingLevel).toBe("off");
			expect(recorder.bodies.at(-1)?.thinking).toEqual({ type: "disabled" });

			writeProxyModels(agentDir, recorder.baseUrl, {
				compat: { forceAdaptiveThinking: true, supportsTemperature: false },
				thinkingLevelMap: { off: null, minimal: null, low: "low", medium: "medium", high: "high" },
			});
			await session.reload();
			await session.prompt("hello again");

			expect(session.thinkingLevel).toBe("low");
			const body = recorder.bodies.at(-1);
			expect(body?.thinking).toEqual({ type: "adaptive", display: "summarized" });
			expect(body?.output_config).toEqual({ effort: "low" });
		} finally {
			session.dispose();
		}
	});
});
