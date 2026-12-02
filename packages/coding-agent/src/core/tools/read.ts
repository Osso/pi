import { constants } from "node:fs";
import {
	access as fsAccess,
	open as fsOpen,
	readFile as fsReadFile,
	realpath as fsRealpath,
	stat as fsStat,
} from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve as resolvePath, sep } from "node:path";
import type { AgentTool } from "@earendil-works/pi-agent-core";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import { Text } from "@earendil-works/pi-tui";
import { type Static, Type } from "typebox";
import { getReadmePath } from "../../config.ts";
import { keyHint, keyText } from "../../modes/interactive/components/keybinding-hints.ts";
import { getLanguageFromPath, highlightCode, type Theme } from "../../modes/interactive/theme/theme.ts";
import { processImage } from "../../utils/image-process.ts";
import { detectSupportedImageMimeTypeFromFile } from "../../utils/mime.ts";
import { formatPathRelativeToCwdOrAbsolute } from "../../utils/paths.ts";
import { defineTool, type ToolDefinition, type ToolRenderResultOptions } from "../extensions/types.ts";
import { resolveReadPathAsync, resolveToCwd } from "./path-utils.ts";
import { formatReadLineRange, getTextOutput, renderToolPath, replaceTabs, str } from "./render-utils.ts";
import { wrapToolDefinition } from "./tool-definition-wrapper.ts";
import { DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES, formatSize, type TruncationResult, truncateHead } from "./truncate.ts";

const readSchema = Type.Object({
	path: Type.String({
		description: "Path to the file to read (relative or absolute)",
	}),
	offset: Type.Optional(
		Type.Integer({
			description: "Line number to start reading from (1-indexed)",
		}),
	),
	limit: Type.Optional(Type.Integer({ description: "Maximum number of lines to read", minimum: 1 })),
});

export type ReadToolInput = Static<typeof readSchema>;

/** The resolved path as one shell word, so the bash fallback opens the file read resolved (after `@`/`~`). */
function shellPath(path: string): string {
	return /^[\w./-]+$/.test(path) ? path : `'${path.replaceAll("'", "'\\''")}'`;
}

export interface ReadToolDetails {
	truncation?: TruncationResult;
	/** Id of the text-only model that read this image; that model got a placeholder instead of the image. */
	imageUnsupportedByModel?: string;
}

interface CompactReadClassification {
	kind: "docs" | "resource" | "skill";
	label: string;
}

const COMPACT_RESOURCE_FILE_NAMES = new Set([
	"AGENTS.md",
	"AGENTS.local.md",
	"AGENTS.MD",
	"AGENTS.local.MD",
	"CLAUDE.md",
	"CLAUDE.local.md",
	"CLAUDE.MD",
	"CLAUDE.local.MD",
]);

/**
 * Pluggable operations for the read tool.
 * Override these to delegate file reading to remote systems (for example SSH).
 */
export interface ReadFileStat {
	size: number;
}

export interface ReadOperations {
	/** Read file contents as a Buffer */
	readFile: (absolutePath: string) => Promise<Buffer>;
	/** Read a byte range as a Buffer. End is exclusive. */
	readRange?: (absolutePath: string, start: number, end: number) => Promise<Buffer>;
	/** Stream file contents in chunks for bounded text reads. */
	createReadStream?: (absolutePath: string, options: { signal?: AbortSignal }) => AsyncIterable<Uint8Array>;
	/** Get file metadata before reading contents. */
	stat?: (absolutePath: string) => Promise<ReadFileStat>;
	/** Check if file is readable (throw if not) */
	access: (absolutePath: string) => Promise<void>;
	/** Detect image MIME type, return null or undefined for non-images */
	detectImageMimeType?: (absolutePath: string) => Promise<string | null | undefined>;
}

async function readLocalRange(path: string, start: number, end: number): Promise<Buffer> {
	const length = Math.max(0, end - start);
	const buffer = Buffer.alloc(length);
	const file = await fsOpen(path, "r");
	try {
		const { bytesRead } = await file.read(buffer, 0, length, start);
		return buffer.subarray(0, bytesRead);
	} finally {
		await file.close();
	}
}

