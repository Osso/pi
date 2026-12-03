import { spawn } from "node:child_process";
import { rmSync, statSync } from "node:fs";
import { createConnection } from "node:net";
import { isBunBinary, isBunRuntime } from "../config.ts";

/** Arguments before the Pi CLI arguments: none for the compiled binary (its argv[1] is internal), else the runtime flags and source entry point. */
export function workerLaunchPrefix(
	bunBinary = isBunBinary,
	argv = process.argv,
	execArgv = process.execArgv,
): string[] {
	if (bunBinary) return [];
	const entrypoint = argv[1];
	if (!entrypoint) throw new Error("Cannot locate Pi CLI entry point");
	return [...execArgv, entrypoint];
}

export function spawnRpcWorker(executable: string | undefined, args: string[], cwd: string) {
	const options = { cwd, env: process.env, stdio: "pipe" as const };
	if (executable === undefined) return spawn(process.execPath, args, options);
	const mappedOptions = { ...options, argv0: "pi-rpc" };
	if (isBunRuntime || process.platform === "win32") return spawn(executable, args, mappedOptions);

	// Unix Node spawn can retry ENOEXEC through /bin/sh. execve replaces this child at the same PID without that retry.
	const execMapped = "process.execve(process.argv[1], [process.argv0, ...process.argv.slice(2)], process.env)";
	return spawn(process.execPath, ["-e", execMapped, "--", executable, ...args], mappedOptions);
}

/** Remove a socket left by a crashed server so a restart can bind; refuse when a server still answers on it. */
export async function removeStaleSocket(path: string): Promise<void> {
	let stat: ReturnType<typeof statSync>;
	try {
		stat = statSync(path);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
		throw error;
	}
	if (!stat.isSocket()) throw new Error(`Refusing to replace non-socket at ${path}`);
	const live = await new Promise<boolean>((resolve) => {
		const probe = createConnection(path);
		probe.once("connect", () => {
			probe.destroy();
			resolve(true);
		});
		probe.once("error", () => resolve(false));
	});
	if (live) throw new Error(`A pi server is already running on ${path}`);
	rmSync(path, { force: true });
}
