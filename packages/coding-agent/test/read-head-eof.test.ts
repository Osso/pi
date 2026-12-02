import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { createReadTool } from "../src/core/tools/read.ts";

it("counts the final line when a bounded head read reaches EOF without a newline", async () => {
	const dir = mkdtempSync(join(tmpdir(), "pi-read-head-eof-"));
	try {
		writeFileSync(join(dir, "exact-eof.txt"), `a\n${"x".repeat(10239)}`);

		const result = await createReadTool(dir).execute("read-head-eof", { path: "exact-eof.txt" });

		expect(result.content).toEqual([
			{ type: "text", text: "a\n\n[Showing lines 1-1 of file (10.0KB limit). Use offset=2 to continue.]" },
		]);
		expect(result.details?.truncation).toMatchObject({
			truncated: true,
			truncatedBy: "bytes",
			totalLines: 2,
			totalBytes: 10241,
			outputLines: 1,
			outputBytes: 1,
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
