/**
 * RPC mode: Headless operation with JSON stdin/stdout protocol.
 *
 * Receives commands as JSON on stdin, outputs events and responses as JSON on stdout.
 *
 * Commands and responses use JSON records with optional correlation IDs.
 * Events and extension UI requests are streamed to stdout.
 */

import * as crypto from "node:crypto";
import { existsSync } from "node:fs";
import { isValidThinkingLevel } from "../../cli/args.ts";
import { continueRestoredSession } from "../../core/agent-session-continuation.ts";
import type { AgentSessionRuntime } from "../../core/agent-session-runtime.ts";
import type {
	ExtensionUIContext,
	ExtensionUIDialogOptions,
	ExtensionWidgetOptions,
	WorkingIndicatorOptions,
} from "../../core/extensions/index.ts";
import type { ExtensionStatus } from "../../core/footer-data-provider.ts";
import {
	flushRawStdout,
	takeOverStdout,
	waitForRawStdoutBackpressure,
	writeRawStdout,
} from "../../core/output-guard.ts";
import { getControlDbPath } from "../../core/session-control-db.ts";
import { readSessionTranscriptPath } from "../../core/session-transcript.ts";
import { killTrackedDetachedChildren, shutdownSignals, signalExitCode } from "../../utils/shell.ts";
import { type Theme, theme } from "../interactive/theme/theme.ts";
import { takeUnreportedDiagnostics, writeDiagnosticsToStderr } from "../runtime-diagnostics.ts";
import { serializeJsonLine } from "./jsonl.ts";
import { forwardAgentUpdates, handleRpcAgentCommand, isRpcAgentCommand, type RpcAgentControls } from "./rpc-agents.ts";
import { runRpcBash } from "./rpc-bash.ts";
import { detachRunningTool } from "./rpc-detach.ts";
import { handleRpcInfoCommand, isRpcInfoCommand } from "./rpc-info.ts";
import { readRpcInputFromStartup } from "./rpc-input.ts";
import { rpcMessages } from "./rpc-messages.ts";
import { selectApprovalPreset, selectSandboxProfile } from "./rpc-selectors.ts";
import { listRpcSessions } from "./rpc-sessions.ts";
import { handleRpcTreeCommand, isRpcTreeCommand } from "./rpc-tree.ts";
import type {
	RpcCommand,
	RpcExtensionUIDismiss,
	RpcExtensionUIRequest,
	RpcExtensionUIResponse,
	RpcExtensionUIUpdate,
	RpcResponse,
	RpcSessionState,
	RpcSlashCommand,
} from "./rpc-types.ts";

export type {
	RpcCommand,
	RpcEvent,
	RpcExtensionUIRequest,
	RpcExtensionUIResponse,
	RpcResponse,
	RpcSessionState,
} from "./rpc-types.ts";

/**
 * Run in RPC mode.
 * Listens for JSON commands on stdin, outputs events and responses on stdout.
 */