async function* readLocalFileChunks(path: string, _options: { signal?: AbortSignal }): AsyncGenerator<Uint8Array> {
	const file = await fsOpen(path, "r");
	try {
		const stats = await file.stat();
		const end = stats.isFile() && stats.size > 0 ? stats.size - 1 : undefined;
		// Do not pass the signal to the stream: aborting before iteration starts can emit an unhandled error.
		yield* file.createReadStream({ end, autoClose: false });
	} finally {
		await file.close();
	}
}

const defaultReadOperations: ReadOperations = {
	readFile: (path) => fsReadFile(path),
	readRange: readLocalRange,
	createReadStream: readLocalFileChunks,
	stat: (path) => fsStat(path),
	access: (path) => fsAccess(path, constants.R_OK),
	detectImageMimeType: detectSupportedImageMimeTypeFromFile,
};

function isPathWithinRoot(filePath: string, rootPath: string): boolean {
	const relativePath = relative(rootPath, filePath);
	if (relativePath === "") return true;
	const escapesRoot = relativePath === ".." || relativePath.startsWith(`..${sep}`);
	return !escapesRoot && !isAbsolute(relativePath);
}

async function resolveAgentConfigReadPath(filePath: string, cwd: string, agentConfigRoot: string): Promise<string> {
	const requestedPath = resolveToCwd(filePath, cwd);
	const [canonicalPath, canonicalRoot] = await Promise.all([fsRealpath(requestedPath), fsRealpath(agentConfigRoot)]);
	if (isPathWithinRoot(canonicalPath, canonicalRoot)) return canonicalPath;
	throw new Error(`Read access denied: ${filePath} resolves outside allowed roots`);
}

async function resolveReadToolPath(
	filePath: string,
	cwd: string,
	agentConfigRoot: string | undefined,
): Promise<string> {
	if (agentConfigRoot) return resolveAgentConfigReadPath(filePath, cwd, agentConfigRoot);
	return resolveReadPathAsync(filePath, cwd);
}

export interface ReadToolOptions {
	/** Whether to auto-resize images to 2000x2000 max. Default: true */
	autoResizeImages?: boolean;
	/** Custom operations for file reading. Default: local filesystem */
	operations?: ReadOperations;
}

interface InternalReadToolOptions extends ReadToolOptions {
	agentConfigRoot?: string;
}

type ReadRenderArgs = {
	path?: string;
	file_path?: string;
	offset?: unknown;
	limit?: unknown;
};

function styledReadLineRange(args: ReadRenderArgs | undefined, theme: Theme): string {
	const range = formatReadLineRange(args?.offset, args?.limit);
	return range ? theme.fg("warning", range) : "";
}

function formatReadCall(args: ReadRenderArgs | undefined, theme: Theme, cwd: string): string {
	const pathDisplay = renderToolPath(str(args?.file_path ?? args?.path), theme, cwd);
	return `${theme.fg("toolTitle", theme.bold("read"))} ${pathDisplay}${styledReadLineRange(args, theme)}`;
}

function trimTrailingEmptyLines(lines: string[]): string[] {
	let end = lines.length;
	while (end > 0 && lines[end - 1] === "") {
		end--;
	}
	return lines.slice(0, end);
}

interface StreamReadSelection {
	totalFileLines: number;
	endLine: number;
	selectedContent: string;
	truncation: TruncationResult;
	firstLineBytes: number;
}

interface ReadTextBufferResult {
	buffer: Buffer;
	fileSize?: number;
	rangeLimited: boolean;
	streamSelection?: StreamReadSelection;
}

function canUseHeadRangeRead(
	fileStat: ReadFileStat | undefined,
	ops: ReadOperations,
	offset: number | undefined,
	limit: number | undefined,
): boolean {
	if (!fileStat || !ops.readRange || fileStat.size <= DEFAULT_MAX_BYTES) {
		return false;
	}
	if (offset !== undefined && offset > 1) {
		return false;
	}
	return limit === undefined || limit > DEFAULT_MAX_LINES;
}

function canStreamRange(offset: number | undefined, limit: number | undefined): boolean {
	return (
		(offset === undefined || Number.isInteger(offset)) &&
		(limit === undefined || (Number.isInteger(limit) && limit >= 0))
	);
}

