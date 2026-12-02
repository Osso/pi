import { sliceWithWidth } from "../utils.ts";

/** Fit the margins after wrapping; a visible two-cell glyph takes priority over the right margin. */
export function renderPaddedLines(width: number, padding: number, renderLines: (columns: number) => string[]) {
	const left = Math.min(padding, Math.max(0, Math.floor((width - 1) / 2)));
	const columns = Math.max(1, width - 2 * left);
	const leftMargin = " ".repeat(left);
	if (left > 0 && columns === 1) {
		const lines = renderLines(2);
		// On a two-column line a wide glyph occupies the first cell and extends into the second.
		if (lines.some((line) => sliceWithWidth(line, 0, 1).width === 2)) {
			return { lines, leftMargin, rightMargin: leftMargin.slice(1) };
		}
	}
	return { lines: renderLines(columns), leftMargin, rightMargin: leftMargin };
}
