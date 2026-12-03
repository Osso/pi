import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { getControlDbPath, writeSessionMetadata } from "../../src/core/session-control-db.ts";
import { type HeadlessPi, withHeadlessPi } from "./headless-pi.ts";
import { type Frame, type ServerClient, startDaemon, stopDaemon } from "./server-daemon-fixture.ts";

const executable = join(import.meta.dirname, "fixtures/server-worker-executable.mjs");

function indexTranscript(agent: HeadlessPi, id: string, headerId = id): string {
	const cwd = agent.paths.workspaceDir;
	const timestamp = new Date().toISOString();
	const sessionPath = join(agent.paths.sessionDir, `${id}.jsonl`);
	const header = { type: "session", version: 3, id: headerId, cwd, timestamp };
	writeFileSync(sessionPath, `${JSON.stringify(header)}\n`);
	writeSessionMetadata(getControlDbPath(agent.paths.agentDir), {
		id,
		cwd,
		sessionPath,
		createdAt: timestamp,
		modifiedAt: timestamp,
		messageCount: 0,
		firstMessage: "",
	});
	return sessionPath;
}

async function readWorkerState(client: ServerClient, sessionId: string): Promise<Frame> {
	const response = await client.request("attach_session", { sessionId, mode: "observe" });
	expect(response).toMatchObject({
		success: true,
		data: { session: { sessionId, owner: "server", attachment: "rpc" } },
	});
	return (response.data as { snapshot: { get_state: Frame } }).snapshot.get_state;
}

it("resumes and restores the mapped executable alongside a regular Pi worker", async () => {
	await withHeadlessPi(async (agent) => {
		const selected = "pilot:Rust";
		const ordinary = "pilot:rust";
		const path = indexTranscript(agent, selected);
		indexTranscript(agent, ordinary);
		const projectDir = join(agent.paths.workspaceDir, ".pi");
		mkdirSync(projectDir, { recursive: true });
		writeFileSync(
			join(projectDir, "settings.json"),
			JSON.stringify({ server: { workerExecutables: { [ordinary]: executable } } }),
		);
		const options = { workerExecutables: { [selected]: executable } };
		const expectedState = { sessionId: selected, sessionFile: path, args: ["--mode", "rpc", "--session", path] };
		const server = await startDaemon(agent, null, options);
		let first: Frame;
		try {
			const resume = (resumeSessionId: string) =>
				server.client.request("start_session", {
					cwd: agent.paths.workspaceDir,
					resumeSessionId,
					executable,
					workerExecutable: executable,
				});
			expect(await resume(selected)).toMatchObject({ success: true });
			expect(await resume(ordinary)).toMatchObject({ success: true });
			expect(await readWorkerState(server.client, ordinary)).toMatchObject({
				sessionId: ordinary,
				model: { id: "headless-faux-1" },
			});
			first = await readWorkerState(server.client, selected);
			expect(first).toMatchObject(expectedState);
			expect(await resume(selected)).toMatchObject({ success: false, error: { code: "already_running" } });
		} finally {
			server.client.close();
			await stopDaemon(server.daemon, server.runtimeDir);
		}
		const restarted = await startDaemon(agent, null, options);
		try {
			const restored = await readWorkerState(restarted.client, selected);
			expect(restored).toMatchObject(expectedState);
			expect(restored.pid).not.toBe(first.pid);
		} finally {
			restarted.client.close();
			await stopDaemon(restarted.daemon, restarted.runtimeDir);
		}
	});
}, 90_000);

it("rejects unknown IDs, missing executables and mismatched worker IDs without fallback", async () => {
	await withHeadlessPi(async (agent) => {
		indexTranscript(agent, "missing");
		indexTranscript(agent, "mismatch", "wrong");
		indexTranscript(agent, "no-interpreter");
		const noInterpreter = join(agent.paths.tempDir, "no-interpreter");
		writeFileSync(noInterpreter, "# Plain text with no shebang.\n", { mode: 0o700 });
		const { client, daemon, runtimeDir } = await startDaemon(agent, null, {
			workerExecutables: {
				unknown: executable,
				missing: join(agent.paths.tempDir, "absent"),
				mismatch: executable,
				"no-interpreter": noInterpreter,
			},
		});
		const resume = (resumeSessionId: string) =>
			client.request("start_session", { cwd: agent.paths.workspaceDir, resumeSessionId });
		try {
			const fresh = await client.request("start_session", {
				cwd: agent.paths.workspaceDir,
				sessionId: "mismatch",
				executable,
			});
			expect(fresh).toMatchObject({
				success: true,
				data: { session: { owner: "server", sessionId: expect.any(String) } },
			});
			const freshId = (fresh.data as { session: { sessionId: string } }).session.sessionId;
			expect(freshId).not.toBe("mismatch");
			expect(await readWorkerState(client, freshId)).toMatchObject({ model: { id: "headless-faux-1" } });
			expect(await resume("unknown")).toMatchObject({ success: false, error: { code: "not_found" } });
			expect(await resume("missing")).toMatchObject({ success: false, error: { code: "server_error" } });
			expect(await resume("no-interpreter")).toMatchObject({
				success: false,
				error: { code: "server_error", message: expect.stringContaining("ENOEXEC") },
			});
			expect(await resume("mismatch")).toMatchObject({
				success: false,
				error: { message: "Resumed worker opened wrong, expected mismatch" },
			});
		} finally {
			client.close();
			await stopDaemon(daemon, runtimeDir);
		}
	});
}, 60_000);

it("rejects a relative executable for an unused ID at daemon startup", async () => {
	await withHeadlessPi(async (agent) => {
		const launch = async () => {
			const server = await startDaemon(agent, null, { workerExecutables: { unused: "bin/pi" } });
			server.client.close();
			await stopDaemon(server.daemon, server.runtimeDir);
		};
		await expect(launch()).rejects.toThrow('server.workerExecutables["unused"] must be an absolute executable path');
	});
}, 60_000);
