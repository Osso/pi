import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { stripVTControlCharacters } from "node:util";
import { Markdown } from "../src/components/markdown.ts";
import { defaultMarkdownTheme } from "./test-themes.ts";

function renderMarkdown(input: string): string[] {
	const markdown = new Markdown(input, 0, 0, defaultMarkdownTheme);
	return markdown.render(80).map((line) => stripVTControlCharacters(line).trimEnd());
}

describe("Markdown HTML comments", () => {
	it("preserves a comment opener in a double-quoted block tag attribute", () => {
		const input = '<div title="<!--">Keep this text.</div>';
		assert.deepEqual(renderMarkdown(input), [input]);
	});

	it("preserves a comment opener in a single-quoted inline tag attribute", () => {
		const visible = "Before <span title='<!--'>keep</span>";
		assert.deepEqual(renderMarkdown(`${visible}<!-- hidden --> after`), [`${visible} after`]);
	});

	it("ignores a quoted > and still removes the real comment in the same HTML block", () => {
		const openTag = '<div title="before > <!-- literal">';
		const comment = "<!-- <span title='<!--'> hidden -->";
		assert.deepEqual(renderMarkdown(`${openTag}keep${comment} this</div>`), [`${openTag}keep this</div>`]);
	});

	it("hides unclosed comments in HTML blocks", () => {
		assert.deepEqual(renderMarkdown("<!-- still hidden"), [""]);
		assert.deepEqual(renderMarkdown("<div>Keep 'this<!-- still hidden"), ["<div>Keep 'this"]);
	});

	it("keeps an unclosed inline opener that is ordinary Markdown text", () => {
		const input = "Before <!-- unfinished";
		assert.deepEqual(renderMarkdown(input), [input]);
	});

	it("keeps literal comments inside fenced examples", () => {
		assert.deepEqual(renderMarkdown("```html\n<!-- example -->\n```"), ["```html", "  <!-- example -->", "```"]);
	});
});
