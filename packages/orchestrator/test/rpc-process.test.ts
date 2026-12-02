import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { setImmediate } from "node:timers/promises";
import { describe, expect, it, vi } from "vitest";

const spawnState = vi.hoisted(() => ({
	child: undefined as
		| (EventEmitter & {
				stdin: PassThrough;
				stdout: PassThrough;
				stderr: PassThrough;
				kill: ReturnType<typeof vi.fn>;
		  })
		| undefined,
}));

vi.mock("node:module", () => ({
	createRequire: () => ({
		resolve: () => "/tmp/mock-rpc-entry.js",
	}),
}));

vi.mock("node:child_process", () => ({
	spawn: vi.fn(() => {
		const child = new EventEmitter() as EventEmitter & {
			stdin: PassThrough;
			stdout: PassThrough;
			stderr: PassThrough;
			kill: ReturnType<typeof vi.fn>;
		};
		child.stdin = new PassThrough();
		child.stdout = new PassThrough();
		child.stderr = new PassThrough();
		child.kill = vi.fn(() => {
			queueMicrotask(() => child.emit("exit", 0, null));
			return true;
		});
		spawnState.child = child;
		return child;
	}),
}));

import { createRpcProcessInstance } from "../src/rpc-process.ts";

describe("RpcProcessInstance stdout framing", () => {
	it("ignores non-JSON and primitive stdout lines without crashing and resolves subsequent responses", async () => {
		const instance = createRpcProcessInstance({ cwd: "/tmp" });
		const child = spawnState.child;
		if (!child) throw new Error("Expected mocked child process");

		const events: unknown[] = [];
		instance.onEvent((event) => events.push(event));

		const responsePromise = instance.send({ id: "req-1", type: "get_state" });
		child.stdout.write("not valid json\nnull\n[1,2]\n");
		child.stdout.write(`${JSON.stringify({ type: "agent_start" })}\n`);
		child.stdout.write(`${JSON.stringify({ id: "req-1", type: "response", command: "get_state", success: true })}\n`);

		const response = await responsePromise;
		expect(response).toEqual({ id: "req-1", type: "response", command: "get_state", success: true });
		expect(events).toEqual([{ type: "agent_start" }]);

		await instance.dispose();
	});

	it("drains pending responses after process exit and rejects missing responses on close", async () => {
		const instance = createRpcProcessInstance({ cwd: "/tmp" });
		const child = spawnState.child;
		if (!child) throw new Error("Expected mocked child process");

		const onExit = vi.fn();
		instance.onExit(onExit);
		const responseSettled = vi.fn();
		const missingSettled = vi.fn();
		void instance.send({ id: "req-1", type: "get_state" }).then(
			(response) => responseSettled("resolved", response),
			(error) => responseSettled("rejected", error),
		);
		void instance.send({ id: "req-2", type: "get_state" }).then(
			(response) => missingSettled("resolved", response),
			(error) => missingSettled("rejected", error),
		);

		child.emit("exit", 0, null);
		await setImmediate();

		const unexpectedRejection = vi.fn();
		expect
			.soft(() => instance.send({ id: "req-3", type: "get_state" }).catch(unexpectedRejection))
			.toThrow("RPC process is not running");
		expect.soft(responseSettled).not.toHaveBeenCalled();
		expect.soft(missingSettled).not.toHaveBeenCalled();
		expect.soft(onExit).not.toHaveBeenCalled();

		const finalResponse = { id: "req-1", type: "response", command: "get_state", success: true };
		child.stdout.end(JSON.stringify(finalResponse));
		child.stderr.end();
		await setImmediate();

		expect.soft(responseSettled).toHaveBeenCalledExactlyOnceWith("resolved", finalResponse);
		expect.soft(missingSettled).not.toHaveBeenCalled();
		expect.soft(onExit).not.toHaveBeenCalled();

		child.emit("close", 0, null);
		await setImmediate();

		expect.soft(responseSettled).toHaveBeenCalledExactlyOnceWith("resolved", finalResponse);
		expect.soft(missingSettled).toHaveBeenCalledExactlyOnceWith("rejected", expect.any(Error));
		expect(onExit).toHaveBeenCalledExactlyOnceWith(expect.any(Error));
	});

	it("ignores malformed final JSON at stdout EOF", async () => {
		const instance = createRpcProcessInstance({ cwd: "/tmp" });
		const child = spawnState.child;
		if (!child) throw new Error("Expected mocked child process");

		const events: unknown[] = [];
		instance.onEvent((event) => events.push(event));
		child.stdout.write('{"type":"agent_start"}\n');
		child.emit("exit", 0, null);
		child.stdout.end('{"type":"agent_end"');
		child.stderr.end();
		await setImmediate();
		child.emit("close", 0, null);

		expect(events).toEqual([{ type: "agent_start" }]);
	});
});