async function selectLinesFromStream(
	chunks: AsyncIterable<Uint8Array>,
	startLine: number,
	limit: number | undefined,
	signal: AbortSignal | undefined,
): Promise<StreamReadSelection> {
	const endLine = limit === undefined ? Number.POSITIVE_INFINITY : startLine + limit;
	const decoder = new TextDecoder("utf-8", { ignoreBOM: true });
	const storedLines: string[] = [];
	let storedBytes = 0;
	let storedPastCaps = false;
	let lineIndex = 0;
	let selectedLineCount = 0;
	let selectedBytes = 0;
	let firstLineBytes = 0;
	let lastSelectedLineEmpty = true;
	let hasDecodedText = false;
	let fileEndsWithNewline = false;
	let pieces: string[] | undefined = [];
	let lineBytes = 0;
	let lineHasText = false;

	const appendToLine = (text: string, start: number, end: number) => {
		lineHasText = true;
		const piece = text.slice(start, end);
		const pieceBytes = Buffer.byteLength(piece, "utf-8");
		selectedBytes += pieceBytes;
		if (pieces && lineBytes <= DEFAULT_MAX_BYTES) pieces.push(piece);
		lineBytes += pieceBytes;
	};
	const finishLine = () => {
		if (selectedLineCount > 0) selectedBytes++;
		if (selectedLineCount === 0) firstLineBytes = lineBytes;
		if (pieces) {
			if (storedLines.length > DEFAULT_MAX_LINES || storedBytes > DEFAULT_MAX_BYTES) storedPastCaps = true;
			const text = pieces.join("");
			storedBytes += Buffer.byteLength(text, "utf-8") + (storedLines.length > 0 ? 1 : 0);
			storedLines.push(text);
		}
		selectedLineCount++;
		lastSelectedLineEmpty = !lineHasText;
		pieces = storedPastCaps ? undefined : [];
		lineBytes = 0;
		lineHasText = false;
	};
	const select = (text: string) => {
		if (text.length > 0) {
			hasDecodedText = true;
			fileEndsWithNewline = text.endsWith("\n");
		}
		let position = 0;
		while (true) {
			const selected = lineIndex >= startLine && lineIndex < endLine;
			const newline = text.indexOf("\n", position);
			const end = newline === -1 ? text.length : newline;
			if (selected && end > position) appendToLine(text, position, end);
			if (newline === -1) break;
			if (selected) finishLine();
			lineIndex++;
			position = newline + 1;
		}
	};

	for await (const chunk of chunks) {
		if (signal?.aborted) throw new Error("Operation aborted");
		select(decoder.decode(chunk, { stream: true }));
	}
	select(decoder.decode());
	if (lineIndex >= startLine && lineIndex < endLine) finishLine();

	const splitLineCount = lineIndex + 1;
	const totalFileLines = Math.max(1, lineIndex + (hasDecodedText && fileEndsWithNewline ? 0 : 1));
	const selectedEndLine = limit === undefined ? splitLineCount : Math.min(startLine + limit, splitLineCount);
	const endsOnBlankLine = selectedLineCount > 0 && selectedEndLine <= totalFileLines && lastSelectedLineEmpty;
	const selectedContent = storedLines.join("\n");
	const truncation = truncateHead(endsOnBlankLine ? `${selectedContent}\n` : selectedContent);
	const selectedContentEndsWithNewline = selectedLineCount > 1 && lastSelectedLineEmpty;
	return {
		totalFileLines,
		endLine: selectedEndLine,
		selectedContent,
		truncation: {
			...truncation,
			totalLines: selectedLineCount - (selectedContentEndsWithNewline ? 1 : 0) + (endsOnBlankLine ? 1 : 0),
			totalBytes: selectedBytes + (endsOnBlankLine ? 1 : 0),
		},
		firstLineBytes,
	};
}

function canUseStreamRead(
	fileStat: ReadFileStat | undefined,
	ops: ReadOperations,
	offset: number | undefined,
	limit: number | undefined,
): boolean {
	if (!fileStat || !ops.createReadStream || fileStat.size <= DEFAULT_MAX_BYTES) return false;
	if (canUseHeadRangeRead(fileStat, ops, offset, limit)) return false;
	return canStreamRange(offset, limit);
}

