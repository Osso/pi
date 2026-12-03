import { describe, expect, test } from "vitest";
import { parseArgs } from "../src/cli/args.ts";

describe("parseArgs required option values", () => {
	test.each([
		"--provider",
		"--model",
		"--api-key",
		"--system-prompt",
		"--append-system-prompt",
		"--subagent-of",
		"--session",
		"--session-id",
		"--fork",
		"--session-dir",
		"--models",
		"--tools",
		"-t",
		"--exclude-tools",
		"-xt",
		"--thinking",
		"--export",
	])("reports a missing value for trailing %s", (flag) => {
		const { diagnostics, unknownFlags } = parseArgs([flag]);
		expect({ diagnostics, unknownFlags }).toEqual({
			diagnostics: [{ type: "error", message: `${flag} requires a value` }],
			unknownFlags: new Map(),
		});
	});

	test.each([
		{ flag: "--provider", supplied: ["--provider", "openai"], expected: { provider: "openai" } },
		{
			flag: "--append-system-prompt",
			supplied: ["--append-system-prompt", "Context A", "--append-system-prompt", "Context B"],
			expected: { appendSystemPrompt: ["Context A", "Context B"] },
		},
		{ flag: "-t", supplied: ["--tools", "read,grep"], expected: { tools: ["read", "grep"] } },
		{ flag: "--thinking", supplied: ["--thinking", "high"], expected: { thinking: "high" } },
	])("preserves earlier values when a repeated $flag has no value", ({ flag, supplied, expected }) => {
		const parsed = parseArgs([...supplied, flag]);
		expect(parsed).toMatchObject(expected);
		expect(parsed.diagnostics).toEqual([{ type: "error", message: `${flag} requires a value` }]);
		expect(parsed.unknownFlags.size).toBe(0);
	});

	test.each([
		{ flag: "--provider", value: "--help", expected: { provider: "--help" } },
		{ flag: "--system-prompt", value: "--help", expected: { systemPrompt: "--help" } },
		{ flag: "--append-system-prompt", value: "--help", expected: { appendSystemPrompt: ["--help"] } },
		{ flag: "-xt", value: "--help,read", expected: { excludeTools: ["--help", "read"] } },
	])("consumes a supplied dash-prefixed value for $flag", ({ flag, value, expected }) => {
		const parsed = parseArgs([flag, value]);
		expect(parsed).toMatchObject(expected);
		expect(parsed.help).toBeUndefined();
		expect(parsed.diagnostics).toEqual([]);
		expect(parsed.unknownFlags.size).toBe(0);
	});

	test("warns about a supplied dash-prefixed thinking level instead of parsing it as an option", () => {
		const parsed = parseArgs(["--thinking", "--help"]);
		expect(parsed.help).toBeUndefined();
		expect(parsed.diagnostics).toEqual([
			{ type: "warning", message: expect.stringContaining('Invalid thinking level "--help"') },
		]);
	});

	test("accepts --list-models without its optional search", () => {
		const parsed = parseArgs(["--list-models"]);
		expect(parsed.listModels).toBe(true);
		expect(parsed.diagnostics).toEqual([]);
	});

	test("accepts the optional --list-models search", () => {
		const parsed = parseArgs(["--list-models", "sonnet"]);
		expect(parsed.listModels).toBe("sonnet");
		expect(parsed.diagnostics).toEqual([]);
	});

	test.each(["--list-models", "-p"])("leaves -- after %s as the end of options", (flag) => {
		const parsed = parseArgs([flag, "--", "@context.md", "--provider"]);
		expect(parsed).toMatchObject({
			fileArgs: ["@context.md"],
			messages: ["--provider"],
			diagnostics: [],
		});
		expect(parsed.unknownFlags.size).toBe(0);
	});

	test("consumes -- when it is the supplied value of a required option", () => {
		const parsed = parseArgs(["--system-prompt", "--", "--help"]);
		expect(parsed).toMatchObject({ systemPrompt: "--", help: true, messages: [], diagnostics: [] });
	});
});
