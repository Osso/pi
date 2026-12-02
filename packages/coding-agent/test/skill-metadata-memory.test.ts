import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const LOAD_COUNT = 24;
const BODY_BYTES = 270_000;

it("does not retain SKILL.md bodies through loaded skill metadata", () => {
	const root = mkdtempSync(join(tmpdir(), "pi-skill-metadata-memory-"));
	try {
		const skillDir = join(root, "retained-skill-metadata");
		mkdirSync(skillDir);
		writeFileSync(
			join(skillDir, "SKILL.md"),
			`---\nname: retained-skill-metadata\ndescription: Description for the retained skill metadata test.\n---\n${"x".repeat(BODY_BYTES)}`,
		);

		const fixture = fileURLToPath(new URL("./fixtures/skill-metadata-memory.ts", import.meta.url));
		const child = spawnSync(process.execPath, ["--expose-gc", fixture, root, String(LOAD_COUNT)], {
			encoding: "utf8",
			timeout: 30_000,
		});
		expect(child.status, child.stderr || child.error?.message).toBe(0);
		const retainedBytes = Number.parseInt(child.stdout, 10);
		expect(retainedBytes).toBeLessThan((LOAD_COUNT * BODY_BYTES) / 2);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});
