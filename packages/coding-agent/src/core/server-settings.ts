import { isAbsolute } from "node:path";

export interface ServerSettings {
	hub?: string;
	hubCommand?: string[];
	/** False refuses tool sessions and sub-agents that other machines start through the hub. */
	allowRemoteExecution?: boolean;
	/** Global only: exact saved session ID to standalone RPC executable. */
	workerExecutables?: Record<string, string>;
}

export function parseWorkerExecutables(value: unknown): ReadonlyMap<string, string> {
	const executables = new Map<string, string>();
	if (value === undefined) return executables;
	if (value === null || typeof value !== "object" || Array.isArray(value)) {
		throw new Error("server.workerExecutables must be an object");
	}
	for (const [id, path] of Object.entries(value)) {
		if (typeof path !== "string" || !isAbsolute(path)) {
			throw new Error(`server.workerExecutables[${JSON.stringify(id)}] must be an absolute executable path`);
		}
		executables.set(id, path);
	}
	return executables;
}
