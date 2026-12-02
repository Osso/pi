import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";

it("preserves a UTF-8 character split across socket writes in rpc-stream stdout", async () => {
	const directory = await mkdtemp(join(tmpdir(), "orchestrator-rpc-stream-"));
	const server = createServer();
	const response =
		'{"type":"rpc_ready","ok":true,"instance":{"id":"test","cwd":"/tmp","status":"online","label":"café"}}\n';
	const bytes = Buffer.from(response);
	const split = bytes.indexOf(0xa9);
	server.listen(join(directory, "orchestrator.sock"));
	await once(server, "listening");

	const timeout = 15_000;
	const waitOptions = { signal: AbortSignal.timeout(timeout) };
	const connected = once(server, "connection", waitOptions) as Promise<[Socket]>;
	const child = spawn(
		process.execPath,
		["--import", "tsx", "packages/orchestrator/src/cli.ts", "rpc-stream", "test"],
		{
			cwd: new URL("../../../", import.meta.url),
			env: { ...process.env, PI_ORCHESTRATOR_DIR: directory },
			stdio: ["ignore", "pipe", "pipe"],
			timeout,
		},
	);
	const closed = once(child, "close");
	let stdout = "";
	let stderr = "";
	child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
		stdout += chunk;
	});
	child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
		stderr += chunk;
	});

	let socket: Socket | undefined;
	try {
		[socket] = await connected;
		await once(socket, "data", waitOptions);
		socket.write(bytes.subarray(0, split));
		// Wait for the CLI to forward the first write before releasing the rest of the character.
		await vi.waitFor(() => expect(stdout).toContain('"label":"caf'));
		socket.end(bytes.subarray(split));
		expect(await closed, stderr).toEqual([0, null]);
		expect(stdout).toBe(response);
	} finally {
		socket?.destroy();
		child.kill();
		await closed;
		await new Promise<void>((resolve) => server.close(() => resolve()));
		await rm(directory, { recursive: true, force: true });
	}
}, 20_000);

const streamRequest = '{"type":"rpc_stream","instanceId":"test"}\n';
const firstCommand = '{"id":"first","type":"get_state"}\n';
const finalCommand = '{"id":"final","type":"get_messages"}';

it.each([
	{
		name: "forwards a valid final command exactly once",
		input: finalCommand,
		expectedCommands: `${firstCommand}${finalCommand}\n`,
		expectedError: undefined,
	},
	{
		name: "reports malformed final input without forwarding it",
		input: '{"type":',
		expectedCommands: firstCommand,
		expectedError: "Invalid RPC command JSON:",
	},
])(
	"$name on rpc-stream stdin EOF and keeps stdout open for a reply",
	async ({ input, expectedCommands, expectedError }) => {
		const directory = await mkdtemp(join(tmpdir(), "orchestrator-rpc-stream-"));
		const server = createServer();
		server.listen(join(directory, "orchestrator.sock"));
		await once(server, "listening");

		const timeout = 15_000;
		const waitOptions = { signal: AbortSignal.timeout(timeout) };
		const connected = once(server, "connection", waitOptions) as Promise<[Socket]>;
		const child = spawn(
			process.execPath,
			["--import", "tsx", "packages/orchestrator/src/cli.ts", "rpc-stream", "test"],
			{
				cwd: new URL("../../../", import.meta.url),
				env: { ...process.env, PI_ORCHESTRATOR_DIR: directory },
				stdio: ["pipe", "pipe", "pipe"],
				timeout,
			},
		);
		const closed = once(child, "close");
		let stdout = "";
		let stderr = "";
		child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
			stdout += chunk;
		});
		child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
			stderr += chunk;
		});

		let socket: Socket | undefined;
		try {
			[socket] = await connected;
			let received = "";
			socket.setEncoding("utf8").on("data", (chunk: string) => {
				received += chunk;
			});
			child.stdin.write(firstCommand);
			await vi.waitFor(() => expect(received).toBe(streamRequest + firstCommand), { timeout: 5_000 });

			child.stdin.end(input);
			await vi.waitFor(() => expect(received).toBe(streamRequest + expectedCommands), { timeout: 5_000 });
			if (expectedError) {
				await vi.waitFor(() => expect(stderr).toContain(expectedError), { timeout: 5_000 });
			}

			const reply = '{"type":"response","id":"first","command":"get_state","success":true}\n';
			socket.write(reply);
			await vi.waitFor(() => expect(stdout).toBe(reply), { timeout: 5_000 });

			const disconnected = once(socket, "close", waitOptions);
			socket.end();
			const [exit] = await Promise.all([closed, disconnected]);
			expect(exit, stderr).toEqual([0, null]);
			expect(received).toBe(streamRequest + expectedCommands);
			expect(stdout).toBe(reply);
		} finally {
			socket?.destroy();
			child.kill("SIGKILL");
			await closed;
			await new Promise<void>((resolve) => server.close(() => resolve()));
			await rm(directory, { recursive: true, force: true });
		}
	},
	20_000,
);
