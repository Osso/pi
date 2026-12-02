import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createGrepTool } from "../src/core/tools/grep.ts";

it.each([
	{ path: "src/main.ts", glob: "!src/*.ts", expected: "No matches found" },
	{ path: "src/main.ts", glob: "!lib/*.ts", expected: "main.ts:1: needle" },
	{ path: "src/main.ts", glob: "!*.ts", expected: "main.ts:1: needle" },
	{ path: "src/main.ts", glob: "*.js", expected: "main.ts:1: needle" },
	{ path: "src", glob: "!nested/*.ts", expected: "main.ts:1: needle" },
])("greps $path with the glob $glob", async ({ path, glob, expected }) => {
	const cwd = mkdtempSync(join(tmpdir(), "pi-grep-single-file-glob-"));
	try {
		mkdirSync(join(cwd, "src", "nested"), { recursive: true });
		writeFileSync(join(cwd, "src", "main.ts"), "needle\n");
		writeFileSync(join(cwd, "src", "nested", "skip.ts"), "needle\n");

		const result = await createGrepTool(cwd).execute("grep-glob", { pattern: "needle", path, glob });

		expect(result.content).toEqual([{ type: "text", text: expected }]);
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
});
