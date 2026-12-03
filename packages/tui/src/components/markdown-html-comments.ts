export function stripHtmlComments(html: string): string {
	let visible = "";
	let visibleStart = 0;
	let inTag = false;
	for (let i = 0; i < html.length; i++) {
		const char = html[i];
		if (inTag && (char === '"' || char === "'")) {
			// Ignore comment openers and > inside quoted tag attributes.
			const quoteEnd = html.indexOf(char, i + 1);
			if (quoteEnd === -1) break;
			i = quoteEnd;
			continue;
		}
		if (html.startsWith("<!--", i)) {
			visible += html.slice(visibleStart, i);
			const commentEnd = html.indexOf("-->", i + 4);
			// An unclosed comment runs to the end of the HTML token.
			if (commentEnd === -1) return visible;
			i = commentEnd + 2;
			visibleStart = i + 1;
			inTag = false;
			continue;
		}
		if (char === "<") inTag = /[a-z]/i.test(html[i + 1] ?? "");
		if (char === ">") inTag = false;
	}
	return visible + html.slice(visibleStart);
}
