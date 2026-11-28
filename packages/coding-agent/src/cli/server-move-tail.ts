import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { createSessionTranscriptReadStream } from "../core/session-transcript.ts";
import { readJsonlLines } from "../modes/rpc/jsonl.ts";

type Entry = Record<string, unknown>;

/** The entries a large session keeps when it moves: its current branch from the latest compaction's kept entries on. */
export type CompactionTail = { entryIds: Set<string>; firstEntryId: string };

/** Where the history before the tail stays: the source machine and the session's archived transcript there. */
export type OlderHistory = { hostId: string; sessionId: string; sessionPath: string };

async function* transcriptEntries(path: string): AsyncGenerator<{ line: string; entry: Entry }> {
	for await (const line of readJsonlLines(createSessionTranscriptReadStream(path))) {
		if (!line.trim()) continue;
		let entry: unknown;
		try {
			entry = JSON.parse(line);
		} catch {
			// A partial last line (a crash mid-write) is ignored, as loading a session ignores it.
			continue;
		}
		if (entry && typeof entry === "object") yield { line, entry: entry as Entry };
	}
}

/** The ids from the root to the leaf (the last entry, as a loaded session's leaf). */
function branchToLeaf(parents: Map<string, string | null>, leaf: string | undefined): string[] {
	const branch: string[] = [];
	const seen = new Set<string>();
	for (let id = leaf; id !== undefined && !seen.has(id); id = parents.get(id) ?? undefined) {
		seen.add(id);
		branch.push(id);
	}
	return branch.reverse();
}

/**
 * Finds the tail that keeps the session's context: the latest compaction on the current branch, the entries it
 * kept, and every entry after it. Undefined when the branch has no compaction.
 */
export async function findCompactionTail(path: string): Promise<CompactionTail | undefined> {
	const parents = new Map<string, string | null>();
	const firstKept = new Map<string, string>();
	let leaf: string | undefined;
	for await (const { entry } of transcriptEntries(path)) {
		if (entry.type === "session" || typeof entry.id !== "string") continue;
		parents.set(entry.id, typeof entry.parentId === "string" ? entry.parentId : null);
		if (entry.type === "compaction" && typeof entry.firstKeptEntryId === "string")
			firstKept.set(entry.id, entry.firstKeptEntryId);
		leaf = entry.id;
	}
	const branch = branchToLeaf(parents, leaf);
	const compactionIndex = branch.map((id) => firstKept.has(id)).lastIndexOf(true);
	const compactionId = branch[compactionIndex];
	if (compactionId === undefined) return undefined;
	const keptIndex = branch.indexOf(firstKept.get(compactionId) ?? "");
	const start = keptIndex >= 0 && keptIndex < compactionIndex ? keptIndex : compactionIndex;
	return { entryIds: new Set(branch.slice(start)), firstEntryId: branch[start] ?? compactionId };
}

/**
 * Writes the moved transcript of a large session: its header, an `older_history` custom entry as the new root that
 * names where the earlier history stays, then the tail entries in file order. The first tail entry's parent becomes
 * that root, so the compaction summary and its kept entries load as before.
 */
export async function writeCompactionTail(
	path: string,
	tail: CompactionTail,
	olderHistory: OlderHistory,
	outputPath: string,
): Promise<void> {
	let rootId = randomBytes(4).toString("hex");
	while (tail.entryIds.has(rootId)) rootId = randomBytes(4).toString("hex");
	const lines: string[] = [];
	for await (const { line, entry } of transcriptEntries(path)) {
		if (entry.type === "session") {
			lines.push(line);
			lines.push(
				JSON.stringify({
					type: "custom",
					id: rootId,
					parentId: null,
					timestamp: new Date().toISOString(),
					customType: "older_history",
					data: olderHistory,
				}),
			);
		} else if (entry.id === tail.firstEntryId) lines.push(JSON.stringify({ ...entry, parentId: rootId }));
		else if (typeof entry.id === "string" && tail.entryIds.has(entry.id)) lines.push(line);
	}
	await writeFile(outputPath, `${lines.join("\n")}\n`, { flag: "wx", mode: 0o600 });
}
