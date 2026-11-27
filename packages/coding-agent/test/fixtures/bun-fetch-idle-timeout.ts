// Run with Bun: reports how fetch handles a server that stays silent, after configureHttpDispatcher.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { configureHttpDispatcher } from "../../src/core/http-dispatcher.ts";

// Bun checks fetch timeouts on a coarse tick: a 1 s timeout fires after about 8 s.
const silentMs = 14_000;
const server = createServer({ requestTimeout: 0, headersTimeout: 0 }, (_req, res) => {
	setTimeout(() => {
		res.writeHead(200);
		res.end("ok");
	}, silentMs);
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

async function outcome(init?: object): Promise<string> {
	try {
		const response = await fetch(url, init as RequestInit);
		return `ok:${await response.text()}`;
	} catch (error) {
		return `error:${(error as Error).name}`;
	}
}

const [mode] = process.argv.slice(2);
if (mode === "short") configureHttpDispatcher(1000);
if (mode === "reconfigured") {
	configureHttpDispatcher(1000);
	configureHttpDispatcher(60_000);
}
if (mode === "caller-override") configureHttpDispatcher(1000);
const result = await outcome(mode === "caller-override" ? { timeout: false } : undefined);
console.log(JSON.stringify({ mode, result }));
server.close();
process.exit(0);
