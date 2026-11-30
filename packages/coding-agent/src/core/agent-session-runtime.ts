import { constants, copyFileSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { basename, join, parse, resolve } from "node:path";
import { resolvePath } from "../utils/paths.ts";
import type { AgentSession } from "./agent-session.ts";
import type { AgentSessionRuntimeDiagnostic, AgentSessionServices } from "./agent-session-services.ts";
import { setDesktopNotificationSessionProvider } from "./desktop-notification.ts";
import { runDetachedJobArtifactCleanup } from "./detached-job-cleanup.ts";
import { removeAbandonedEmptySession } from "./empty-session-cleanup.ts";
import type {
	ProjectTrustContext,
	ReplacedSessionContext,
	SessionShutdownEvent,
	SessionStartEvent,
} from "./extensions/index.ts";
import { emitSessionShutdownEvent } from "./extensions/runner.ts";
import { runIdleSessionArchive } from "./idle-session-archive.ts";
import type { CreateAgentSessionResult } from "./sdk.ts";
import {
	appendRestartNotice,
	type ProcessRestarter,
	resolveRestartInterruptedToolCalls,
	restartCurrentProcess,
} from "./self-restart.ts";
import { restoreArchivedSession } from "./session-archive-storage.ts";
import { assertMainSessionRuntimeAvailable, removeSessionMetadata } from "./session-control-db.ts";
import { assertSessionCwdExists, findNearestExistingCwd } from "./session-cwd.ts";
import { SessionImportFileNotFoundError } from "./session-errors.ts";
import { SessionManager } from "./session-manager.ts";

/**
 * Result returned by runtime creation.
 *
 * The caller gets the created session, its cwd-bound services, and all
 * diagnostics collected during setup.
 */
export interface CreateAgentSessionRuntimeResult extends CreateAgentSessionResult {
	services: AgentSessionServices;
	diagnostics: AgentSessionRuntimeDiagnostic[];
}

/**
 * Creates a full runtime for a target cwd and session manager.
 *
 * The factory closes over process-global fixed inputs, recreates cwd-bound
 * services for the effective cwd, resolves session options against those
 * services, and finally creates the AgentSession.
 */
export type CreateAgentSessionRuntimeFactory = (options: {
	cwd: string;
	agentDir: string;
	sessionManager: SessionManager;
	sessionStartEvent?: SessionStartEvent;
	projectTrustContext?: ProjectTrustContext;
}) => Promise<CreateAgentSessionRuntimeResult>;

interface PreparedCwdRelocation {
	projectTrustContext: ProjectTrustContext | undefined;
	targetCwd: string;
}

interface PreparedToolResultRelocation {
	relocation: PreparedCwdRelocation;
	releaseLifecycleTransition: () => void;
}

function repairDeletedProcessCwd(targetCwd: string): string | undefined {
	let previousCwd: string | undefined;
	try {
		previousCwd = process.cwd();
		if (statSync(previousCwd).isDirectory()) return undefined;
	} catch (error) {
		if (!(error instanceof Error) || !("code" in error) || (error.code !== "ENOENT" && error.code !== "ENOTDIR"))
			throw error;
	}
	process.chdir(targetCwd);
	return `Deleted process working directory${previousCwd ? ` ${previousCwd}` : ""}; recovered in ${targetCwd}.`;
}

function extractUserMessageText(content: string | Array<{ type: string; text?: string }>): string {
	if (typeof content === "string") {
		return content;
	}

	return content
		.filter((part): part is { type: "text"; text: string } => part.type === "text" && typeof part.text === "string")
		.map((part) => part.text)
		.join("");
}

/**
 * Owns the current AgentSession plus its cwd-bound services.
 *
 * Session replacement methods tear down the current runtime first, then create
 * and apply the next runtime. If creation fails, the error is propagated to the
 * caller. The caller is responsible for user-facing error handling.
 */
export class AgentSessionRuntime {
	private rebindSession?: (session: AgentSession) => Promise<void>;
	private beforeProcessRestart?: () => Promise<void> | void;
	private beforeSessionInvalidate?: () => void;
	private _session: AgentSession;
	private _services: AgentSessionServices;
	private readonly createRuntime: CreateAgentSessionRuntimeFactory;
	private _diagnostics: AgentSessionRuntimeDiagnostic[];
	private _modelFallbackMessage?: string;
	private processRestarter: ProcessRestarter = restartCurrentProcess;
	private lifecycleTransitionTail: Promise<void> = Promise.resolve();
	private preparedToolResultRelocation: PreparedToolResultRelocation | undefined;
	private readonly startupArchivePromise: Promise<void>;

	constructor(
		_session: AgentSession,
		_services: AgentSessionServices,
		createRuntime: CreateAgentSessionRuntimeFactory,
		_diagnostics: AgentSessionRuntimeDiagnostic[] = [],
		_modelFallbackMessage?: string,
		startupArchivePromise: Promise<void> = Promise.resolve(),
	) {
		this._session = _session;
		this._services = _services;
		this.createRuntime = createRuntime;
		this._diagnostics = _diagnostics;
		this._modelFallbackMessage = _modelFallbackMessage;
		this.startupArchivePromise = startupArchivePromise;
		this.bindSessionRuntimeActions();
	}

	get services(): AgentSessionServices {
		return this._services;
	}

	get session(): AgentSession {
		return this._session;
	}

	get cwd(): string {
		return this._services.cwd;
	}

	get diagnostics(): readonly AgentSessionRuntimeDiagnostic[] {
		return this._diagnostics;
	}

	get modelFallbackMessage(): string | undefined {
		return this._modelFallbackMessage;
	}

	setRebindSession(rebindSession?: (session: AgentSession) => Promise<void>): void {
		this.rebindSession = rebindSession;
	}

	/** Run synchronous host UI teardown after shutdown handlers and before session invalidation. */
	setBeforeSessionInvalidate(beforeSessionInvalidate?: () => void): void {
		this.beforeSessionInvalidate = beforeSessionInvalidate;
	}

	setBeforeProcessRestart(beforeProcessRestart?: () => Promise<void> | void): void {
		this.beforeProcessRestart = beforeProcessRestart;
	}

	setProcessRestarter(processRestarter: ProcessRestarter): void {
		this.processRestarter = processRestarter;
	}

	private async acquireLifecycleTransition(): Promise<() => void> {
		const previousTransition = this.lifecycleTransitionTail;
		let releaseTransition!: () => void;
		this.lifecycleTransitionTail = new Promise<void>((resolveTransition) => {
			releaseTransition = resolveTransition;
		});
		await previousTransition;
		return releaseTransition;
	}

	private async runLifecycleTransition<T>(transition: () => Promise<T>): Promise<T> {
		const releaseTransition = await this.acquireLifecycleTransition();
		try {
			return await transition();
		} finally {
			releaseTransition();
		}
	}

	private async emitBeforeSwitch(
		reason: "new" | "resume",
		targetSessionFile?: string,
	): Promise<{ cancelled: boolean }> {
		const runner = this.session.extensionRunner;
		if (!runner.hasHandlers("session_before_switch")) {
			return { cancelled: false };
		}

		const result = await runner.emit({
			type: "session_before_switch",
			reason,
			targetSessionFile,
		});
		return { cancelled: result?.cancel === true };
	}

	private async emitBeforeFork(
		entryId: string,
		options: { position: "before" | "at" },
	): Promise<{ cancelled: boolean }> {
		const runner = this.session.extensionRunner;
		if (!runner.hasHandlers("session_before_fork")) {
			return { cancelled: false };
		}

		const result = await runner.emit({
			type: "session_before_fork",
			entryId,
			...options,
		});
		return { cancelled: result?.cancel === true };
	}

	private async teardownCurrent(reason: SessionShutdownEvent["reason"], targetSessionFile?: string): Promise<void> {
		const session = this.session;
		await emitSessionShutdownEvent(session.extensionRunner, {
			type: "session_shutdown",
			reason,
			targetSessionFile,
			...(reason === "quit" ? { closeTranscript: () => session.closeTranscript() } : {}),
		});
		this.beforeSessionInvalidate?.();
		removeAbandonedEmptySession(session.sessionManager, targetSessionFile);
		session.dispose();
		await this.services.authStorage.settled();
	}

	private bindSessionRuntimeActions(): void {
		this.session.setWorkingDirectoryRecoveryHandlers({
			beforeRun: () => this.recoverWorkingDirectoryBeforeRun(),
			afterTurn: () => this.prepareWorkingDirectoryRecovery(),
		});
		setDesktopNotificationSessionProvider(() => this.session);
		this.session.extensionRunner.setRelocateHandler((targetCwd) => this.relocate(targetCwd));
		this.session.extensionRunner.setToolResultRelocationHandlers({
			prepare: (targetCwd) => this.prepareToolResultRelocation(targetCwd),
			activate: () => this.activateToolResultRelocation(),
		});
	}

	private async recoverWorkingDirectoryBeforeRun(): Promise<AgentSession | undefined> {
		const targetCwd = findNearestExistingCwd(this.cwd);
		await this.repairProcessWorkingDirectory(targetCwd);
		if (targetCwd === this.cwd) return undefined;
		await this.relocate(targetCwd);
		return this.session;
	}

	private async prepareWorkingDirectoryRecovery(): Promise<void> {
		const runner = this.session.extensionRunner;
		if (runner.hasPreparedToolResultRelocation()) return;
		const targetCwd = findNearestExistingCwd(this.cwd);
		await this.repairProcessWorkingDirectory(targetCwd);
		if (targetCwd !== this.cwd) await runner.prepareWorkingDirectoryRelocation(targetCwd);
	}

	private async repairProcessWorkingDirectory(targetCwd: string): Promise<void> {
		const notice = repairDeletedProcessCwd(targetCwd);
		if (notice)
			await this.session.sendCustomMessage({
				customType: "process_cwd_recovered",
				content: notice,
				display: true,
			});
	}

	private apply(result: CreateAgentSessionRuntimeResult): void {
		this._session = result.session;
		this._services = result.services;
		this._diagnostics = result.diagnostics;
		this._modelFallbackMessage = result.modelFallbackMessage;
		this.bindSessionRuntimeActions();
	}

	private async finishSessionReplacement(withSession?: (ctx: ReplacedSessionContext) => Promise<void>): Promise<void> {
		if (this.rebindSession) {
			await this.rebindSession(this.session);
		}
		if (withSession) {
			await withSession(this.session.createReplacedSessionContext());
		}
	}

	async switchSession(
		sessionPath: string,
		options?: {
			cwdOverride?: string;
			withSession?: (ctx: ReplacedSessionContext) => Promise<void>;
			projectTrustContextFactory?: (cwd: string) => ProjectTrustContext;
		},
	): Promise<{ cancelled: boolean }> {
		if (this.session.noSupervisor) throw new Error("Session resume is unavailable in standalone worker mode");
		return this.runLifecycleTransition(() => this.switchSessionUnlocked(sessionPath, options));
	}

	private async switchSessionUnlocked(
		sessionPath: string,
		options?: {
			cwdOverride?: string;
			withSession?: (ctx: ReplacedSessionContext) => Promise<void>;
			projectTrustContextFactory?: (cwd: string) => ProjectTrustContext;
		},
	): Promise<{ cancelled: boolean }> {
		const beforeResult = await this.emitBeforeSwitch("resume", sessionPath);
		if (beforeResult.cancelled) return beforeResult;

		const previousSessionFile = this.session.sessionFile;
		const controlDbPath = this.session.sessionManager.getMetadataControlDbPath();
		if (!controlDbPath) throw new Error("Current session has no control database path");
		const restoredSessionPath = restoreArchivedSession(controlDbPath, sessionPath);
		const sessionManager = SessionManager.open(restoredSessionPath, undefined, options?.cwdOverride, controlDbPath);
		sessionManager.setMetadataControlDbPath(controlDbPath, { cwdOverride: options?.cwdOverride });
		assertSessionCwdExists(sessionManager, this.cwd);
		assertMainSessionRuntimeAvailable(controlDbPath, sessionManager.getSessionId());
		await this.teardownCurrent("resume", sessionManager.getSessionFile());
		this.apply(
			await this.createRuntime({
				cwd: sessionManager.getCwd(),
				agentDir: this.services.agentDir,
				sessionManager,
				sessionStartEvent: { type: "session_start", reason: "resume", previousSessionFile },
				projectTrustContext: options?.projectTrustContextFactory?.(sessionManager.getCwd()),
			}),
		);
		await this.finishSessionReplacement(options?.withSession);
		return { cancelled: false };
	}

	private resolveExistingDirectory(inputPath: string): string {
		const resolvedPath = resolvePath(inputPath, this.cwd);
		if (!existsSync(resolvedPath)) {
			throw new Error(`Directory does not exist: ${resolvedPath}`);
		}
		if (!statSync(resolvedPath).isDirectory()) {
			throw new Error(`Not a directory: ${resolvedPath}`);
		}
		return resolvedPath;
	}

	/** Validates the target only; the session moves at activation, after the current tool batch writes its state. */
	private prepareRelocation(targetCwd: string, projectTrustContext?: ProjectTrustContext): PreparedCwdRelocation {
		return { projectTrustContext, targetCwd: this.resolveExistingDirectory(targetCwd) };
	}

	/**
	 * Moves the transcript and control data (including multi-agent rows) to the target cwd, then rebuilds the runtime
	 * there. Same-batch tools such as spawn_agent already committed under the old path, so the move carries them along.
	 */
	private async activateRelocation(prepared: PreparedCwdRelocation): Promise<void> {
		// The relocated turn continues on a new agent, so queued user input must move with it.
		const steering = this.session.agent.clearSteeringQueue();
		const followUps = this.session.agent.clearFollowUpQueue();
		const previousCwd = this.cwd;
		const previousSessionFile = this.session.sessionFile;
		const sessionManager = this.session.sessionManager;
		sessionManager.relocate(prepared.targetCwd, this.services.agentDir);
		sessionManager.appendCustomMessageEntry(
			"cwd_changed",
			`Working directory changed from ${previousCwd} to ${prepared.targetCwd}.`,
			true,
			{ previousCwd, cwd: prepared.targetCwd },
		);
		await this.repairProcessWorkingDirectory(sessionManager.getCwd());
		await this.teardownCurrent("resume", sessionManager.getSessionFile());
		this.apply(
			await this.createRuntime({
				cwd: sessionManager.getCwd(),
				agentDir: this.services.agentDir,
				sessionManager,
				sessionStartEvent: { type: "session_start", reason: "resume", previousSessionFile },
				projectTrustContext: prepared.projectTrustContext,
			}),
		);
		for (const message of steering) this.session.agent.steer(message);
		for (const message of followUps) this.session.agent.followUp(message);
		await this.finishSessionReplacement();
	}

	private async prepareToolResultRelocation(targetCwd: string): Promise<void> {
		if (this.preparedToolResultRelocation) {
			throw new Error("A tool-result working-directory relocation is already prepared");
		}

		const releaseLifecycleTransition = await this.acquireLifecycleTransition();
		try {
			if (this.preparedToolResultRelocation) {
				throw new Error("A tool-result working-directory relocation is already prepared");
			}
			this.preparedToolResultRelocation = {
				relocation: this.prepareRelocation(targetCwd),
				releaseLifecycleTransition,
			};
		} catch (error) {
			releaseLifecycleTransition();
			throw error;
		}
	}

	private async activateToolResultRelocation(): Promise<void> {
		const prepared = this.preparedToolResultRelocation;
		if (!prepared) return;
		this.preparedToolResultRelocation = undefined;
		try {
			await this.activateRelocation(prepared.relocation);
		} finally {
			prepared.releaseLifecycleTransition();
		}
		await this.session.continue();
	}

	async relocate(targetCwd: string, options?: { projectTrustContext?: ProjectTrustContext }): Promise<void> {
		return this.runLifecycleTransition(async () => {
			const prepared = this.prepareRelocation(targetCwd, options?.projectTrustContext);
			await this.activateRelocation(prepared);
		});
	}

	/** Rejects while a response or compaction runs: reload replaces the extension runner a running tool still uses. */
	async reload(options?: { beforeSessionStart?: () => void | Promise<void> }): Promise<void> {
		return this.runLifecycleTransition(() => {
			if (this.session.isStreaming) throw new Error("Wait for the current response to finish before reloading.");
			if (this.session.isCompacting) throw new Error("Wait for compaction to finish before reloading.");
			return this.session.reload(options);
		});
	}

	async restart(options?: { notice?: string; process?: boolean }): Promise<void> {
		return this.runLifecycleTransition(() => this.restartUnlocked(options));
	}

	private persistSessionForProcessRestart(): void {
		const sessionManager = this.session.sessionManager;
		const model = this.session.model;
		if (model) sessionManager.setSessionModel(model.provider, model.id);
		sessionManager.setSessionThinkingLevel(this.session.thinkingLevel);
		sessionManager.persistForRecovery();
	}

	private async restartUnlocked(options?: { notice?: string; process?: boolean }): Promise<void> {
		const previousSessionFile = this.session.sessionFile;
		const currentSessionManager = this.session.sessionManager;
		const currentSessionFile = currentSessionManager.getSessionFile();
		const interruptedRun = this.session.isStreaming;
		// Teardown aborts in-flight tool calls; detached ones keep running and report as background jobs.
		this.session.detachAllRunningTools();

		if (options?.process && currentSessionManager.isPersisted() && currentSessionFile) {
			this.persistSessionForProcessRestart();
			await this.beforeProcessRestart?.();
			await this.teardownCurrent("restart", currentSessionFile);
			await this.processRestarter({ sessionFile: currentSessionFile, prompt: options.notice, interruptedRun });
			return;
		}

		const sessionManager =
			currentSessionManager.isPersisted() && currentSessionFile
				? SessionManager.open(
						currentSessionFile,
						currentSessionManager.getSessionDir(),
						currentSessionManager.getCwd(),
						currentSessionManager.getMetadataControlDbPath(),
					)
				: currentSessionManager;

		resolveRestartInterruptedToolCalls(sessionManager);
		if (options?.notice) appendRestartNotice(sessionManager, options.notice, interruptedRun);

		await this.teardownCurrent("restart", currentSessionFile);
		this.apply(
			await this.createRuntime({
				cwd: sessionManager.getCwd(),
				agentDir: this.services.agentDir,
				sessionManager,
				sessionStartEvent: { type: "session_start", reason: "restart", previousSessionFile },
			}),
		);
		await this.finishSessionReplacement();
	}

	async newSession(options?: {
		parentSession?: string;
		setup?: (sessionManager: SessionManager) => Promise<void>;
		withSession?: (ctx: ReplacedSessionContext) => Promise<void>;
	}): Promise<{ cancelled: boolean }> {
		return this.runLifecycleTransition(() => this.newSessionUnlocked(options));
	}

	private async newSessionUnlocked(options?: {
		parentSession?: string;
		setup?: (sessionManager: SessionManager) => Promise<void>;
		withSession?: (ctx: ReplacedSessionContext) => Promise<void>;
	}): Promise<{ cancelled: boolean }> {
		const beforeResult = await this.emitBeforeSwitch("new");
		if (beforeResult.cancelled) return beforeResult;

		const previousSessionFile = this.session.sessionFile;
		const controlDbPath = this.session.sessionManager.getMetadataControlDbPath();
		const sessionDir = this.session.sessionManager.getSessionDir();
		const sessionManager = this.session.sessionManager.isPersisted()
			? SessionManager.create(this.cwd, sessionDir)
			: SessionManager.inMemory(this.cwd);
		sessionManager.setMetadataControlDbPath(controlDbPath);
		if (options?.parentSession) {
			sessionManager.newSession({ parentSession: options.parentSession });
		}

		await this.teardownCurrent("new", sessionManager.getSessionFile());
		this.apply(
			await this.createRuntime({
				cwd: this.cwd,
				agentDir: this.services.agentDir,
				sessionManager,
				sessionStartEvent: { type: "session_start", reason: "new", previousSessionFile },
			}),
		);
		if (options?.setup) {
			await options.setup(this.session.sessionManager);
			this.session.agent.state.messages = this.session.sessionManager.buildSessionContext().messages;
		}
		await this.finishSessionReplacement(options?.withSession);
		return { cancelled: false };
	}

	async fork(
		entryId: string,
		options?: { position?: "before" | "at"; withSession?: (ctx: ReplacedSessionContext) => Promise<void> },
	): Promise<{ cancelled: boolean; selectedText?: string }> {
		return this.runLifecycleTransition(() => this.forkUnlocked(entryId, options));
	}

	private async forkUnlocked(
		entryId: string,
		options?: { position?: "before" | "at"; withSession?: (ctx: ReplacedSessionContext) => Promise<void> },
	): Promise<{ cancelled: boolean; selectedText?: string }> {
		const position = options?.position ?? "before";
		const beforeResult = await this.emitBeforeFork(entryId, { position });
		if (beforeResult.cancelled) {
			const entry = this.session.sessionManager.getEntry(entryId);
			if (position === "before" && entry?.type === "message" && entry.message.role === "user") {
				return { cancelled: true, selectedText: extractUserMessageText(entry.message.content) };
			}
			return { cancelled: true };
		}
		let targetLeafId: string | null;
		let selectedText: string | undefined;

		const selectedEntry = this.session.sessionManager.getEntry(entryId);
		if (!selectedEntry) {
			throw new Error("Invalid entry ID for forking");
		}

		if (position === "at") {
			targetLeafId = selectedEntry.id;
		} else {
			if (selectedEntry.type !== "message" || selectedEntry.message.role !== "user") {
				throw new Error("Invalid entry ID for forking");
			}
			targetLeafId = selectedEntry.parentId;
			selectedText = extractUserMessageText(selectedEntry.message.content);
		}

		const previousSessionFile = this.session.sessionFile;
		if (this.session.sessionManager.isPersisted()) {
			const currentSessionFile = this.session.sessionFile;
			if (!currentSessionFile) {
				throw new Error("Persisted session is missing a session file");
			}
			const sessionDir = this.session.sessionManager.getSessionDir();
			if (!targetLeafId) {
				const sessionManager = SessionManager.create(this.cwd, sessionDir);
				sessionManager.newSession({ parentSession: currentSessionFile });
				await this.teardownCurrent("fork", sessionManager.getSessionFile());
				this.apply(
					await this.createRuntime({
						cwd: this.cwd,
						agentDir: this.services.agentDir,
						sessionManager,
						sessionStartEvent: { type: "session_start", reason: "fork", previousSessionFile },
					}),
				);
				await this.finishSessionReplacement(options?.withSession);
				return { cancelled: false, selectedText };
			}

			const sessionManager = SessionManager.open(
				currentSessionFile,
				sessionDir,
				this.cwd,
				this.session.sessionManager.getMetadataControlDbPath(),
			);
			const forkedSessionPath = sessionManager.createBranchedSession(targetLeafId);
			if (!forkedSessionPath) {
				throw new Error("Failed to create forked session");
			}
			await this.teardownCurrent("fork", sessionManager.getSessionFile());
			this.apply(
				await this.createRuntime({
					cwd: sessionManager.getCwd(),
					agentDir: this.services.agentDir,
					sessionManager,
					sessionStartEvent: { type: "session_start", reason: "fork", previousSessionFile },
				}),
			);
			await this.finishSessionReplacement(options?.withSession);
			return { cancelled: false, selectedText };
		}

		const sessionManager = this.session.sessionManager;
		await this.teardownCurrent("fork", sessionManager.getSessionFile());
		if (!targetLeafId) {
			sessionManager.newSession({ parentSession: previousSessionFile });
		} else {
			sessionManager.createBranchedSession(targetLeafId);
		}
		this.apply(
			await this.createRuntime({
				cwd: this.cwd,
				agentDir: this.services.agentDir,
				sessionManager,
				sessionStartEvent: { type: "session_start", reason: "fork", previousSessionFile },
			}),
		);
		await this.finishSessionReplacement(options?.withSession);
		return { cancelled: false, selectedText };
	}

	/**
	 * Import a session JSONL file and switch runtime state to the imported session.
	 *
	 * @returns `{ cancelled: true }` when cancelled by `session_before_switch`, otherwise `{ cancelled: false }`.
	 * @throws {SessionImportFileNotFoundError} When the input path does not exist.
	 * @throws {MissingSessionCwdError} When the imported session cwd cannot be resolved and no override is provided.
	 */
	async importFromJsonl(inputPath: string, cwdOverride?: string): Promise<{ cancelled: boolean }> {
		if (this.session.noSupervisor) throw new Error("Session import is unavailable in standalone worker mode");
		return this.runLifecycleTransition(() => this.importFromJsonlUnlocked(inputPath, cwdOverride));
	}

	private async importFromJsonlUnlocked(inputPath: string, cwdOverride?: string): Promise<{ cancelled: boolean }> {
		const resolvedPath = resolvePath(inputPath);
		if (!existsSync(resolvedPath)) {
			throw new SessionImportFileNotFoundError(resolvedPath);
		}

		const sessionDir = this.session.sessionManager.getSessionDir();
		if (!existsSync(sessionDir)) {
			mkdirSync(sessionDir, { recursive: true });
		}

		const destinationPath = importDestinationPath(resolvedPath, sessionDir);
		const beforeResult = await this.emitBeforeSwitch("resume", destinationPath);
		if (beforeResult.cancelled) return beforeResult;

		const previousSessionFile = this.session.sessionFile;
		this.copyImportedSession(resolvedPath, destinationPath);

		const sessionManager = SessionManager.open(
			destinationPath,
			sessionDir,
			cwdOverride,
			this.session.sessionManager.getMetadataControlDbPath(),
		);
		try {
			assertSessionCwdExists(sessionManager, this.cwd);
		} catch (error) {
			// The import did not happen; drop the copy so a retry with a cwd override leaves no stray file.
			if (resolve(destinationPath) !== resolvedPath) rmSync(destinationPath, { force: true });
			throw error;
		}
		await this.teardownCurrent("resume", sessionManager.getSessionFile());
		this.apply(
			await this.createRuntime({
				cwd: sessionManager.getCwd(),
				agentDir: this.services.agentDir,
				sessionManager,
				sessionStartEvent: { type: "session_start", reason: "resume", previousSessionFile },
			}),
		);
		await this.finishSessionReplacement();
		return { cancelled: false };
	}

	private copyImportedSession(sourcePath: string, destinationPath: string): void {
		if (resolve(destinationPath) === sourcePath) return;
		copyFileSync(sourcePath, destinationPath, constants.COPYFILE_EXCL);
		const controlDbPath = this.session.sessionManager.getMetadataControlDbPath();
		if (controlDbPath) removeSessionMetadata(controlDbPath, destinationPath);
	}

	async dispose(): Promise<void> {
		try {
			await this.runLifecycleTransition(() => this.teardownCurrent("quit"));
		} finally {
			await this.startupArchivePromise;
		}
	}
}

/**
 * Create the initial runtime from a runtime factory and initial session target.
 *
 * The same factory is stored on the returned AgentSessionRuntime and reused for
 * later /new, /resume, /fork, and import flows.
 */
export async function createAgentSessionRuntime(
	createRuntime: CreateAgentSessionRuntimeFactory,
	options: {
		cwd: string;
		agentDir: string;
		sessionManager: SessionManager;
		sessionStartEvent?: SessionStartEvent;
		noSupervisor?: boolean;
	},
): Promise<AgentSessionRuntime> {
	if (options.noSupervisor && options.sessionManager.isPersisted())
		throw new Error("Standalone worker requires an in-memory session");
	assertSessionCwdExists(options.sessionManager, options.cwd);
	const controlDbPath = options.sessionManager.getMetadataControlDbPath();
	let startupArchivePromise: Promise<void> = Promise.resolve();
	if (controlDbPath && !options.noSupervisor) {
		runDetachedJobArtifactCleanup(controlDbPath, options.agentDir);
		startupArchivePromise = runIdleSessionArchive(
			controlDbPath,
			options.agentDir,
			options.sessionManager.getSessionFile(),
		);
	}
	const result = await createRuntime(options);
	return new AgentSessionRuntime(
		result.session,
		result.services,
		createRuntime,
		result.diagnostics,
		result.modelFallbackMessage,
		startupArchivePromise,
	);
}

export {
	type AgentSessionRuntimeDiagnostic,
	type AgentSessionServices,
	type CreateAgentSessionFromServicesOptions,
	type CreateAgentSessionServicesOptions,
	createAgentSessionFromServices,
	createAgentSessionServices,
} from "./agent-session-services.ts";
export { SessionImportFileNotFoundError } from "./session-errors.ts";

/** Keeps a stored session that has the imported file's name: the import gets the next free numbered name. */
function importDestinationPath(sourcePath: string, sessionDir: string): string {
	const { name, ext } = parse(sourcePath);
	let destinationPath = join(sessionDir, basename(sourcePath));
	for (let suffix = 1; resolve(destinationPath) !== sourcePath && existsSync(destinationPath); suffix++) {
		destinationPath = join(sessionDir, `${name}-${suffix}${ext}`);
	}
	return destinationPath;
}