async function readTextBuffer(
	absolutePath: string,
	ops: ReadOperations,
	offset: number | undefined,
	limit: number | undefined,
	signal: AbortSignal | undefined,
): Promise<ReadTextBufferResult> {
	const fileStat = ops.stat ? await ops.stat(absolutePath) : undefined;
	const readRange = ops.readRange;
	if (readRange && canUseHeadRangeRead(fileStat, ops, offset, limit)) {
		return {
			// One extra byte shows whether a line of exactly DEFAULT_MAX_BYTES ends at the limit.
			buffer: await readRange(absolutePath, 0, DEFAULT_MAX_BYTES + 1),
			fileSize: fileStat?.size,
			rangeLimited: true,
		};
	}
	if (fileStat && ops.createReadStream && canUseStreamRead(fileStat, ops, offset, limit)) {
		const streamSelection = await selectLinesFromStream(
			ops.createReadStream(absolutePath, { signal }),
			offset ? Math.max(0, offset - 1) : 0,
			limit,
			signal,
		);
		return {
			buffer: Buffer.from(streamSelection.selectedContent, "utf-8"),
			fileSize: fileStat.size,
			rangeLimited: false,
			streamSelection,
		};
	}
	return {
		buffer: await ops.readFile(absolutePath),
		fileSize: fileStat?.size,
		rangeLimited: false,
	};
}

function formatStreamReadResult(
	absolutePath: string,
	offset: number | undefined,
	limit: number | undefined,
	selection: StreamReadSelection,
): { outputText: string; details?: ReadToolDetails } {
	const startLine = offset ? Math.max(0, offset - 1) : 0;
	const startLineDisplay = startLine + 1;
	if (startLine >= selection.totalFileLines) {
		throw new Error(`Offset ${offset} is beyond end of file (${selection.totalFileLines} lines total)`);
	}

	const { truncation } = selection;
	if (truncation.firstLineExceedsLimit) {
		const firstLineSize = formatSize(selection.firstLineBytes);
		return {
			outputText: `[Line ${startLineDisplay} is ${firstLineSize}, exceeds ${formatSize(DEFAULT_MAX_BYTES)} limit. Use bash: sed -n '${startLineDisplay}p' ${shellPath(absolutePath)} | head -c ${DEFAULT_MAX_BYTES}]`,
			details: { truncation },
		};
	}
	if (truncation.truncated) {
		const endLineDisplay = startLineDisplay + truncation.outputLines - 1;
		const nextOffset = endLineDisplay + 1;
		const outputText =
			truncation.truncatedBy === "lines"
				? `${truncation.content}\n\n[Showing lines ${startLineDisplay}-${endLineDisplay} of ${selection.totalFileLines}. Use offset=${nextOffset} to continue.]`
				: `${truncation.content}\n\n[Showing lines ${startLineDisplay}-${endLineDisplay} of ${selection.totalFileLines} (${formatSize(DEFAULT_MAX_BYTES)} limit). Use offset=${nextOffset} to continue.]`;
		return { outputText, details: { truncation } };
	}
	if (limit !== undefined && selection.endLine < selection.totalFileLines) {
		const remaining = selection.totalFileLines - selection.endLine;
		const nextOffset = selection.endLine + 1;
		return {
			outputText: `${selection.selectedContent}\n\n[${remaining} more lines in file. Use offset=${nextOffset} to continue.]`,
		};
	}
	return { outputText: selection.selectedContent };
}

function toPosixPath(filePath: string): string {
	return filePath.split(sep).join("/");
}

function getPiDocsClassification(absolutePath: string): CompactReadClassification | undefined {
	const packageRoot = dirname(getReadmePath());
	const relativePath = relative(resolvePath(packageRoot), resolvePath(absolutePath));
	if (
		relativePath === "" ||
		relativePath === ".." ||
		relativePath.startsWith(`..${sep}`) ||
		isAbsolute(relativePath)
	) {
		return undefined;
	}

	const label = toPosixPath(relativePath);
	if (label === "README.md" || label.startsWith("docs/") || label.startsWith("examples/")) {
		return { kind: "docs", label };
	}
	return undefined;
}

function getCompactReadClassification(
	args: ReadRenderArgs | undefined,
	cwd: string,
): CompactReadClassification | undefined {
	const rawPath = str(args?.file_path ?? args?.path);
	if (!rawPath) return undefined;

	const absolutePath = resolveToCwd(rawPath, cwd);
	const fileName = basename(absolutePath);
	if (fileName === "SKILL.md") {
		return {
			kind: "skill",
			label: basename(dirname(absolutePath)) || fileName,
		};
	}

	const docsClassification = getPiDocsClassification(absolutePath);
	if (docsClassification) return docsClassification;

	if (COMPACT_RESOURCE_FILE_NAMES.has(fileName)) {
		return {
			kind: "resource",
			label: formatPathRelativeToCwdOrAbsolute(absolutePath, cwd),
		};
	}

	return undefined;
}

