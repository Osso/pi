import type { Dirent } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import type { CommandContext } from "./server-command.ts";

/** At most this many entries, the first ones in name order: enough for path completion. */
export const LIST_DIRECTORY_LIMIT = 500;

/** A symlink counts as a directory when its target is one; a broken link is a file. */
async function isDirectoryEntry(parent: string, entry: Dirent): Promise<boolean> {
	if (entry.isDirectory()) return true;
	if (!entry.isSymbolicLink()) return false;
	try {
		return (await stat(join(parent, entry.name))).isDirectory();
	} catch {
		return false;
	}
}

/** Lists one level of a directory on this machine, so a client on another machine can complete paths. */
export async function handleListDirectory({ frame, respond, fail }: CommandContext): Promise<void> {
	const path = frame.path;
	if (typeof path !== "string" || !isAbsolute(path)) return fail("invalid_request", "path must be an absolute path");
	let entries: Dirent[];
	try {
		entries = await readdir(path, { withFileTypes: true });
	} catch (error) {
		const code = (error as NodeJS.ErrnoException).code;
		if (code === "ENOENT") return fail("not_found", `No such directory: ${path}`);
		if (code === "ENOTDIR") return fail("not_a_directory", `Not a directory: ${path}`);
		throw error;
	}
	const listed = entries
		.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
		.slice(0, LIST_DIRECTORY_LIMIT);
	return respond({
		entries: await Promise.all(
			listed.map(async (entry) => ({ name: entry.name, dir: await isDirectoryEntry(path, entry) })),
		),
	});
}
