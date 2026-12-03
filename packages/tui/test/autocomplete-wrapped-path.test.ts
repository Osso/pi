import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { CombinedAutocompleteProvider } from "../src/autocomplete.ts";

// The | marks the cursor, not a character in the editor buffer.
const cases = [
	["see (src/ma|in.ts)", "src/main.ts", "see (src/main.ts|)"],
	["see (src/ma|.ts).", "src/main.ts", "see (src/main.ts|)."],
	["see (src/ma|) next", "src/main.ts", "see (src/main.ts|) next"],
	["see (src/ma|other)", "src/main.ts", "see (src/main.ts|other)"],
	["see [src/ma|in.ts]", "src/main.ts", "see [src/main.ts|]"],
	["see {src/ma|in.ts}", "src/main.ts", "see {src/main.ts|}"],
	["see <src/ma|in.ts>", "src/main.ts", "see <src/main.ts|>"],
	["see `src/ma|in.ts`", "src/main.ts", "see `src/main.ts|`"],
	["see ((src/ma|in.ts))", "src/main.ts", "see ((src/main.ts|))"],
	["see (`src/ma|in.ts`) next", "src/main.ts", "see (`src/main.ts|`) next"],
	["see [src/ma|in[1].ts]", "src/main[1].ts", "see [src/main[1].ts|]"],
	["see [src/ma|in].ts]", "src/main].ts", "see [src/main].ts|]"],
	["see [src/ma|in]", "src/main]", "see [src/main]|]"],
	["see [src/ma|]", "src/main]", "see [src/main]|]"],
	["see [src/ma|in]]", "src/main]", "see [src/main]|]"],
	["see ((src/ma|in))", "src/main)", "see ((src/main)|))"],
] as const;

for (const [input, filename, expected] of cases) {
	test(`completes ${input} as ${expected}`, async (t) => {
		const baseDir = mkdtempSync(join(tmpdir(), "pi-wrapped-path-"));
		t.after(() => rmSync(baseDir, { recursive: true, force: true }));
		mkdirSync(join(baseDir, "src"));
		writeFileSync(join(baseDir, filename), "export {};\n");

		const provider = new CombinedAutocompleteProvider([], baseDir);
		const cursorCol = input.indexOf("|");
		const lines = [input.replace("|", "")];
		const result = await provider.getSuggestions(lines, 0, cursorCol, {
			signal: new AbortController().signal,
			force: true,
		});
		assert.ok(result);
		const item = result.items.find((candidate) => candidate.value === filename);
		assert.ok(item, `Expected a suggestion for ${filename}`);

		const applied = provider.applyCompletion(lines, 0, cursorCol, item, result.prefix);
		assert.deepEqual(applied, {
			lines: [expected.replace("|", "")],
			cursorLine: 0,
			cursorCol: expected.indexOf("|"),
		});
	});
}
