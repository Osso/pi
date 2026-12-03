import { writeFileSync } from "node:fs";
import type { DetachedJobLifecycleController } from "../../src/core/detached-job-runner.ts";
import { isProcessIdentityAlive, type ProcessIdentity } from "../../src/core/runtime-process.ts";

function waitForRunnerExit(identity: ProcessIdentity): void {
	const waitState = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
	const deadline = performance.now() + 5_000;
	while (isProcessIdentityAlive(identity)) {
		if (performance.now() >= deadline) throw new Error("Timed out waiting for foreground Bash runner exit");
		Atomics.wait(waitState, 0, 0, 5);
	}
}

export function releaseBashOnIdentityRead(
	lifecycle: DetachedJobLifecycleController | undefined,
	releasePath: string,
): void {
	if (!lifecycle) throw new Error("Missing detached Bash lifecycle controller");
	const launchBash = lifecycle.launchBash;
	lifecycle.launchBash = (input) => {
		const runner = launchBash(input);
		const identity = runner.processIdentity;
		let released = false;
		return {
			...runner,
			get processIdentity() {
				// Let the real runner exit before the observer can check its liveness.
				if (!released) {
					released = true;
					writeFileSync(releasePath, "release");
					waitForRunnerExit(identity);
				}
				return identity;
			},
		};
	};
}
