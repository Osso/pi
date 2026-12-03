import { readFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { visibleWidth } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { describe, expect, it } from "vitest";
import { formatExtensionInventory } from "../src/cli/list-extensions.ts";
import { formatToolInventory } from "../src/cli/list-tools.ts";
import type { Extension, ToolInfo } from "../src/core/extensions/types.ts";
import { BUILTIN_SLASH_COMMANDS } from "../src/core/slash-commands.ts";

function inventoryTool(name: string, source: string, description: string): ToolInfo {
	return {
		name,
		description,
		parameters: Type.Object({}),
		sourceInfo: { path: `/fixture/${name}.ts`, source, scope: "project", origin: "top-level" },
	};
}

function projectExtension(name: string): Extension {
	const path = `/repo/.pi/extensions/${name}`;
	return {
		path,
		resolvedPath: path,
		sourceInfo: { path, source: "auto", scope: "project", origin: "top-level" },
		handlers: new Map(),
		approvalReviewers: [],
		toolGates: [],
		tools: new Map(),
		messageRenderers: new Map(),
		commands: new Map(),
		flags: new Map(),
		shortcuts: new Map(),
	};
}

describe("tool inventory", () => {
	it("formats active and inactive tools with their sources", () => {
		const tools: ToolInfo[] = [
			{
				name: "read",
				description: "Read file contents",
				parameters: Type.Object({}),
				sourceInfo: {
					path: "<builtin:read>",
					source: "builtin",
					scope: "temporary",
					origin: "top-level",
				},
			},
			{
				name: "spawn_agent",
				description: "Start a sub-agent",
				parameters: Type.Object({}),
				sourceInfo: {
					path: "/repo/extensions/agents-core.ts",
					source: "extension:agents-core",
					scope: "project",
					origin: "top-level",
				},
			},
		];

		expect(formatToolInventory(tools, ["spawn_agent"])).toBe(
			[
				"Available tools (2)",
				"",
				"active  tool         source                 description",
				"------  -----------  ---------------------  ------------------",
				"no      read         builtin                Read file contents",
				"yes     spawn_agent  extension:agents-core  Start a sub-agent",
			].join("\n"),
		);
	});

	it("keeps default terminal output compact", () => {
		const tools: ToolInfo[] = [
			{
				name: "bash",
				description:
					"Execute a bash command in the current working directory. Returns stdout and stderr. Output is truncated to last 2000 lines or 10KB.",
				parameters: Type.Object({}),
				sourceInfo: {
					path: "<builtin:bash>",
					source: "builtin",
					scope: "temporary",
					origin: "top-level",
				},
			},
		];

		const output = formatToolInventory(tools, ["bash"]);
		expect(output).toContain("Execute a bash command in the current working direc...");
		expect(output.split("\n").every((line) => line.length <= 100)).toBe(true);
	});

	it.each([
		{ description: "日報".repeat(27), truncated: `${"日報".repeat(12)}日...` },
		{ description: `${"a".repeat(50)}😀xyz`, truncated: `${"a".repeat(50)}...` },
	])("truncates a tool description at whole terminal cells", ({ description, truncated }) => {
		const output = formatToolInventory([inventoryTool("read", "builtin", description)], ["read"]);
		expect(output).toContain(truncated);
		expect(output.split("\n").every((line) => visibleWidth(line) <= 100)).toBe(true);
	});

	it("aligns tool descriptions after wide source names", () => {
		const description = "Report contents";
		const tools = [
			inventoryTool("read", "extension:note", description),
			inventoryTool("scan", "extension:日報", description),
		];
		const [, , header, , ...rows] = formatToolInventory(tools, ["read"]).split("\n");
		const descriptionColumn = header?.indexOf("description");
		expect(rows.map((row) => visibleWidth(row.slice(0, row.indexOf(description))))).toEqual([
			descriptionColumn,
			descriptionColumn,
		]);
	});

	it("keeps a multi-line description on its tool row", () => {
		const tools: ToolInfo[] = [
			{
				name: "report_title",
				description: "Read the report.\nReturn its title.",
				parameters: Type.Object({}),
				sourceInfo: { path: "/ext/report.ts", source: "extension:report", scope: "temporary", origin: "top-level" },
			},
		];

		const lines = formatToolInventory(tools, ["report_title"]).split("\n");
		expect(lines).toEqual(["Available tools (1)", "", expect.any(String), expect.any(String), expect.any(String)]);
		expect(lines[4]).toMatch(/^yes\s+report_title\s+extension:report\s+Read the report\. Return its title\.$/);
	});

	it("keeps Hostrun out of serialized public package and tool inventory metadata", () => {
		const packageJson = readFileSync(resolve(__dirname, "../../../package.json"), "utf8");
		const packageLockJson = readFileSync(resolve(__dirname, "../../../package-lock.json"), "utf8");
		const publicPackageMetadata = JSON.stringify({ packageJson, packageLockJson });

		expect(publicPackageMetadata).not.toContain("packages/coding-agent/extensions/hostrun");
		expect(publicPackageMetadata).not.toContain("@earendil-works/pi-hostrun-extension");
		expect(publicPackageMetadata).not.toContain("hostrun_eval");
	});

	it("shows an explicit empty state when no tools are available", () => {
		expect(formatToolInventory([], [])).toBe("Available tools: none");
	});

	it("registers /tools as a built-in slash command", () => {
		expect(BUILTIN_SLASH_COMMANDS).toContainEqual({
			name: "tools",
			description: "Show available tools",
		});
	});
});

describe("extension inventory", () => {
	it("formats loaded extension inventory with registered resource counts", () => {
		const extension = {
			path: "<first-party:agents-core>",
			resolvedPath: "<first-party:agents-core>",
			sourceInfo: {
				path: "<first-party:agents-core>",
				source: "first-party",
				scope: "temporary",
				origin: "top-level",
			},
			handlers: new Map([["session_start", [async () => undefined]]]),
			tools: new Map([["spawn_agent", {}]]),
			messageRenderers: new Map(),
			commands: new Map([["agents", {}]]),
			flags: new Map(),
			shortcuts: new Map(),
		} as Extension;

		expect(formatExtensionInventory([extension])).toBe(
			[
				"Loaded extensions (1)",
				"",
				"scope    source    extension    commands  tools  handlers",
				"-------  --------  -----------  --------  -----  --------",
				"runtime  built-in  agents-core  1         1      1",
			].join("\n"),
		);
	});

	it("names directory extensions by their directory so their rows differ", () => {
		const directoryExtension = (name: string) =>
			({
				path: `/repo/.pi/extensions/${name}/index.ts`,
				resolvedPath: `/repo/.pi/extensions/${name}/index.ts`,
				sourceInfo: {
					path: `/repo/.pi/extensions/${name}/index.ts`,
					source: "auto",
					scope: "project",
					origin: "top-level",
				},
				handlers: new Map([["session_start", [async () => undefined]]]),
				tools: new Map(),
				messageRenderers: new Map(),
				commands: new Map(),
				flags: new Map(),
				shortcuts: new Map(),
			}) as Extension;

		const rows = formatExtensionInventory([directoryExtension("journal"), directoryExtension("review")])
			.split("\n")
			.slice(4);

		expect(rows).toEqual([
			"project  auto    journal/index.ts  0         0      1",
			"project  auto    review/index.ts   0         0      1",
		]);
	});

	it("aligns extension counts after wide filenames", () => {
		const [, , header, , ...rows] = formatExtensionInventory([
			projectExtension("notes.ts"),
			projectExtension("日報.ts"),
		]).split("\n");
		const commandsColumn = header?.indexOf("commands");
		expect(rows.map((row) => visibleWidth(row.slice(0, row.indexOf("0"))))).toEqual([commandsColumn, commandsColumn]);
	});

	it.skipIf(sep === "\\")("escapes tabs in filenames without conflating literal backslashes", () => {
		const filenames = ["日報\t.ts", "日報\\t.ts", "notes\\backup.ts", "notes.ts"];
		const [, , header, , ...rows] = formatExtensionInventory(filenames.map(projectExtension)).split("\n");
		const labelColumn = header.indexOf("extension");
		const commandsColumn = header.indexOf("commands");

		expect(rows.map((row) => row.slice(labelColumn, row.indexOf("0")).trimEnd()).sort()).toEqual(
			["日報\\t.ts", "日報\\\\t.ts", "notes\\backup.ts", "notes.ts"].sort(),
		);
		expect(rows.map((row) => visibleWidth(row.slice(0, row.indexOf("0"))))).toEqual(
			filenames.map(() => commandsColumn),
		);
	});

	it.skipIf(sep === "\\")("escapes tabs in full paths used to disambiguate duplicate labels", () => {
		const journal = projectExtension("journal\t/lib/index.ts");
		const review = projectExtension("journal\\t/lib/index.ts");
		const rows = formatExtensionInventory([review, journal]).split("\n").slice(4);

		expect(rows).toEqual(
			expect.arrayContaining([
				expect.stringContaining("/repo/.pi/extensions/journal\\t/lib/index.ts"),
				expect.stringContaining("/repo/.pi/extensions/journal\\\\t/lib/index.ts"),
			]),
		);
		expect(rows.join("\n")).not.toContain("\t");
	});

	it("shows distinct paths for nested extensions with the same display label", () => {
		const journal = projectExtension(join("journal", "tools", "lib", "index.ts"));
		const review = projectExtension(join("review", "tools", "lib", "index.ts"));
		const rows = formatExtensionInventory([review, journal]).split("\n").slice(4);

		expect(rows).toEqual([expect.stringContaining(journal.path), expect.stringContaining(review.path)]);
	});

	it("shows an explicit empty state when no extensions are loaded", () => {
		expect(formatExtensionInventory([])).toBe("Loaded extensions: none");
	});

	it("registers /extensions as a built-in slash command", () => {
		expect(BUILTIN_SLASH_COMMANDS).toContainEqual({
			name: "extensions",
			description: "Show loaded extensions",
		});
	});
});
