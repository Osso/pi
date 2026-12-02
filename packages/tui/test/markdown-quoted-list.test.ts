import assert from "node:assert/strict";
import { it } from "node:test";
import xterm from "@xterm/headless";
import { Markdown } from "../src/components/markdown.ts";
import { defaultMarkdownTheme } from "./test-themes.ts";

it("keeps the marker and text colors distinct in quoted lists", async () => {
	const theme = {
		...defaultMarkdownTheme,
		quote: (text: string) => `\x1b[38;5;42m${text}\x1b[39m`,
		listBullet: (text: string) => `\x1b[38;5;33m${text}\x1b[39m`,
	};
	const markdown = new Markdown("> - alpha beta gamma delta epsilon\n> 1. one two", 0, 0, theme);
	const terminal = new xterm.Terminal({ cols: 22, rows: 4, allowProposedApi: true });
	try {
		await new Promise<void>((done) => terminal.write(markdown.render(22).join("\r\n"), done));
		for (const [row, word, color] of [
			[0, "-", 33],
			[0, "alpha", 42],
			[1, "delta", 42],
			[2, "1.", 33],
			[2, "one", 42],
		] as const) {
			const line = terminal.buffer.active.getLine(row);
			assert.ok(line);
			const column = line.translateToString().indexOf(word);
			assert.notEqual(column, -1, `Missing ${word} on row ${row}`);
			assert.equal(line.getCell(column)?.getFgColor(), color, word);
		}
	} finally {
		terminal.dispose();
	}
});
