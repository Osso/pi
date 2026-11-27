import { spawn, spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { applyHttpProxySettings } from "../src/core/http-dispatcher.ts";

const PROXY_ENV_KEYS = ["HTTP_PROXY", "HTTPS_PROXY"] as const;

describe("http proxy settings", () => {
	let savedEnv: Record<(typeof PROXY_ENV_KEYS)[number], string | undefined>;

	beforeEach(() => {
		savedEnv = Object.fromEntries(PROXY_ENV_KEYS.map((key) => [key, process.env[key]])) as Record<
			(typeof PROXY_ENV_KEYS)[number],
			string | undefined
		>;
		for (const key of PROXY_ENV_KEYS) {
			delete process.env[key];
		}
	});

	afterEach(() => {
		for (const key of PROXY_ENV_KEYS) {
			const value = savedEnv[key];
			if (value === undefined) {
				delete process.env[key];
			} else {
				process.env[key] = value;
			}
		}
	});

	it("applies httpProxy to HTTP_PROXY and HTTPS_PROXY", () => {
		applyHttpProxySettings("http://127.0.0.1:7890");

		expect(process.env.HTTP_PROXY).toBe("http://127.0.0.1:7890");
		expect(process.env.HTTPS_PROXY).toBe("http://127.0.0.1:7890");
	});

	it("does not override existing proxy env vars", () => {
		process.env.HTTP_PROXY = "http://env-http:8080";
		process.env.HTTPS_PROXY = "http://env-https:8080";

		applyHttpProxySettings("http://settings:7890");

		expect(process.env.HTTP_PROXY).toBe("http://env-http:8080");
		expect(process.env.HTTPS_PROXY).toBe("http://env-https:8080");
	});

	it("ignores empty values", () => {
		applyHttpProxySettings("   ");

		expect(process.env.HTTP_PROXY).toBeUndefined();
		expect(process.env.HTTPS_PROXY).toBeUndefined();
	});
});

const hasBun = spawnSync("bun", ["--version"], { encoding: "utf8" }).status === 0;
const bunFetchFixture = resolve(import.meta.dirname, "fixtures/bun-fetch-idle-timeout.ts");

async function runBunFetch(mode: string): Promise<string> {
	const child = spawn("bun", [bunFetchFixture, mode], { stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 });
	let stdout = "";
	let stderr = "";
	child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
		stdout += chunk;
	});
	child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
		stderr += chunk;
	});
	const code = await new Promise<number | null>((resolveExit) => child.once("close", resolveExit));
	expect(code, stderr).toBe(0);
	return (JSON.parse(stdout.trim()) as { result: string }).result;
}

describe.runIf(hasBun)("http idle timeout under Bun fetch", () => {
	it("applies the configured idle timeout, honors reconfiguration, and keeps a caller timeout", async () => {
		const [short, reconfigured, callerOverride] = await Promise.all([
			runBunFetch("short"),
			runBunFetch("reconfigured"),
			runBunFetch("caller-override"),
		]);
		expect(short).toBe("error:TimeoutError");
		expect(reconfigured).toBe("ok:ok");
		expect(callerOverride).toBe("ok:ok");
	}, 40_000);
});
