import assert from "node:assert";
import { describe, it } from "node:test";
import { highlightHistorySearchMatch } from "../src/components/editor-history-search.ts";

describe("highlightHistorySearchMatch", () => {
	it("highlights the first match even when its original spelling is shorter than the query", () => {
		const query = "İ".toLocaleLowerCase();
		assert.strictEqual(highlightHistorySearchMatch(`İ / ${query}`, query), `\x1b[7mİ\x1b[27m / ${query}`);
	});

	it("uses the same context-sensitive lowercase match as the history filter", () => {
		assert.strictEqual(highlightHistorySearchMatch("ΟΣ / ς", "ς"), "Ο\x1b[7mΣ\x1b[27m / ς");
	});

	it("highlights the match when lowercasing an earlier character changes its length", () => {
		assert.strictEqual(
			highlightHistorySearchMatch("İstanbul error log", "error"),
			"İstanbul \x1b[7merror\x1b[27m log",
		);
	});
});
