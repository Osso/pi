import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ENV_AGENT_DIR } from "../src/config.ts";

const cliPath = resolve(__dirname, "../src/cli.ts");
const tempDirs: string[] = [];

afterEach(() => {
	for (const dir of tempDirs.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

function createTempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "pi-runtime-inventory-"));
	tempDirs.push(dir);
	return dir;
}

async function runCli(
	args: string[],
	options?: {
		projectExtension?: boolean;
		captureCommands?: boolean;
		brokenGlobalExtension?: boolean;
		globalSettings?: Record<string, unknown>;
		projectSettings?: Record<string, unknown>;
	},
): Promise<{ stdout: string; stderr: string; code: number | null; commands?: string[] }> {
	const tempRoot = createTempDir();
	const agentDir = join(tempRoot, "agent");
	const projectDir = join(tempRoot, "project");
	mkdirSync(agentDir, { recursive: true });
	mkdirSync(projectDir, { recursive: true });
	const commandsPath = join(tempRoot, "commands.json");
	if (options?.captureCommands) {
		const globalExtensions = join(agentDir, "extensions");
		mkdirSync(globalExtensions);
		await writeFile(
			join(globalExtensions, "capture-commands.ts"),
			`import { writeFileSync } from "node:fs";
export default function(pi) {
	pi.on("session_start", () => {
		writeFileSync(${JSON.stringify(commandsPath)}, JSON.stringify(pi.getCommands().map(command => command.name)));
	});
}
`,
			"utf8",
		);
	}
	if (options?.brokenGlobalExtension) {
		const globalExtensions = join(agentDir, "extensions");
		mkdirSync(globalExtensions, { recursive: true });
		await writeFile(
			join(globalExtensions, "broken.ts"),
			'export default function() { throw new Error("fixture startup failed"); }\n',
			"utf8",
		);
	}
	if (options?.globalSettings) {
		await writeFile(join(agentDir, "settings.json"), JSON.stringify(options.globalSettings, null, 2), "utf8");
	}
	if (options?.projectSettings) {
		const projectConfigDir = join(projectDir, ".pi");
		mkdirSync(projectConfigDir, { recursive: true });
		await writeFile(
			join(projectConfigDir, "settings.json"),
			JSON.stringify(options.projectSettings, null, 2),
			"utf8",
		);
	}
	if (options?.projectExtension) {
		const projectExtensionsDir = join(projectDir, ".pi", "extensions");
		mkdirSync(projectExtensionsDir, { recursive: true });
		await writeFile(join(projectExtensionsDir, "project.ts"), "export default function() {}\n", "utf8");
	}

	return await new Promise((resolvePromise, reject) => {
		const child = spawn(process.execPath, ["--experimental-strip-types", cliPath, ...args], {
			cwd: projectDir,
			env: {
				...process.env,
				[ENV_AGENT_DIR]: agentDir,
				PI_OFFLINE: "1",
			},
			stdio: ["ignore", "pipe", "pipe"],
		});

		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (chunk) => {
			stdout += chunk.toString();
		});
		child.stderr.on("data", (chunk) => {
			stderr += chunk.toString();
		});
		child.on("error", reject);
		child.on("close", (code) => {
			resolvePromise({
				stdout,
				stderr,
				code,
				commands:
					options?.captureCommands && code === 0 ? JSON.parse(readFileSync(commandsPath, "utf8")) : undefined,
			});
		});
	});
}

