import { describe, expect, it } from "vitest";
import { workerLaunchPrefix } from "../src/cli/server-launch.ts";

import { parseWorkerExecutables } from "../src/core/server-settings.ts";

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
