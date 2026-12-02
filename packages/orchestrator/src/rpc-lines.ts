import type { Readable } from "node:stream";

/** Read UTF-8 RPC records separated by LF. A clean EOF also ends the final record. */
export function readRpcLines(stream: Readable, onLine: (line: string) => void): void {
	let parts: string[] = [];
	const emit = (tail: string) => {
		parts.push(tail);
		const line = parts.join("").trim();
		parts = [];
		if (line) onLine(line);
	};
	stream.setEncoding("utf8");
	stream.on("data", (chunk: string) => {
		let start = 0;
		for (let lf = chunk.indexOf("\n"); lf !== -1; lf = chunk.indexOf("\n", start)) {
			emit(chunk.slice(start, lf));
			start = lf + 1;
		}
		if (start < chunk.length) parts.push(chunk.slice(start));
	});
	stream.once("end", () => {
		if (parts.length) emit("");
	});
}
