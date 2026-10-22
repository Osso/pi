import { expect, it, vi } from "vitest";

const { randomUuid } = vi.hoisted(() => ({ randomUuid: vi.fn() }));
vi.mock("node:crypto", async (importOriginal) => ({
	...(await importOriginal<typeof import("node:crypto")>()),
	randomUUID: randomUuid,
}));

import { migrateSessionEntries, parseSessionEntries } from "../src/core/session-manager.ts";

it("retries a generated v1 entry ID collision before linking the next record", () => {
	randomUuid
		.mockReturnValueOnce("aaaaaaaa-0000-4000-8000-000000000001")
		.mockReturnValueOnce("aaaaaaaa-0000-4000-8000-000000000002")
		.mockReturnValueOnce("bbbbbbbb-0000-4000-8000-000000000003");
	const entries = parseSessionEntries(
		[
			{ type: "session", version: 1, id: "session", timestamp: "2026-10-21T00:00:00.000Z" },
			{ type: "custom", customType: "first", data: { "\ud800": "\udfff" } },
			{ type: "custom", customType: "second", data: null },
		]
			.map((entry) => JSON.stringify(entry))
			.join("\n"),
	);

	migrateSessionEntries(entries);

	expect(entries.slice(1)).toEqual([
		{ type: "custom", customType: "first", data: { "\ud800": "\udfff" }, id: "aaaaaaaa", parentId: null },
		{ type: "custom", customType: "second", data: null, id: "bbbbbbbb", parentId: "aaaaaaaa" },
	]);
});
