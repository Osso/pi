import { beforeEach, describe, expect, it, vi } from "vitest";
import { selectSession } from "../src/cli/session-picker.ts";

const pickerMocks = vi.hoisted(() => {
	const ui = {
		addChild: vi.fn(),
		setFocus: vi.fn(),
		stop: vi.fn(),
		requestRender: vi.fn(),
	};
	return {
		ui,
		currentSessionsLoader: undefined as (() => Promise<Array<{ path: string; name?: string }>>) | undefined,
		allSessionsLoader: undefined as (() => Promise<Array<{ path: string; name?: string }>>) | undefined,
		archivedSessionsLoader: undefined as (() => Promise<Array<{ path: string; name?: string }>>) | undefined,
		onSelect: undefined as ((path: string) => void) | undefined,
		showError: vi.fn(),
	};
});

vi.mock("../src/cli/startup-ui.ts", () => ({
	createStartupTui: vi.fn(async () => pickerMocks.ui),
	startStartupTui: vi.fn(),
}));

vi.mock("../src/modes/interactive/components/session-selector.ts", () => ({
	SessionSelectorComponent: class {
		constructor(
			currentSessionsLoader: () => Promise<Array<{ path: string; name?: string }>>,
			allSessionsLoader: () => Promise<Array<{ path: string; name?: string }>>,
			onSelect: (path: string) => void,
			_onCancel: unknown,
			_onExit: unknown,
			_requestRender: unknown,
			options?: { archivedSessionsLoader?: () => Promise<Array<{ path: string; name?: string }>> },
		) {
			pickerMocks.currentSessionsLoader = currentSessionsLoader;
			pickerMocks.allSessionsLoader = allSessionsLoader;
			pickerMocks.archivedSessionsLoader = options?.archivedSessionsLoader;
			pickerMocks.onSelect = onSelect;
		}

		getSessionList(): object {
			return {};
		}

		showError(message: string): void {
			pickerMocks.showError(message);
		}
	},
}));

describe("session picker selection", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		pickerMocks.currentSessionsLoader = undefined;
		pickerMocks.allSessionsLoader = undefined;
		pickerMocks.archivedSessionsLoader = undefined;
		pickerMocks.onSelect = undefined;
	});

	it("keeps named-first ordering out of archived sessions", async () => {
		const newer = {
			path: "/sessions/newer.jsonl",
			name: undefined,
			modified: new Date("2026-07-29T02:00:00Z"),
			isArchived: true,
		};
		const older = {
			path: "/sessions/older.jsonl",
			name: "Older named",
			modified: new Date("2026-07-29T01:00:00Z"),
			isArchived: true,
		};

		void selectSession(
			async () =>
				[
					{ ...newer, isArchived: false },
					{ ...older, isArchived: false },
				] as never,
			async () => [],
			{} as never,
			"/control.sqlite",
			async () => [newer, older] as never,
		);
		await Promise.resolve();

		const currentSessions = await pickerMocks.currentSessionsLoader?.();
		const archivedSessions = await pickerMocks.archivedSessionsLoader?.();

		expect(currentSessions?.map((session) => session.path)).toEqual([older.path, newer.path]);
		expect(archivedSessions?.map((session) => session.path)).toEqual([newer.path, older.path]);
		expect(archivedSessions?.find((session) => session.path === older.path)?.name).toBe("Older named");
	});

	it("hides resident Supervisor and Architect sessions from Current, All, and Archived scopes", async () => {
		const currentOrdinary = {
			path: "/sessions/current-ordinary.jsonl",
			id: "current-ordinary",
			modified: new Date("2026-07-29T02:00:00Z"),
			isArchived: false,
		};
		const allOrdinary = {
			path: "/sessions/all-ordinary.jsonl",
			id: "all-ordinary",
			modified: new Date("2026-07-29T03:00:00Z"),
			isArchived: false,
		};
		const archivedOrdinary = {
			path: "/sessions/archived-ordinary.jsonl",
			id: "archived-ordinary",
			modified: new Date("2026-07-29T04:00:00Z"),
			isArchived: true,
		};
		const supervisorById = {
			path: "/sessions/supervisor.jsonl",
			id: "supervisor",
			modified: new Date("2026-07-29T05:00:00Z"),
			isArchived: false,
		};
		const architectByPath = {
			path: "/agent/architect-sessions/architect.jsonl",
			id: "ordinary",
			modified: new Date("2026-07-29T06:00:00Z"),
			isArchived: false,
		};
		const archivedSupervisorByPath = {
			path: "/agent/supervisor-sessions/supervisor.jsonl",
			id: "ordinary",
			modified: new Date("2026-07-29T07:00:00Z"),
			isArchived: true,
		};
		const archivedArchitectById = {
			path: "/sessions/architect.jsonl",
			id: "architect",
			modified: new Date("2026-07-29T08:00:00Z"),
			isArchived: true,
		};

		void selectSession(
			async () => [currentOrdinary, supervisorById, architectByPath] as never,
			async () => [currentOrdinary, allOrdinary, supervisorById, architectByPath] as never,
			{} as never,
			"/control.sqlite",
			async () => [archivedOrdinary, archivedSupervisorByPath, archivedArchitectById] as never,
		);
		await Promise.resolve();

		const currentSessions = await pickerMocks.currentSessionsLoader?.();
		const allSessions = await pickerMocks.allSessionsLoader?.();
		const archivedSessions = await pickerMocks.archivedSessionsLoader?.();

		expect(currentSessions?.map((session) => session.path)).toEqual([currentOrdinary.path]);
		expect(allSessions?.map((session) => session.path)).toEqual([allOrdinary.path, currentOrdinary.path]);
		expect(archivedSessions?.map((session) => session.path)).toEqual([archivedOrdinary.path]);
	});

	it("keeps the picker open when validating the selected session fails", async () => {
		let rejectSelection = true;
		const selection = selectSession(
			async () => [],
			async () => [],
			{} as never,
			undefined,
			undefined,
			(path) => {
				if (rejectSelection) throw new Error("Session is open in another Pi process");
				return path;
			},
		);
		await Promise.resolve();

		expect(pickerMocks.onSelect).toBeDefined();
		pickerMocks.onSelect?.("/sessions/open.jsonl");
		await Promise.resolve();

		expect(pickerMocks.ui.stop).not.toHaveBeenCalled();
		expect(pickerMocks.showError).toHaveBeenCalledWith("Session is open in another Pi process");

		rejectSelection = false;
		pickerMocks.onSelect?.("/sessions/available.jsonl");

		await expect(selection).resolves.toBe("/sessions/available.jsonl");
		expect(pickerMocks.ui.stop).toHaveBeenCalledOnce();
	});

	it("returns the session instance produced by successful validation", async () => {
		const validatedSession = { sessionId: "selected", cwd: "/project/selected" };
		const selection = selectSession(
			async () => [],
			async () => [],
			{} as never,
			undefined,
			undefined,
			(path) => {
				expect(path).toBe("/sessions/selected.jsonl");
				return validatedSession;
			},
		);
		await Promise.resolve();

		pickerMocks.onSelect?.("/sessions/selected.jsonl");

		await expect(selection).resolves.toBe(validatedSession);
	});
});