function formatCompactReadCall(
	classification: CompactReadClassification,
	args: ReadRenderArgs | undefined,
	theme: Theme,
): string {
	const expandHint = theme.fg("dim", ` (${keyText("app.tools.expand")} to expand)`);
	if (classification.kind === "skill") {
		return (
			theme.fg("customMessageLabel", `\x1b[1m[skill]\x1b[22m `) +
			theme.fg("customMessageText", classification.label) +
			styledReadLineRange(args, theme) +
			expandHint
		);
	}

	return (
		theme.fg("toolTitle", theme.bold(`read ${classification.kind}`)) +
		" " +
		theme.fg("accent", classification.label) +
		styledReadLineRange(args, theme) +
		expandHint
	);
}

function formatReadResult(
	args: ReadRenderArgs | undefined,
	result: {
		content: (TextContent | ImageContent)[];
		details?: ReadToolDetails;
	},
	options: ToolRenderResultOptions,
	theme: Theme,
	showImages: boolean,
	_cwd: string,
	isError: boolean,
): string {
	const imageModel = result.details?.imageUnsupportedByModel;
	const imageWarning = imageModel
		? `\n${theme.fg("warning", `[${imageModel} does not support images; it saw a placeholder instead]`)}`
		: "";
	if (!options.expanded && !isError) {
		return imageWarning;
	}

	const rawPath = str(args?.file_path ?? args?.path);
	const output = getTextOutput(result, showImages);
	const lang = !isError && rawPath ? getLanguageFromPath(rawPath) : undefined;
	const renderedLines = lang ? highlightCode(replaceTabs(output), lang) : output.split("\n");
	const lines = trimTrailingEmptyLines(renderedLines);
	const maxLines = options.expanded ? lines.length : 10;
	const displayLines = lines.slice(0, maxLines);
	const remaining = lines.length - maxLines;
	let text = `\n${displayLines.map((line) => (lang ? replaceTabs(line) : theme.fg("toolOutput", replaceTabs(line)))).join("\n")}`;
	if (remaining > 0) {
		text += `${theme.fg("muted", `\n... (${remaining} more lines,`)} ${keyHint("app.tools.expand", "to expand")}${theme.fg("muted", ")")}`;
	}

	const truncation = result.details?.truncation;
	if (truncation?.truncated) {
		if (truncation.firstLineExceedsLimit) {
			text += `\n${theme.fg("warning", `[First line exceeds ${formatSize(truncation.maxBytes ?? DEFAULT_MAX_BYTES)} limit]`)}`;
		} else if (truncation.truncatedBy === "lines") {
			text += `\n${theme.fg("warning", `[Truncated: showing ${truncation.outputLines} of ${truncation.totalLines} lines (${truncation.maxLines ?? DEFAULT_MAX_LINES} line limit)]`)}`;
		} else {
			text += `\n${theme.fg("warning", `[Truncated: ${truncation.outputLines} lines shown (${formatSize(truncation.maxBytes ?? DEFAULT_MAX_BYTES)} limit)]`)}`;
		}
	}
	return text + imageWarning;
}

function createReadToolDefinitionInternal(
	cwd: string,
	options?: InternalReadToolOptions,
): ToolDefinition<typeof readSchema, ReadToolDetails | undefined> {
	const autoResizeImages = options?.autoResizeImages ?? true;
	const agentConfigRoot = options?.agentConfigRoot;
	const ops = options?.operations ?? defaultReadOperations;
	return {
		name: "read",
		label: "read",
		approvalKind: "read-only",
		description: `Read the contents of a file. Supports text files and images (jpg, png, gif, webp, bmp). Images are sent as attachments. For text files, output is truncated to ${DEFAULT_MAX_LINES} lines or ${DEFAULT_MAX_BYTES / 1024}KB (whichever is hit first). Use offset/limit for large files. When you need the full file, continue with offset until complete.`,
		promptSnippet: "Read file contents",
		promptGuidelines: ["Use read to examine files instead of cat or sed."],
		approvalRequired: false,
		parameters: readSchema,
		async execute(
			_toolCallId,
			{ path, offset, limit }: { path: string; offset?: number; limit?: number },
			signal?: AbortSignal,
			_onUpdate?,
			ctx?,
		) {
			return new Promise<{
				content: (TextContent | ImageContent)[];
				details: ReadToolDetails | undefined;
			}>((resolve, reject) => {
				if (signal?.aborted) {
					reject(new Error("Operation aborted"));
					return;
				}
				let aborted = false;
				const onAbort = () => {
					aborted = true;
					reject(new Error("Operation aborted"));
				};
				signal?.addEventListener("abort", onAbort, { once: true });

				(async () => {
					try {
						const absolutePath = await resolveReadToolPath(path, cwd, agentConfigRoot);
						if (aborted) return;
						// Check if file exists and is readable.
						await ops.access(absolutePath);
						if (aborted) return;
						const mimeType = ops.detectImageMimeType ? await ops.detectImageMimeType(absolutePath) : undefined;
						let content: (TextContent | ImageContent)[];
						let details: ReadToolDetails | undefined;
						if (mimeType) {
							// Read image as binary.
							const buffer = await ops.readFile(absolutePath);
							const processed = await processImage(buffer, mimeType, {
								autoResizeImages,
							});
							if (!processed.ok) {
								content = [{ type: "text", text: `Read image file [${mimeType}]\n${processed.message}` }];
							} else {
								let textNote = `Read image file [${processed.mimeType}]`;
								if (processed.hints.length > 0) textNote += `\n${processed.hints.join("\n")}`;
								// The model never sees this: a text-only model gets a placeholder from pi-ai instead.
								if (ctx?.model && !ctx.model.input.includes("image")) {
									details = { imageUnsupportedByModel: ctx.model.id };
								}
								content = [
									{ type: "text", text: textNote },
									{
										type: "image",
										data: processed.data,
										mimeType: processed.mimeType,
									},
								];
							}
						} else {
							// Read text content with a bounded head read or a line-streamed page for oversized files.
							const readResult = await readTextBuffer(absolutePath, ops, offset, limit, signal);
							if (readResult.streamSelection) {
								const formatted = formatStreamReadResult(
									absolutePath,
									offset,
									limit,
									readResult.streamSelection,
								);
								content = [{ type: "text", text: formatted.outputText }];
								details = formatted.details;
							} else {
								const { buffer, fileSize, rangeLimited } = readResult;
								const textContent = buffer.toString("utf-8");
								const allLines = textContent.split("\n");
								const rangeHasMoreLines = buffer.length !== fileSize;
								const firstLineCut = rangeLimited && allLines.length === 1;
								// Drop a partial final line or the empty entry after a final newline.
								const discardLastLine = rangeHasMoreLines || allLines.at(-1) === "";
								if (rangeLimited && allLines.length > 1 && discardLastLine) allLines.pop();
								// A final newline ends the last line; it does not start another one.
								const endsWithNewline =
									!rangeLimited && allLines.length > 1 && allLines[allLines.length - 1] === "";
								const lineCount = endsWithNewline ? allLines.length - 1 : allLines.length;
								// A head read does not know how many lines the whole file has.
								const totalFileLines = rangeLimited ? "file" : String(lineCount);
								// Apply offset if specified. Convert from 1-indexed input to 0-indexed array access.
								const startLine = offset ? Math.max(0, offset - 1) : 0;
								const startLineDisplay = startLine + 1;
								// Check if offset is out of bounds.
								if (startLine >= lineCount) {
									throw new Error(`Offset ${offset} is beyond end of file (${lineCount} lines total)`);
								}
								const endLine =
									limit === undefined ? allLines.length : Math.min(startLine + limit, allLines.length);
								const selectedLines = allLines.slice(startLine, endLine);
								const selectedContent = selectedLines.join("\n");
								// Give a selected blank line its terminator so truncateHead counts it as a line.
								const endsOnBlankLine = endLine <= lineCount && selectedLines.at(-1) === "";
								const truncation = truncateHead(endsOnBlankLine ? `${selectedContent}\n` : selectedContent);
								let outputText: string;
								if (truncation.firstLineExceedsLimit || firstLineCut) {
									// First line alone exceeds the byte limit. Point the model at a bash fallback.
									const firstLine = allLines[startLine];
									if (firstLine === undefined && !firstLineCut)
										throw new Error(`Line ${startLine} is missing from ${path}`);
									let firstLineSize: string;
									if (firstLineCut) {
										firstLineSize = `more than ${formatSize(DEFAULT_MAX_BYTES)}`;
									} else {
										if (firstLine === undefined) throw new Error(`Line ${startLine} is missing from ${path}`);
										firstLineSize = formatSize(Buffer.byteLength(firstLine, "utf-8"));
									}
									outputText = `[Line ${startLineDisplay} is ${firstLineSize}, exceeds ${formatSize(DEFAULT_MAX_BYTES)} limit. Use bash: sed -n '${startLineDisplay}p' ${shellPath(absolutePath)} | head -c ${DEFAULT_MAX_BYTES}]`;
									details = {
										truncation: rangeLimited
											? { ...truncation, totalBytes: fileSize ?? truncation.totalBytes }
											: truncation,
									};
								} else if (rangeLimited && rangeHasMoreLines && !truncation.truncated) {
									const endLineDisplay = startLineDisplay + truncation.outputLines - 1;
									const nextOffset = endLineDisplay + 1;
									outputText = `${selectedContent}\n\n[Showing lines ${startLineDisplay}-${endLineDisplay} of file (${formatSize(DEFAULT_MAX_BYTES)} limit). Use offset=${nextOffset} to continue.]`;
									details = {
										truncation: {
											...truncation,
											content: selectedContent,
											outputBytes: Buffer.byteLength(selectedContent, "utf-8"),
											truncated: true,
											truncatedBy: "bytes",
											totalBytes: fileSize ?? truncation.totalBytes,
										},
									};
								} else if (truncation.truncated) {
									// Truncation occurred. Build an actionable continuation notice.
									const endLineDisplay = startLineDisplay + truncation.outputLines - 1;
									const nextOffset = endLineDisplay + 1;
									outputText = truncation.content;
									if (truncation.truncatedBy === "lines") {
										outputText += `\n\n[Showing lines ${startLineDisplay}-${endLineDisplay} of ${totalFileLines}. Use offset=${nextOffset} to continue.]`;
									} else {
										outputText += `\n\n[Showing lines ${startLineDisplay}-${endLineDisplay} of ${totalFileLines} (${formatSize(DEFAULT_MAX_BYTES)} limit). Use offset=${nextOffset} to continue.]`;
									}
									// A head read counts only the lines in its buffer, not the file's line total.
									details = {
										truncation: rangeLimited
											? {
													...truncation,
													truncatedBy: "bytes",
													totalBytes: fileSize ?? truncation.totalBytes,
												}
											: truncation,
									};
								} else if (limit !== undefined && endLine < lineCount) {
									// User-specified limit stopped early, but the file still has more content.
									const remaining = lineCount - endLine;
									const nextOffset = endLine + 1;
									outputText = `${selectedContent}\n\n[${remaining} more lines in file. Use offset=${nextOffset} to continue.]`;
								} else {
									// No truncation and no remaining user-limited content.
									outputText = selectedContent;
								}
								content = [{ type: "text", text: outputText }];
							}
						}

						if (aborted) return;
						signal?.removeEventListener("abort", onAbort);
						resolve({ content, details });
					} catch (error: unknown) {
						signal?.removeEventListener("abort", onAbort);
						if (!aborted) reject(error);
					}
				})();
			});
		},
		renderCall(args, theme, context) {
			const text = (context.lastComponent as Text | undefined) ?? new Text("", 0, 0);
			const classification = !context.expanded ? getCompactReadClassification(args, context.cwd) : undefined;
			text.setText(
				classification
					? formatCompactReadCall(classification, args, theme)
					: formatReadCall(args, theme, context.cwd),
			);
			return text;
		},
		renderResult(result, options, theme, context) {
			const text = (context.lastComponent as Text | undefined) ?? new Text("", 0, 0);
			text.setText(
				formatReadResult(context.args, result, options, theme, context.showImages, context.cwd, context.isError),
			);
			return text;
		},
	};
}

export function createReadToolDefinition(
	cwd: string,
	options?: ReadToolOptions,
): ToolDefinition<typeof readSchema, ReadToolDetails | undefined> {
	return createReadToolDefinitionInternal(cwd, options);
}

export function createAgentConfigReadToolDefinition(cwd: string, agentConfigRoot: string) {
	return defineTool(createReadToolDefinitionInternal(cwd, { agentConfigRoot }));
}

export function createReadTool(
	cwd: string,
	options?: ReadToolOptions,
): AgentTool<typeof readSchema, ReadToolDetails | undefined> {
	return wrapToolDefinition(createReadToolDefinition(cwd, options));
}
