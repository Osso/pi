import { expect, it } from "vitest";
import { parseArgs } from "../src/cli/args.ts";

it.each([
	["--theme", "themes"],
	["--skill", "skills"],
	["--prompt-template", "promptTemplates"],
	["--extension", "extensions"],
	["-e", "extensions"],
] as const)("reports a missing path after %s without losing earlier paths", (flag, field) => {
	const args = parseArgs([flag, "-local", flag, "./second", flag]);
	expect(args[field]).toEqual(["-local", "./second"]);
	expect(args.diagnostics).toEqual([{ type: "error", message: `${flag} requires a path` }]);
	expect(args.unknownFlags.size).toBe(0);
});
