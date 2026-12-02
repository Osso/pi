import assert from "node:assert";
import { describe, it } from "node:test";
import { Markdown } from "../src/components/markdown.ts";
import { Text } from "../src/components/text.ts";
import { visibleWidth } from "../src/utils.ts";
import { defaultMarkdownTheme } from "./test-themes.ts";

describe("Text and Markdown padding", () => {
	it("keeps every line within the render width when padding fills the viewport", () => {
		for (const width of [1, 2, 3, 4, 5]) {
			for (const line of new Text("hello", 2, 1).render(width)) {
				assert.ok(visibleWidth(line) <= width, `width ${width}: ${JSON.stringify(line)}`);
			}
		}
		assert.deepStrictEqual(new Text("hello", 2, 0).render(9), ["  hello  "]);
	});

	it("keeps wide characters within the render width when padding leaves one column", () => {
		for (const text of ["界", "a界b", "🙂", "👨‍👩‍👧‍👦"]) {
			for (const width of [1, 2, 3, 4]) {
				for (const line of new Text(text, 1, 0).render(width)) {
					assert.ok(visibleWidth(line) <= width, `${text} at width ${width}: ${JSON.stringify(line)}`);
				}
			}
		}
		assert.deepStrictEqual(new Text("a界b", 1, 0).render(4), [" a  ", " 界 ", " b  "]);
	});

	const components = {
		Text: (text: string) => new Text(text, 1, 0),
		Markdown: (text: string) => new Markdown(text, 1, 0, defaultMarkdownTheme),
	};

	for (const [name, component] of Object.entries(components)) {
		it(`${name} retains a wide glyph at width three`, () => {
			assert.deepStrictEqual(component("界").render(3), [" 界"]);
		});

		it(`${name} retains wide emoji at width three`, () => {
			assert.deepStrictEqual(component("🙂").render(3), [" 🙂"]);
			assert.deepStrictEqual(component("👨‍👩‍👧‍👦").render(3), [" 👨‍👩‍👧‍👦"]);
		});

		it(`${name} retains both margins for ASCII at width three`, () => {
			assert.deepStrictEqual(component("a").render(3), [" a "]);
		});

		it(`${name} omits a wide glyph at width one`, () => {
			assert.deepStrictEqual(component("界").render(1), [" "]);
		});

		it(`${name} retains both margins for a wide glyph at width four`, () => {
			assert.deepStrictEqual(component("界").render(4), [" 界 "]);
		});
	}

	it("does not reduce Markdown padding for a wide glyph in a hidden comment", () => {
		assert.deepStrictEqual(new Markdown("x<!-- 界 -->", 1, 0, defaultMarkdownTheme).render(3), [" x "]);
	});

	it("keeps wide glyph styling at width three", () => {
		const styled = defaultMarkdownTheme.bold("界");
		assert.deepStrictEqual(new Text(styled, 1, 0).render(3), [` ${styled}`]);
	});

	it("keeps Markdown wide glyph styling at width three", () => {
		const styled = defaultMarkdownTheme.bold("界");
		assert.deepStrictEqual(new Markdown("**界**", 1, 0, defaultMarkdownTheme).render(3), [` ${styled}`]);
	});

	it("keeps Markdown lines within the render width when padding fills the viewport", () => {
		for (const width of [1, 2, 3, 4, 5]) {
			for (const line of new Markdown("hello", 2, 1, defaultMarkdownTheme).render(width)) {
				assert.ok(visibleWidth(line) <= width, `width ${width}: ${JSON.stringify(line)}`);
			}
		}
		assert.deepStrictEqual(new Markdown("hello", 2, 0, defaultMarkdownTheme).render(9), ["  hello  "]);
	});
});
