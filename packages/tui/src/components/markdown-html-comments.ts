/** Find a comment opener outside the quoted attributes of an HTML tag. */
function findCommentStart(html: string, start: number): number {
	let inTag = false;
	for (let i = start; i < html.length; i++) {
		const char = html[i];
		if (char === "<") {
			if (html.startsWith("<!--", i)) return i;
			inTag = /[a-z]/i.test(html[i + 1] ?? "");
		} else if (char === ">") {
			inTag = false;
		} else if (inTag && (char === '"' || char === "'")) {
			const quoteEnd = html.indexOf(char, i + 1);
			if (quoteEnd === -1) return -1;
			i = quoteEnd;
		}
	}
	return -1;
}

export function stripHtmlComments(html: string): string {
	let visible = "";
	let start = 0;
	for (;;) {
		const comment = findCommentStart(html, start);
		if (comment === -1) return visible + html.slice(start);
		visible += html.slice(start, comment);
		const end = html.indexOf("-->", comment + 4);
		// An unclosed comment runs to the end of the HTML token.
		if (end === -1) return visible;
		start = end + 3;
	}
}
