import assert from "node:assert";
import { describe, it } from "node:test";
import { Editor } from "../src/components/editor.ts";
import { Input } from "../src/components/input.ts";
import { getKeybindings, KeybindingsManager, setKeybindings, TUI_KEYBINDINGS } from "../src/keybindings.ts";
import { TUI } from "../src/tui.ts";
import { defaultEditorTheme } from "./test-themes.ts";
import { VirtualTerminal } from "./virtual-terminal.ts";

const deletionCases = [
	{
		direction: "backward",
		binding: "tui.editor.deleteCharBackward",
		unshiftedKeys: [["Backspace", "\x7f"]],
		shiftedKeys: [
			["Shift+Backspace (Kitty)", "\x1b[127;2u"],
			["Shift+Backspace (modifyOtherKeys)", "\x1b[27;2;127~"],
		],
		customKey: "ctrl+g",
		customInput: "\x07",
		expected: "acd",
	},
	{
		direction: "forward",
		binding: "tui.editor.deleteCharForward",
		unshiftedKeys: [
			["Delete", "\x1b[3~"],
			["Ctrl+D", "\x04"],
		],
		shiftedKeys: [
			["Shift+Delete (CSI)", "\x1b[3;2~"],
			["Shift+Delete (legacy)", "\x1b[3$"],
		],
		customKey: "ctrl+q",
		customInput: "\x11",
		expected: "abd",
	},
] as const;

function positionCursor(target: { handleInput(data: string): void }): void {
	target.handleInput("\x05"); // End of line
	target.handleInput("\x1b[D");
	target.handleInput("\x1b[D");
}

describe("Shared character deletion keybindings", () => {
	for (const { direction, binding, unshiftedKeys, shiftedKeys, customKey, customInput, expected } of deletionCases) {
		for (const [name, data] of [...unshiftedKeys, ...shiftedKeys]) {
			it(`deletes ${direction} in Input with ${name} by default`, () => {
				const input = new Input();
				input.setValue("abcd");
				positionCursor(input);

				input.handleInput(data);

				assert.strictEqual(input.getValue(), expected);
			});
		}

		it(`replaces shifted ${direction} deletion aliases in Editor`, () => {
			const previous = getKeybindings();
			setKeybindings(new KeybindingsManager(TUI_KEYBINDINGS, { [binding]: customKey }));
			try {
				const editor = new Editor(new TUI(new VirtualTerminal(80, 24)), defaultEditorTheme);
				editor.setText("first\nabcd");
				positionCursor(editor);

				editor.handleInput(customInput);
				assert.strictEqual(editor.getText(), `first\n${expected}`);

				for (const [name, data] of shiftedKeys) {
					editor.handleInput(data);
					assert.strictEqual(editor.getText(), `first\n${expected}`, `${name} must no longer delete`);
				}
			} finally {
				setKeybindings(previous);
			}
		});
	}
});
