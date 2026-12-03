import { getGraphemeSegmenter } from "../utils.ts";

/** The line of a history entry shown in the history search list: the first line matching the query. */
export function historySearchPreviewLine(entry: string, query: string): string {
	const displayableLines = entry.split(/\r?\n/).filter((line) => {
		const trimmed = line.trim();
		return trimmed.length > 0 && trimmed !== "```";
	});
	const lowerQuery = query.toLocaleLowerCase();
	const previewLine =
		displayableLines.find((line) => line.toLocaleLowerCase().includes(lowerQuery)) ?? displayableLines[0] ?? "";
	return previewLine.trimStart();
}

/** Show the first case-insensitive match of the query in reverse video. */
export function highlightHistorySearchMatch(text: string, query: string): string {
	if (query.length === 0) return text;
	const lowerText = text.toLocaleLowerCase();
	const lowerQuery = query.toLocaleLowerCase();
	const start = lowerText.indexOf(lowerQuery);
	if (start < 0) return text;
	const end = start + lowerQuery.length;
	const [from, to] = lowerText.length === text.length ? [start, end] : originalMatchRange(text, start, end);
	return `${text.slice(0, from)}\x1b[7m${text.slice(from, to)}\x1b[27m${text.slice(to)}`;
}

/** Map a match in length-changing lowercase text back to its original display characters. */
function originalMatchRange(text: string, start: number, end: number): [number, number] {
	let lowerOffset = 0;
	let from = 0;
	for (const { segment, index } of getGraphemeSegmenter().segment(text)) {
		const lowerLength = segment.toLocaleLowerCase().length;
		const nextOffset = lowerOffset + lowerLength;
		const sameLength = lowerLength === segment.length;
		if (lowerOffset <= start && start < nextOffset) from = sameLength ? index + (start - lowerOffset) : index;
		if (end <= nextOffset) return [from, index + (sameLength ? end - lowerOffset : segment.length)];
		lowerOffset = nextOffset;
	}
	throw new RangeError("History search match exceeds the lowercase preview length");
}
