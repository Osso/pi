import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fauxAssistantMessage } from "@earendil-works/pi-ai/compat";
import { expect, it } from "vitest";
import {
	type CreateAgentSessionRuntimeFactory,
	createAgentSessionFromServices,
	createAgentSessionRuntime,
	createAgentSessionServices,
} from "../../../src/core/agent-session-runtime.ts";
import { SessionManager } from "../../../src/core/session-manager.ts";
import { createHarness } from "../harness.ts";

async function withRuntimeFixture(
	use: (fixture: {
		runtime: Awaited<ReturnType<typeof createAgentSessionRuntime>>;
		controlDbPath: string;
		replacementDbPath: () => string | undefined;
	}) => Promise<void>,
): Promise<void> {
	const harness = await createHarness({ persistedSession: true });
	const { tempDir, sessionManager, authStorage } = harness;
	const controlDbPath = join(tempDir, "explicit-control.sqlite");
	sessionManager.setMetadataControlDbPath(controlDbPath);
	let reopenedDbPath: string | undefined;
	const createRuntime: CreateAgentSessionRuntimeFactory = async ({
		cwd,
		agentDir,
		sessionManager,
		sessionStartEvent,
	}) => {
		if (sessionStartEvent) reopenedDbPath = sessionManager.getMetadataControlDbPath();
		const services = await createAgentSessionServices({
			cwd,
			agentDir,
			authStorage,
			resourceLoaderOptions: { noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true },
		});
		return {
			...(await createAgentSessionFromServices({
				services,
				sessionManager,
				sessionStartEvent,
				model: harness.getModel(),
			})),
			services,
			diagnostics: services.diagnostics,
		};
	};
	try {
		const runtime = await createAgentSessionRuntime(createRuntime, {
			cwd: tempDir,
			agentDir: tempDir,
			sessionManager,
		});
		try {
			await use({ runtime, controlDbPath, replacementDbPath: () => reopenedDbPath });
		} finally {
			await runtime.dispose();
		}
	} finally {
		harness.cleanup();
	}
}

it("uses the explicit control database when starting the replacement runtime for a persisted fork", async () => {
	await withRuntimeFixture(async ({ runtime, controlDbPath, replacementDbPath }) => {
		const source = runtime.session.sessionManager;
		source.appendMessage({ role: "user", content: "Keep this in the fork", timestamp: 1 });
		const entryId = source.appendMessage(fauxAssistantMessage("Fork from this reply"));
		const sourceFile = source.getSessionFile();

		expect(await runtime.fork(entryId, { position: "at" })).toEqual({ cancelled: false });

		expect(runtime.session.sessionManager.getHeader()?.parentSession).toBe(sourceFile);
		expect(replacementDbPath()).toBe(controlDbPath);
	});
});

it("imports an in-place transcript using the indexed cwd when its header cwd no longer exists", async () => {
	await withRuntimeFixture(async ({ runtime, controlDbPath }) => {
		const selectedCwd = join(runtime.cwd, "new-workspace");
		mkdirSync(selectedCwd);
		const source = SessionManager.create(
			join(runtime.cwd, "deleted-workspace"),
			runtime.session.sessionManager.getSessionDir(),
		);
		source.setMetadataControlDbPath(controlDbPath, { cwdOverride: selectedCwd });
		source.persistForRecovery();
		const sourceFile = source.getSessionFile();
		if (!sourceFile) throw new Error("Expected persisted import transcript");

		await expect(runtime.importFromJsonl(sourceFile)).resolves.toEqual({ cancelled: false });

		expect(runtime.session.sessionFile).toBe(sourceFile);
		expect(runtime.session.sessionManager.getSessionId()).toBe(source.getSessionId());
		expect(runtime.cwd).toBe(selectedCwd);
	});
});