describe("runtime inventory CLI", () => {
	it("loads first-party extensions by default", async () => {
		const result = await runCli(["extensions"]);

		expect(result.code).toBe(0);
		expect(result.stderr).toBe("");
		expect(result.stdout).toContain("approval-controls");
		expect(result.stdout).toContain("codex-daybreak");
		expect(result.stdout).toContain("codex-fast");
		expect(result.stdout).toContain("goal");
		expect(result.stdout).toContain("agents-core");
		expect(result.stdout).toContain("agent-viewer");
		expect(result.stdout).toContain("agents-mailbox");
		expect(result.stdout).toContain("run-plan");
		expect(result.stdout).toContain("safe");
		expect(result.stdout).toMatch(/^runtime\s+built-in\s+periodic-checks\s+1\s+0\s+2\s*$/m);
		expect(result.stdout).toMatch(/^runtime\s+built-in\s+exit-command\s+1\s+0\s+0\s*$/m);
	});

	it("discovers bundled exit and periodic-checks commands at runtime", async () => {
		const result = await runCli(["extensions"], { captureCommands: true });

		expect(result.code).toBe(0);
		expect(result.stderr).toBe("");
		expect(result.commands).toContain("exit");
		expect(result.commands).toContain("periodic-checks");
	});

	it.each([["extensions"], ["tools"]])("reports extension load errors from pi %s", async (command) => {
		const result = await runCli([command], { brokenGlobalExtension: true });

		expect(result.code).toBe(0);
		expect(result.stderr).toContain("fixture startup failed");
		expect(result.stderr).toContain("broken.ts");
	});

	it("skips first-party extensions disabled in settings", async () => {
		const result = await runCli(["extensions"], { globalSettings: { disabledExtensions: ["goal"] } });

		expect(result.code).toBe(0);
		expect(result.stderr).toBe("");
		expect(result.stdout).toContain("approval-controls");
		expect(result.stdout).not.toContain("goal");
	});

	it("skips first-party extensions disabled by trusted project settings", async () => {
		const result = await runCli(["extensions", "--approve"], {
			projectSettings: { disabledExtensions: ["goal"] },
		});

		expect(result.code).toBe(0);
		expect(result.stderr).toBe("");
		expect(result.stdout).toContain("approval-controls");
		expect(result.stdout).not.toContain("goal");
	});

	it("hides tools from first-party extensions disabled in settings", async () => {
		const result = await runCli(["tools"], { globalSettings: { disabledExtensions: ["goal"] } });

		expect(result.code).toBe(0);
		expect(result.stderr).toBe("");
		expect(result.stdout).not.toContain("manage_goal");
		expect(result.stdout).not.toContain("set_goal");
		expect(result.stdout).not.toContain("pause_goal");
		expect(result.stdout).not.toContain("goal_complete");
	});

	it("keeps first-party extensions after project trust reload", async () => {
		const result = await runCli(["extensions", "--approve"], { projectExtension: true });

		expect(result.code).toBe(0);
		expect(result.stderr).toBe("");
		expect(result.stdout).toContain("approval-controls");
		expect(result.stdout).toContain("goal");
		expect(result.stdout).toContain("agents-core");
		expect(result.stdout).toContain("agent-viewer");
		expect(result.stdout).toContain("agents-mailbox");
		expect(result.stdout).toContain("run-plan");
		expect(result.stdout).toContain("safe");
		expect(result.stdout).toContain("project.ts");
	});

	it("keeps first-party extensions while resolving project trust", async () => {
		const result = await runCli(["extensions"], { projectExtension: true });

		expect(result.code).toBe(0);
		expect(result.stderr).toBe("");
		expect(result.stdout).toContain("approval-controls");
		expect(result.stdout).toContain("goal");
		expect(result.stdout).toContain("agents-core");
		expect(result.stdout).toContain("agent-viewer");
		expect(result.stdout).toContain("agents-mailbox");
		expect(result.stdout).toContain("run-plan");
		expect(result.stdout).toContain("safe");
	});

	it("keeps first-party extensions when project extensions are untrusted", async () => {
		const result = await runCli(["extensions", "--no-approve"], { projectExtension: true });

		expect(result.code).toBe(0);
		expect(result.stderr).toBe("");
		expect(result.stdout).toContain("approval-controls");
		expect(result.stdout).toContain("goal");
		expect(result.stdout).toContain("agents-core");
		expect(result.stdout).toContain("agent-viewer");
		expect(result.stdout).toContain("agents-mailbox");
		expect(result.stdout).toContain("run-plan");
		expect(result.stdout).toContain("safe");
		expect(result.stdout).not.toContain("project.ts");
	});

	it("shows first-party tools by default and describes them accurately in help", async () => {
		const [result, help] = await Promise.all([runCli(["tools"]), runCli(["--help"])]);
		expect(help.code).toBe(0);
		for (const tool of ["find", "grep", "ls"]) {
			expect.soft(help.stdout).toMatch(new RegExp(`^ +${tool} +-[^\\n]+on by default`, "m"));
		}
		const exampleTool = help.stdout.match(/^ +\S+ --exclude-tools (\w+)$/m)?.[1];
		expect(exampleTool).toBeDefined();
		expect(result.stdout).toMatch(new RegExp(`^yes\\s+${exampleTool}\\s+`, "m"));

		expect(result.code).toBe(0);
		expect(result.stderr).toBe("");
		expect(result.stdout).toMatch(/^yes\s+find\s+first-party\s+/m);
		expect(result.stdout).toMatch(/^yes\s+grep\s+first-party\s+/m);
		expect(result.stdout).toMatch(/^yes\s+ls\s+first-party\s+/m);
		expect(result.stdout).toContain("manage_goal");
		expect(result.stdout).not.toContain("set_goal");
		expect(result.stdout).not.toContain("pause_goal");
		expect(result.stdout).not.toContain("goal_complete");
		expect(result.stdout).toContain("spawn_agent");
	});
});
