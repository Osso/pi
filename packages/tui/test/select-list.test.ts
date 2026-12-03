import assert from "node:assert";
import { describe, it } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { CombinedAutocompleteProvider } from "../src/autocomplete.ts";
import { SelectList } from "../src/components/select-list.ts";
import { visibleWidth } from "../src/utils.ts";

const testTheme = {
	selectedPrefix: (text: string) => text,
	selectedText: (text: string) => text,
	description: (text: string) => text,
	scrollInfo: (text: string) => text,
	noMatch: (text: string) => text,
};

const visibleIndexOf = (line: string, text: string): number => {
	const index = line.indexOf(text);
	assert.notEqual(index, -1);
	return visibleWidth(line.slice(0, index));
};

describe("SelectList", () => {
	it("keeps the no-match message within a narrow width", () => {
		const list = new SelectList([], 5, testTheme);

		assert.deepEqual(list.render(8).map(stripVTControlCharacters), ["  No mat"]);
		assert.deepEqual(list.render(80).map(stripVTControlCharacters), ["  No matching commands"]);
	});

	it("keeps multiline labels in one row without changing the selected item", () => {
		const first = { value: "first", label: "First\r\nsecond" };
		const list = new SelectList([first, { value: "next", label: "Next" }], 1, testTheme);

		assert.deepEqual(list.render(80), ["→ First second", "  (1/2)"]);
		assert.deepEqual(list.getSelectedItem(), first);
	});

	it("fits a slash command description after a hint with a trailing line break", async () => {
		const provider = new CombinedAutocompleteProvider(
			[{ name: "pr", argumentHint: "<PR-URL>\n", description: "Review" }],
			process.cwd(),
		);
		const suggestions = await provider.getSuggestions(["/pr"], 0, 3, { signal: new AbortController().signal });
		assert.ok(suggestions);
		const list = new SelectList(suggestions.items, 1, testTheme);
		assert.match(stripVTControlCharacters(list.render(53)[0]), /<PR-URL> — Review$/);
	});

	it("normalizes multiline descriptions to single line", () => {
		const items = [
			{
				value: "test",
				label: "test",
				description: "Line one\nLine two\nLine three",
			},
		];

		const list = new SelectList(items, 5, testTheme);
		const rendered = list.render(100);

		assert.ok(rendered.length > 0);
		assert.ok(!rendered[0].includes("\n"));
		assert.ok(rendered[0].includes("Line one Line two Line three"));
	});

	it("keeps descriptions aligned when the primary text is truncated", () => {
		const items = [
			{ value: "short", label: "short", description: "short description" },
			{
				value: "very-long-command-name-that-needs-truncation",
				label: "very-long-command-name-that-needs-truncation",
				description: "long description",
			},
		];

		const list = new SelectList(items, 5, testTheme);
		const rendered = list.render(80);

		assert.equal(visibleIndexOf(rendered[0], "short description"), visibleIndexOf(rendered[1], "long description"));
	});

	it("uses the configured minimum primary column width", () => {
		const items = [
			{ value: "a", label: "a", description: "first" },
			{ value: "bb", label: "bb", description: "second" },
		];

		const list = new SelectList(items, 5, testTheme, {
			minPrimaryColumnWidth: 12,
			maxPrimaryColumnWidth: 20,
		});
		const rendered = list.render(80);

		assert.equal(rendered[0].indexOf("first"), 14);
		assert.equal(rendered[1].indexOf("second"), 14);
	});

	it("uses the configured maximum primary column width", () => {
		const items = [
			{
				value: "very-long-command-name-that-needs-truncation",
				label: "very-long-command-name-that-needs-truncation",
				description: "first",
			},
			{ value: "short", label: "short", description: "second" },
		];

		const list = new SelectList(items, 5, testTheme, {
			minPrimaryColumnWidth: 12,
			maxPrimaryColumnWidth: 20,
		});
		const rendered = list.render(80);

		assert.equal(visibleIndexOf(rendered[0], "first"), 22);
		assert.equal(visibleIndexOf(rendered[1], "second"), 22);
	});

	it("allows overriding primary truncation while preserving description alignment", () => {
		const items = [
			{
				value: "very-long-command-name-that-needs-truncation",
				label: "very-long-command-name-that-needs-truncation",
				description: "first",
			},
			{ value: "short", label: "short", description: "second" },
		];

		const list = new SelectList(items, 5, testTheme, {
			minPrimaryColumnWidth: 12,
			maxPrimaryColumnWidth: 12,
			truncatePrimary: ({ text, maxWidth }) => {
				if (text.length <= maxWidth) {
					return text;
				}

				return `${text.slice(0, Math.max(0, maxWidth - 1))}…`;
			},
		});
		const rendered = list.render(80);

		assert.ok(rendered[0].includes("…"));
		assert.equal(visibleIndexOf(rendered[0], "first"), visibleIndexOf(rendered[1], "second"));
	});

	it("moves the selection by one page with Page Down and Page Up", () => {
		const items = Array.from({ length: 12 }, (_, index) => ({
			value: `item-${index + 1}`,
			label: `Item ${index + 1}`,
		}));
		const list = new SelectList(items, 5, testTheme);

		list.handleInput("\x1b[6~");
		assert.equal(list.getSelectedItem()?.value, "item-6");
		list.handleInput("\x1b[6~");
		list.handleInput("\x1b[6~");
		assert.equal(list.getSelectedItem()?.value, "item-12");
		list.handleInput("\x1b[5~");
		assert.equal(list.getSelectedItem()?.value, "item-7");
	});
});