export async function runRpcMode(runtimeHost: AgentSessionRuntime, agents?: RpcAgentControls): Promise<never> {
	takeOverStdout();
	let session = runtimeHost.session;
	let unsubscribe: (() => void) | undefined;
	let unsubscribeBackpressure: (() => void) | undefined;

	const output = (obj: RpcResponse | RpcExtensionUIRequest | object) => {
		writeRawStdout(serializeJsonLine(obj));
	};

	const success = <T extends RpcCommand["type"]>(
		id: string | undefined,
		command: T,
		data?: object | null,
	): RpcResponse => {
		if (data === undefined) {
			return { id, type: "response", command, success: true } as RpcResponse;
		}
		return { id, type: "response", command, success: true, data } as RpcResponse;
	};

	const error = (id: string | undefined, command: string, message: string): RpcResponse => {
		return { id, type: "response", command, success: false, error: message };
	};

	// Pending extension UI requests waiting for response
	const pendingExtensionRequests = new Map<
		string,
		{ resolve: (value: RpcExtensionUIResponse) => void; reject: (error: Error) => void }
	>();

	/** Current extension statuses, so a client that connects later gets them from `get_state`. */
	const extensionStatuses = new Map<string, string>();
	let shutdownRequested = false;
	let commandsInFlight = 0;
	let shuttingDown = false;
	let shutdownSignalSeen = false;

	/** Helper for dialog methods with signal/timeout support */
	function createDialogPromise<T>(
		opts: ExtensionUIDialogOptions | undefined,
		defaultValue: T,
		request: Record<string, unknown>,
		parseResponse: (response: RpcExtensionUIResponse) => T,
	): Promise<T> {
		// No reply can arrive after stdin closes.
		if (opts?.signal?.aborted || input.closed()) return Promise.resolve(defaultValue);
		const id = crypto.randomUUID();
		return new Promise((resolve, reject) => {
			let timeoutId: ReturnType<typeof setTimeout> | undefined;

			const cleanup = () => {
				if (timeoutId) clearTimeout(timeoutId);
				opts?.signal?.removeEventListener("abort", dismiss);
				pendingExtensionRequests.delete(id);
			};
			// pi withdrew the dialog: tell the client to close it, then settle with the default.
			const dismiss = () => {
				cleanup();
				output({ type: "extension_ui_dismiss", id } satisfies RpcExtensionUIDismiss);
				resolve(defaultValue);
			};
			opts?.signal?.addEventListener("abort", dismiss, { once: true });
			if (opts?.timeout) timeoutId = setTimeout(dismiss, opts.timeout);
			pendingExtensionRequests.set(id, {
				resolve: (response: RpcExtensionUIResponse) => {
					cleanup();
					resolve(parseResponse(response));
				},
				reject,
			});
			output({ type: "extension_ui_request", id, ...request } as RpcExtensionUIRequest);
			// The Supervisor escalated the open dialog to the user: the same dialog with a new review.
			void opts?.escalated?.then(() => {
				if (pendingExtensionRequests.has(id))
					output({ type: "extension_ui_update", id, review: "escalated" } satisfies RpcExtensionUIUpdate);
			});
		});
	}

	/**
	 * Create an extension UI context that uses the RPC protocol.
	 */
	const createExtensionUIContext = (): ExtensionUIContext => ({
		select: (title, options, opts) =>
			createDialogPromise(opts, undefined, { method: "select", title, options, timeout: opts?.timeout }, (r) =>
				"cancelled" in r && r.cancelled ? undefined : "value" in r ? r.value : undefined,
			),

		confirm: (title, message, opts) =>
			createDialogPromise(opts, false, { method: "confirm", title, message, timeout: opts?.timeout }, (r) =>
				"cancelled" in r && r.cancelled ? false : "confirmed" in r ? r.confirmed : false,
			),

		input: (title, placeholder, opts) =>
			createDialogPromise(
				opts,
				undefined,
				{ method: "input", title, placeholder, timeout: opts?.timeout, secret: opts?.secret || undefined },
				(r) => ("cancelled" in r && r.cancelled ? undefined : "value" in r ? r.value : undefined),
			),

		questions: (questions, o) =>
			createDialogPromise(
				o,
				{ answers: {}, cancelled: true },
				{ method: "questions", questions, blocking: o?.blocking, toolCallId: o?.toolCallId, review: o?.review },
				(r) => ("answers" in r ? { answers: r.answers, cancelled: false } : { answers: {}, cancelled: true }),
			),

		notify(message: string, type?: "info" | "warning" | "error"): void {
			output({
				type: "extension_ui_request",
				id: crypto.randomUUID(),
				method: "notify",
				message,
				notifyType: type,
			} as RpcExtensionUIRequest);
		},

		requestRender(): void {}, // RPC clients do not own a TUI render loop.

		onTerminalInput(): () => void {
			return () => {};
		},

		setStatus(key: string, status: ExtensionStatus | undefined): void {
			const statusText = typeof status === "function" ? status(undefined) : status;
			if (statusText === undefined) extensionStatuses.delete(key);
			else extensionStatuses.set(key, statusText);
			output({
				type: "extension_ui_request",
				id: crypto.randomUUID(),
				method: "setStatus",
				statusKey: key,
				statusText,
			} as RpcExtensionUIRequest);
		},

		setWorkingMessage(message?: string): void {
			output({ type: "working_status", message });
		},

		setWorkingVisible(_visible: boolean): void {}, // Not supported in RPC mode - requires TUI loader access

		setWorkingIndicator(_options?: WorkingIndicatorOptions): void {}, // Not supported - requires TUI loader access

		setHiddenThinkingLabel(_label?: string): void {}, // Not supported - requires TUI message rendering access

		setWidget(key: string, content: unknown, options?: ExtensionWidgetOptions): void {
			// Only support string arrays in RPC mode - factory functions are ignored
			if (content === undefined || Array.isArray(content)) {
				output({
					type: "extension_ui_request",
					id: crypto.randomUUID(),
					method: "setWidget",
					widgetKey: key,
					widgetLines: content as string[] | undefined,
					widgetPlacement: options?.placement,
				} as RpcExtensionUIRequest);
			}
			// Component factories are not supported in RPC mode - would need TUI access
		},

		setFooter(_factory: unknown): void {
			// Custom footer not supported in RPC mode - requires TUI access
		},

		setDefaultFooter(_factory: unknown): void {}, // Not supported in RPC mode - requires TUI access

		setHeader(_factory: unknown): void {
			// Custom header not supported in RPC mode - requires TUI access
		},

		setTitle(title: string): void {
			output({
				type: "extension_ui_request",
				id: crypto.randomUUID(),
				method: "setTitle",
				title,
			} as RpcExtensionUIRequest);
		},

		async custom() {
			return undefined as never;
		},

		pasteToEditor(text: string): void {
			// Paste handling not supported in RPC mode - falls back to setEditorText
			this.setEditorText(text);
		},

		setEditorText(text: string): void {
			output({
				type: "extension_ui_request",
				id: crypto.randomUUID(),
				method: "set_editor_text",
				text,
			} as RpcExtensionUIRequest);
		},

		getEditorText(): string {
			// Synchronous method can't wait for RPC response
			// Host should track editor state locally if needed
			return "";
		},

		async editor(title: string, prefill?: string): Promise<string | undefined> {
			const id = crypto.randomUUID();
			return new Promise((resolve, reject) => {
				pendingExtensionRequests.set(id, {
					resolve: (r: RpcExtensionUIResponse) =>
						resolve("cancelled" in r && r.cancelled ? undefined : "value" in r ? r.value : undefined),
					reject,
				});
				output({ type: "extension_ui_request", id, method: "editor", title, prefill } as RpcExtensionUIRequest);
			});
		},

		addAutocompleteProvider(): void {
			// Autocomplete provider composition is not supported in RPC mode
		},

		setEditorComponent(): void {
			// Custom editor components not supported in RPC mode
		},

		getEditorComponent() {
			// Custom editor components not supported in RPC mode
			return undefined;
		},

		get theme() {
			return theme;
		},

		getAllThemes() {
			return [];
		},

		getTheme(_name: string) {
			return undefined;
		},

		setTheme(_theme: string | Theme) {
			return { success: false, error: "Theme switching not supported in RPC mode" };
		},

		getToolsExpanded() {
			return false;
		},

		setToolsExpanded(_expanded: boolean) {},
	});

	runtimeHost.setRebindSession(() => rebindSession());

	const rebindSession = async (): Promise<void> => {
		session = runtimeHost.session;
		writeDiagnosticsToStderr(takeUnreportedDiagnostics(runtimeHost)); // stderr: stdout carries the RPC protocol
		// Subscribe before binding so events emitted by session_start handlers reach the client.
		unsubscribe?.();
		unsubscribeBackpressure?.();
		unsubscribe = session.subscribe((event) => {
			output(event);
			if (event.type === "agent_settled") void checkShutdownRequested();
			else if (event.type === "steering_message_queued") agents?.wakeWaitAgentsAfterSteering?.();
		});
		unsubscribeBackpressure = session.agent.subscribe(async () => {
			await waitForRawStdoutBackpressure();
		});
		const agentDir = runtimeHost.services?.agentDir;
		await session.bindExtensions({
			uiContext: createExtensionUIContext(),
			mode: "rpc",
			controlDbPath: agentDir ? getControlDbPath() : undefined,
			commandContextActions: {
				showApprovalSelector: () => void selectApprovalPreset(session),
				showSandboxSelector: () => void selectSandboxProfile(session),
				waitForIdle: () => session.waitForIdle(),
				newSession: async (options) => runtimeHost.newSession(options),
				fork: async (entryId, forkOptions) => {
					const result = await runtimeHost.fork(entryId, forkOptions);
					return { cancelled: result.cancelled };
				},
				navigateTree: async (targetId, options) => {
					const result = await session.navigateTree(targetId, {
						summarize: options?.summarize,
						customInstructions: options?.customInstructions,
						replaceInstructions: options?.replaceInstructions,
						label: options?.label,
					});
					return { cancelled: result.cancelled };
				},
				switchSession: async (sessionPath, options) => {
					const result = await runtimeHost.switchSession(sessionPath, options);
					if (!result.cancelled) continueRestoredSession(session);
					return result;
				},
				reload: async () => {
					await runtimeHost.reload();
				},
				restart: (options) => runtimeHost.restart(options),
			},
			shutdownHandler: () => {
				shutdownRequested = true;
				// An idle request (e.g. from a timer) gets no command completion or settle to check it (#11746).
				setImmediate(() => void checkShutdownRequested());
			},
			onError: (err) => {
				output({ type: "extension_error", extensionPath: err.extensionPath, event: err.event, error: err.error });
			},
		});
	};

	const registerSignalHandlers = (): void => {
		for (const signal of shutdownSignals()) {
			// Handlers stay until exit: one signal never interrupts a started shutdown, a repeated one exits at once.
			// Running Bash/Pyrun calls detach and continue as jobs: pi server reopens a signalled worker.
			process.on(signal, () => {
				if (shutdownSignalSeen) process.exit(signalExitCode(signal));
				shutdownSignalSeen = true;
				session.detachAllRunningTools();
				killTrackedDetachedChildren();
				void shutdown(signalExitCode(signal), signal);
			});
		}
	};

	const input = readRpcInputFromStartup(process.stdin, pendingExtensionRequests);
	await rebindSession();
	if (agents) forwardAgentUpdates(agents.store, output);
	registerSignalHandlers();

	const handleCommand = async (command: RpcCommand): Promise<RpcResponse | undefined> => {
		const id = command.id;
		if (command.type === "list_sessions") return listRpcSessions(command, session.sessionManager, runtimeHost);
		if (isRpcInfoCommand(command)) return handleRpcInfoCommand(command, session, runtimeHost);
		if (isRpcTreeCommand(command)) return handleRpcTreeCommand(command, session);
		if (isRpcAgentCommand(command))
			return handleRpcAgentCommand(command, agents, session.sessionManager.getSessionDir());
		switch (command.type) {
			// =================================================================
			// Prompting
			// =================================================================

			case "prompt": {
				if (typeof command.message !== "string") return error(id, "prompt", "message must be a string");
				const behavior = command.streamingBehavior;
				if (behavior !== undefined && behavior !== "steer" && behavior !== "followUp") {
					return error(id, "prompt", `Invalid streamingBehavior: ${behavior}`);
				}
				// Start prompt handling immediately, but emit the authoritative response only after
				// prompt preflight succeeds. Queued and immediately handled prompts also count as success.
				let preflightSucceeded = false;
				commandsInFlight++; // Until the prompt settles, so an idle shutdown check waits for it.
				void session
					.prompt(command.message, {
						images: command.images,
						streamingBehavior: command.streamingBehavior,
						source: "rpc",
						preflightResult: (didSucceed) => {
							if (didSucceed) {
								preflightSucceeded = true;
								output(success(id, "prompt"));
							}
						},
					})
					.finally(() => commandsInFlight--)
					// An extension command can request shutdown without starting a turn (no agent_settled).
					.then(() => checkShutdownRequested())
					.catch((e) => {
						if (!preflightSucceeded) {
							output(error(id, "prompt", e.message));
						}
					});
				return undefined;
			}

			case "steer": {
				if (typeof command.message !== "string") return error(id, "steer", "message must be a string");
				await session.steer(command.message, command.images, { source: "rpc" });
				return success(id, "steer");
			}

			case "follow_up": {
				if (typeof command.message !== "string") return error(id, "follow_up", "message must be a string");
				await session.followUp(command.message, command.images, { source: "rpc" });
				return success(id, "follow_up");
			}

			case "abort": {
				await session.abort();
				return success(id, "abort");
			}

			case "interrupt": {
				void session.interrupt("", "rpc").catch((e) => {
					console.error(`RPC interrupt failed: ${e instanceof Error ? e.message : String(e)}`);
				});
				return success(id, "interrupt");
			}

			case "new_session": {
				const options = command.parentSession ? { parentSession: command.parentSession } : undefined;
				const result = await runtimeHost.newSession(options);
				return success(id, "new_session", result);
			}

			// =================================================================
			// State
			// =================================================================

			case "get_state": {
				const state: RpcSessionState = {
					model: session.model,
					thinkingLevel: session.thinkingLevel,
					isStreaming: session.isStreaming,
					isCompacting: session.isCompacting,
					steeringMode: session.steeringMode,
					followUpMode: session.followUpMode,
					sessionFile: session.sessionFile,
					sessionId: session.sessionId,
					sessionName: session.sessionName,
					autoCompactionEnabled: session.autoCompactionEnabled,
					messageCount: session.messages.length,
					pendingMessageCount: session.pendingMessageCount,
					extensionStatuses: Object.fromEntries(extensionStatuses),
				};
				return success(id, "get_state", state);
			}

			// =================================================================
			// Model
			// =================================================================

			case "set_model": {
				const models = await session.modelRegistry.getAvailable();
				const model = models.find((m) => m.provider === command.provider && m.id === command.modelId);
				if (!model) {
					return error(id, "set_model", `Model not found: ${command.provider}/${command.modelId}`);
				}
				await session.setModel(model);
				return success(id, "set_model", model);
			}

			case "cycle_model": {
				const result = await session.cycleModel();
				if (!result) {
					return success(id, "cycle_model", null);
				}
				return success(id, "cycle_model", result);
			}

			case "get_available_models": {
				const models = await session.modelRegistry.getAvailable();
				return success(id, "get_available_models", { models });
			}

			// =================================================================
			// Thinking
			// =================================================================

			case "set_thinking_level": {
				if (!isValidThinkingLevel(command.level)) {
					return error(id, "set_thinking_level", `Invalid thinking level: ${command.level}`);
				}
				session.setThinkingLevel(command.level);
				return success(id, "set_thinking_level");
			}

			case "cycle_thinking_level": {
				const level = session.cycleThinkingLevel();
				if (!level) {
					return success(id, "cycle_thinking_level", null);
				}
				return success(id, "cycle_thinking_level", { level });
			}

			// =================================================================
			// Queue Modes
			// =================================================================

			case "set_steering_mode": {
				if (command.mode !== "all" && command.mode !== "one-at-a-time") {
					return error(id, "set_steering_mode", `Invalid steering mode: ${command.mode}`);
				}
				session.setSteeringMode(command.mode);
				return success(id, "set_steering_mode");
			}

			case "set_follow_up_mode": {
				if (command.mode !== "all" && command.mode !== "one-at-a-time") {
					return error(id, "set_follow_up_mode", `Invalid follow-up mode: ${command.mode}`);
				}
				session.setFollowUpMode(command.mode);
				return success(id, "set_follow_up_mode");
			}

			// =================================================================
			// Compaction
			// =================================================================

			case "compact": {
				const result = await session.compact(command.customInstructions);
				return success(id, "compact", result);
			}

			case "set_auto_compaction": {
				if (typeof command.enabled !== "boolean")
					return error(id, "set_auto_compaction", "enabled must be a boolean");
				session.setAutoCompactionEnabled(command.enabled);
				return success(id, "set_auto_compaction");
			}

			// =================================================================
			// Retry
			// =================================================================

			case "set_auto_retry": {
				if (typeof command.enabled !== "boolean") return error(id, "set_auto_retry", "enabled must be a boolean");
				session.setAutoRetryEnabled(command.enabled);
				return success(id, "set_auto_retry");
			}

			case "abort_retry": {
				session.abortRetry();
				return success(id, "abort_retry");
			}

			// =================================================================
			// Bash
			// =================================================================

			case "bash": {
				if (typeof command.command !== "string") return error(id, "bash", "command must be a string");
				return success(id, "bash", await runRpcBash(session, command.command, command.excludeFromContext));
			}

			case "abort_bash": {
				session.abortBash();
				return success(id, "abort_bash");
			}

			case "detach_running_tool":
				return success(id, "detach_running_tool", { detached: detachRunningTool(session) });

			// =================================================================
			// Session
			// =================================================================

			case "get_session_stats":
				return success(id, "get_session_stats", session.getSessionStats());

			case "export_html": {
				const path = await session.exportToHtml(command.outputPath);
				return success(id, "export_html", { path });
			}

			case "switch_session": {
				if (typeof command.sessionPath !== "string" || !command.sessionPath) {
					return error(id, "switch_session", "sessionPath must be a non-empty string");
				}
				// Unlike `pi --session <path>`, RPC never creates a session at an unknown path.
				if (!existsSync(readSessionTranscriptPath(command.sessionPath))) {
					return error(id, "switch_session", `Session not found: ${command.sessionPath}`);
				}
				const result = await runtimeHost.switchSession(command.sessionPath);
				if (!result.cancelled) continueRestoredSession(session);
				return success(id, "switch_session", result);
			}

			case "fork": {
				const result = await runtimeHost.fork(command.entryId);
				return success(id, "fork", { text: result.selectedText, cancelled: result.cancelled });
			}

			case "clone": {
				const leafId = session.sessionManager.getLeafId();
				if (!leafId) {
					return error(id, "clone", "Cannot clone session: no current entry selected");
				}
				const result = await runtimeHost.fork(leafId, { position: "at" });
				return success(id, "clone", { cancelled: result.cancelled });
			}

			case "clear_queue":
				return success(id, "clear_queue", session.clearQueue());

			case "get_fork_messages": {
				const messages = session.getUserMessagesForForking();
				return success(id, "get_fork_messages", { messages });
			}

			case "get_last_assistant_text": {
				const text = session.getLastAssistantText();
				return success(id, "get_last_assistant_text", { text });
			}

			case "set_session_name": {
				if (typeof command.name !== "string") return error(id, "set_session_name", "name must be a string");
				const name = command.name.trim();
				if (!name) return error(id, "set_session_name", "Session name cannot be empty");
				session.setSessionName(name);
				return success(id, "set_session_name");
			}

			// =================================================================
			// Messages
			// =================================================================

			case "get_messages": {
				return success(id, "get_messages", rpcMessages(session));
			}

			// =================================================================
			// Commands (available for invocation via prompt)
			// =================================================================

			case "get_commands": {
				const commands: RpcSlashCommand[] = [];

				for (const command of session.extensionRunner.getRegisteredCommands()) {
					commands.push({
						name: command.invocationName,
						description: command.description,
						source: "extension",
						sourceInfo: command.sourceInfo,
					});
				}

				for (const template of session.promptTemplates) {
					commands.push({
						name: template.name,
						description: template.description,
						source: "prompt",
						sourceInfo: template.sourceInfo,
					});
				}

				for (const skill of session.resourceLoader.getSkills().skills) {
					commands.push({
						name: `skill:${skill.name}`,
						description: skill.description,
						source: "skill",
						sourceInfo: skill.sourceInfo,
					});
				}

				return success(id, "get_commands", { commands });
			}

			default: {
				const unknownCommand = command as { type: string };
				return error(id, unknownCommand.type, `Unknown command: ${unknownCommand.type}`);
			}
		}
	};

	let detachInput = () => {};

	/** Runs once; a later stdin EOF, shutdown request, or first signal lets the started shutdown finish. */
	async function shutdown(exitCode = 0, signal?: NodeJS.Signals): Promise<void> {
		if (shuttingDown) return;
		shuttingDown = true;
		unsubscribe?.();
		unsubscribeBackpressure?.();
		await runtimeHost.dispose();
		detachInput();
		process.stdin.pause();
		// After SIGTERM or Ctrl+C the client may have stopped reading; a flush could block exit.
		if (signal !== "SIGTERM" && signal !== "SIGINT") await flushRawStdout();
		process.exit(exitCode);
	}

	async function checkShutdownRequested(): Promise<void> {
		if (!shutdownRequested || commandsInFlight > 0 || session.isStreaming) return; // Never cut off a command or dialog.
		await shutdown();
	}

	const handleInputLine = async (line: string) => {
		let parsed: unknown;
		try {
			parsed = JSON.parse(line);
		} catch (parseError: unknown) {
			output(
				error(
					undefined,
					"parse",
					`Failed to parse command: ${parseError instanceof Error ? parseError.message : String(parseError)}`,
				),
			);
			await waitForRawStdoutBackpressure();
			return;
		}

		if (
			typeof parsed !== "object" ||
			parsed === null ||
			Array.isArray(parsed) ||
			typeof (parsed as { type?: unknown }).type !== "string"
		) {
			output(error(undefined, "parse", "Failed to parse command: expected JSON object with string type"));
			await waitForRawStdoutBackpressure();
			return;
		}
		const message = parsed as { type: string };

		// Handle extension UI responses
		if (message.type === "extension_ui_response") {
			const response = parsed as RpcExtensionUIResponse;
			const pending = pendingExtensionRequests.get(response.id);
			if (pending) {
				pendingExtensionRequests.delete(response.id);
				pending.resolve(response);
			}
			return;
		}

		const command = parsed as RpcCommand;
		try {
			commandsInFlight++;
			const response = await handleCommand(command).finally(() => commandsInFlight--);
			if (response) {
				output(response);
				await waitForRawStdoutBackpressure();
			}
			await checkShutdownRequested();
		} catch (commandError: unknown) {
			output(
				error(
					command.id,
					command.type,
					commandError instanceof Error ? commandError.message : String(commandError),
				),
			);
			await waitForRawStdoutBackpressure();
		}
	};

	detachInput = input.start(
		(line) => void handleInputLine(line),
		() => void shutdown(),
	);

	continueRestoredSession(session);

	return new Promise(() => {});
}
