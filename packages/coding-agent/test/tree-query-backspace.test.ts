import { setKeybindings } from "@earendil-works/pi-tui";
import { beforeAll, beforeEach, describe, expect, test } from "vitest";
import { KeybindingsManager } from "../src/core/keybindings.ts";
import { TreeSelectorComponent } from "../src/modes/interactive/components/tree-selector.ts";
import { initTheme } from "../src/modes/interactive/theme/theme.ts";

beforeAll(() => {
	initTheme("dark");
});

beforeEach(() => {
	setKeybindings(new KeybindingsManager());
});

describe.each([
	["Backspace", "\x7f"],
	["Shift+Backspace (Kitty)", "\x1b[127;2u"],
	["Shift+Backspace (modifyOtherKeys)", "\x1b[27;2;127~"],
])("/tree search: %s", (_key, backspace) => {
	test.each([
		["a letter with a combining accent", "e\u0301"],
		["a ZWJ emoji", "👩\u200d💻"],
	])("removes %s without changing the preceding query", (_character, grapheme) => {
		const prefix = "find";
		const query = prefix + grapheme;
		const selector = new TreeSelectorComponent(
			[
				{
					entry: {
						type: "message",
						id: "user-1",
						parentId: null,
						timestamp: "2026-01-01T00:00:00.000Z",
						message: { role: "user", content: query, timestamp: 1767225600000 },
					},
					children: [],
				},
			],
			"user-1",
			24,
			() => {},
			() => {},
		);

		for (const codePoint of query) {
			selector.handleInput(codePoint);
		}
		expect(selector.getTreeList().getSearchQuery()).toBe(query);

		selector.handleInput(backspace);

		expect(selector.getTreeList().getSearchQuery()).toBe(prefix);
	});
});
