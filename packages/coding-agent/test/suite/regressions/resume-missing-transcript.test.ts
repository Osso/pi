import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, rmSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { getControlDbPath, readSessionMetadata } from "../../../src/core/session-control-db.ts";
import { SessionManager } from "../../../src/core/session-manager.ts";
import { createHeadlessPaths, runWithCleanup } from "../headless-pi.ts";

it.skipIf(process.platform === "win32")(
	"keeps the indexed session and picker open when the selected transcript is missing",
	async () => {
		const paths = createHeadlessPaths();
		const dbPath = getControlDbPath(paths.agentDir);
		const preview = "Indexed session with missing transcript";
		const session = SessionManager.create(paths.workspaceDir, paths.sessionDir);
		session.setMetadataControlDbPath(dbPath);
		session.appendMessage({ role: "user", content: preview, timestamp: Date.now() });
		session.persistForRecovery();
		const sessionPath = session.getSessionFile();
		if (!sessionPath) throw new Error("Missing fixture transcript path");
		const originalRow = readSessionMetadata(dbPath, sessionPath);
		expect(originalRow).toMatchObject({ id: session.getSessionId(), firstMessage: preview });
		unlinkSync(sessionPath);

		const bridge = spawn(
			"python3",
			[
				join(import.meta.dirname, "../fixtures/interactive-pty-bridge.py"),
				"24",
				"120",
				process.execPath,
				join(import.meta.dirname, "../../../src/cli.ts"),
				"--resume",
				"--session-dir",
				paths.sessionDir,
				"--no-approve",
				"--no-extensions",
				"--no-skills",
				"--no-themes",
				"--no-context-files",
			],
			{
				cwd: paths.workspaceDir,
				env: {
					...process.env,
					PI_CODING_AGENT_DIR: paths.agentDir,
					PI_CODING_AGENT_STATE_DIR: paths.agentDir,
					PI_OFFLINE: "1",
					TERM: "xterm-256color",
				},
			},
		);
		const closed = once(bridge, "close");
		let output = "";
		bridge.stdout.setEncoding("utf8").on("data", (text: string) => {
			output += text;
		});
		bridge.stderr.setEncoding("utf8").on("data", (text: string) => {
			output += text;
		});
		await runWithCleanup(
			async () => {
				const timeout = 15_000;
				const missingError = "Session transcript is missing";
				await vi.waitFor(() => expect(output).toContain(preview), { timeout });
				bridge.stdin.write("\r");
				await vi.waitFor(
					() =>
						expect(
							output.includes(missingError) || readSessionMetadata(dbPath, sessionPath)?.id !== originalRow?.id,
						).toBe(true),
					{ timeout },
				);
				expect(readSessionMetadata(dbPath, sessionPath)).toEqual(originalRow);
				expect(output).toContain(missingError);
				expect(existsSync(sessionPath)).toBe(false);
				bridge.stdin.write("\x1b");
				await vi.waitFor(() => expect(bridge.exitCode).toBe(0), { timeout });
				expect(output).toContain("No session selected");
				expect(readSessionMetadata(dbPath, sessionPath)).toEqual(originalRow);
			},
			async () => {
				bridge.stdin.end();
				await closed;
				rmSync(paths.tempDir, { recursive: true, force: true });
			},
		);
	},
	40_000,
);
