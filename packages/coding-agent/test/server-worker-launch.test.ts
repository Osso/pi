import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, readlinkSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { workerLaunchPrefix } from "../src/cli/server-launch.ts";
import { startWorker } from "../src/cli/server-worker.ts";
import { isVerifiedPiRuntimeProcess } from "../src/core/runtime-process.ts";
import { parseWorkerExecutables } from "../src/core/server-settings.ts";

async function waitForNativeMain(stderr: Readable): Promise<void> {
	const lines = createInterface({ input: stderr, signal: AbortSignal.timeout(5_000) });
	for await (const line of lines) {
		if (line === "READY") return;
	}
	throw new Error("Native worker did not signal READY");
}

describe("pi server worker launch", () => {
	it("accepts absent settings and preserves opaque session IDs and paths", () => {
		expect(parseWorkerExecutables(undefined).size).toBe(0);
		const path = "/opt/pi builds/../pi-rust";
		const executables = parseWorkerExecutables({ ["__proto__"]: path });
		expect(executables.get("__proto__")).toBe(path);
		expect(executables.has("toString")).toBe(false);
	});

	it.each([null, [], false, "pi"])("rejects a non-object map (%j)", (value) => {
		expect(() => parseWorkerExecutables(value)).toThrow(/^server\.workerExecutables must be an object$/);
	});

	it.each([null, false, "", "./pi"])("rejects an invalid executable (%j)", (value) => {
		const key = 'pilot"1';
		expect(() => parseWorkerExecutables({ [key]: value })).toThrow(
			`server.workerExecutables[${JSON.stringify(key)}] must be an absolute executable path`,
		);
	});

	it.runIf(process.platform === "linux")(
		"recognizes a live mapped native worker with a different basename",
		async () => {
			const cwd = mkdtempSync(join(import.meta.dirname, "worker-launch-"));
			const executable = join(cwd, "alternate-worker");
			const resumePath = join(cwd, "saved session.jsonl");
			try {
				// The native fixture stays alive until its RPC input closes. A shebang would replace argv[0].
				execFileSync("cc", ["-x", "c", "-o", executable, "-"], {
					input: '#include <stdio.h>\nint main(void) { fputs("READY\\n", stderr); return getchar() != EOF; }\n',
				});
				const { child } = startWorker(
					{ cwd, resumeSessionId: "saved", resumePath },
					new Map([["saved", executable]]),
				);
				const closed = once(child, "close");
				try {
					if (!child.pid) throw new Error("Native worker did not start");
					if (!child.stderr) throw new Error("Native worker stderr is not piped");
					await waitForNativeMain(child.stderr);
					expect(readlinkSync(`/proc/${child.pid}/exe`)).toBe(executable);
					expect(isVerifiedPiRuntimeProcess(child.pid)).toBe(true);
					expect(readFileSync(`/proc/${child.pid}/cmdline`, "utf8").split("\0")).toEqual([
						"pi-rpc",
						"--mode",
						"rpc",
						"--session",
						resumePath,
						"",
					]);
				} finally {
					child.stdin?.end();
					await closed;
				}
			} finally {
				rmSync(cwd, { recursive: true, force: true });
			}
		},
	);

	it("passes only CLI arguments to the compiled binary", () => {
		// Bun compile reports argv ["bun", "/$bunfs/root/pi", "server"] and no execArgv.
		expect(workerLaunchPrefix(true, ["bun", "/$bunfs/root/pi", "server"], [])).toEqual([]);
	});

	it("runs the source entry point with the runtime flags from source", () => {
		expect(
			workerLaunchPrefix(false, ["/usr/bin/node", "/repo/src/cli.ts", "server"], ["--experimental-strip-types"]),
		).toEqual(["--experimental-strip-types", "/repo/src/cli.ts"]);
	});
});
