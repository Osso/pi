import { cpus, freemem, totalmem } from "node:os";

/** A machine's load in whole percent: CPU busy since the previous sample, and memory in use (not available). */
export type MachineLoad = { cpu: number; memory: number };

/** How often each server samples its load: a spoke sends it to the hub, the hub publishes it. */
export const LOAD_INTERVAL_MS = 5_000;

function cpuTimes(): { idle: number; total: number } {
	let idle = 0;
	let total = 0;
	for (const { times } of cpus()) {
		idle += times.idle;
		total += times.user + times.nice + times.sys + times.idle + times.irq;
	}
	return { idle, total };
}

/** Returns a sampler; its first sample's CPU covers the time since boot, later ones the time since the last. */
export function createLoadSampler(): () => MachineLoad {
	let last = { idle: 0, total: 0 };
	return () => {
		const now = cpuTimes();
		const total = now.total - last.total;
		const idle = now.idle - last.idle;
		last = now;
		const cpu = total > 0 ? Math.round(100 * (1 - idle / total)) : 0;
		// freemem() is MemAvailable on Linux (Node and Bun): page cache counts as available.
		const memory = Math.round(100 * (1 - freemem() / totalmem()));
		return { cpu, memory };
	};
}

/** A valid `link_load` load from a spoke, or undefined. */
export function parseLoad(value: unknown): MachineLoad | undefined {
	if (!value || typeof value !== "object") return undefined;
	const { cpu, memory } = value as Record<string, unknown>;
	const percent = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 100;
	return percent(cpu) && percent(memory) ? { cpu: cpu as number, memory: memory as number } : undefined;
}
