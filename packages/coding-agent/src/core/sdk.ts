import { join } from "node:path";
import { Agent, type AgentMessage, type ThinkingLevel } from "@earendil-works/pi-agent-core";
import {
	type Api,
	type Context,
	clampThinkingLevel,
	type Message,
	type Model,
	type SimpleStreamOptions,
	streamSimple,
} from "@earendil-works/pi-ai/compat";
import { getAgentDir } from "../config.ts";
import { resolvePath } from "../utils/paths.ts";
import {
	AgentSession,
	type AgentSessionConfig,
	assertStandaloneWorkerOptions,
	type MultiAgentExecutionCapability,
	type MultiAgentRuntimeRole,
} from "./agent-session.ts";
import { formatNoModelsAvailableMessage } from "./auth-guidance.ts";
import { AuthStorage } from "./auth-storage.ts";
import { DEFAULT_THINKING_LEVEL } from "./defaults.ts";
import type {
	ExtensionFactory,
	ExtensionRunner,
	LoadExtensionsResult,
	SessionStartEvent,
	ToolDefinition,
} from "./extensions/index.ts";
import { convertToLlm } from "./messages.ts";
import type { MemberAuth } from "./model-pool.ts";
import { ModelRegistry } from "./model-registry.ts";
import { findInitialModel } from "./model-resolver.ts";
import type { MultiAgentStore } from "./multi-agent-store.ts";
import { mergeProviderAttributionHeaders } from "./provider-attribution.ts";
import {
	createProviderDiagnosticsLogger,
	type ProviderDiagnosticContext,
	type ProviderDiagnosticModel,
} from "./provider-diagnostics.ts";
import type { ResourceLoader } from "./resource-loader.ts";
import { DefaultResourceLoader } from "./resource-loader.ts";
import { mainSessionRulesScope, type RulesScope } from "./rules-scope.ts";
import { getDefaultSessionDir, SessionManager } from "./session-manager.ts";
import { SettingsManager } from "./settings-manager.ts";
import { time } from "./timings.ts";
import {
	createBashTool,
	createCodingTools,
	createEditTool,
	createFindTool,
	createGrepTool,
	createLsTool,
	createOutlineTool,
	createReadOnlyTools,
	createReadTool,
	createReferencesTool,
	createSymbolTool,
	createWriteTool,
	DEFAULT_ACTIVE_TOOL_NAMES,
	withFileMutationQueue,
} from "./tools/index.ts";

export interface CreateAgentSessionOptions {
	/** Standalone ephemeral worker: no Supervisor, coordination, or durable tool orchestration. */
	noSupervisor?: boolean;
	/** Working directory for project-local discovery. Default: process.cwd() */
	cwd?: string;
	/** Global config directory. Default: ~/.config/pi/agent */
	agentDir?: string;

	/** Auth storage for credentials. Default: AuthStorage.create(agentDir/auth.json) */
	authStorage?: AuthStorage;
	/** Model registry. Default: ModelRegistry.create(authStorage, agentDir/models.json) */
	modelRegistry?: ModelRegistry;

	/** Model to use. Default: from settings, else first available */
	model?: Model<Api>;
	/** Thinking level. Default: from settings, else 'medium' (clamped to model capabilities) */
	thinkingLevel?: ThinkingLevel;
	/** Models available for cycling (Ctrl+P in interactive mode) */
	scopedModels?: Array<{ model: Model<Api>; thinkingLevel?: ThinkingLevel }>;

	/**
	 * Optional default tool suppression mode when no explicit allowlist is provided.
	 *
	 * - "all": start with no tools enabled
	 * - "builtin": disable the default built-in tools (read, bash, edit, write)
	 *   but keep extension/custom tools enabled
	 */
	noTools?: "all" | "builtin";
	/**
	 * Optional allowlist of tool names.
	 *
	 * When omitted, pi enables the default built-in tools (read, bash, edit, write)
	 * and leaves extension/custom tools enabled unless `noTools` changes that default.
	 * When provided, only the listed tool names are enabled.
	 */
	tools?: string[];
	/** Optional denylist of tool names to disable. Applies after `tools` when both are provided. */
	excludeTools?: string[];
	/** Optional MCP tool name used to approve or deny tool calls. Defaults to settings. */
	permissionPromptTool?: string;
	/** Shared multi-agent store used for detached tool background jobs. */
	multiAgentStore?: MultiAgentStore;
	multiAgentRuntimeRole?: MultiAgentRuntimeRole;
	multiAgentExecutionCapability?: MultiAgentExecutionCapability;
	/** Current multi-agent runtime agent identity, when resuming or running as a child agent. */
	multiAgentAgentId?: string;
	/** Parent runtime session ID for supervisor-directed messages from attached agents. */
	multiAgentParentSessionId?: string;
	/** Whether this runtime must have an explicit multi-agent identity to send agent messages. */
	multiAgentRequiresAgentId?: boolean;
	/** Disable inbound runtime mailbox and shared-channel delivery for dedicated observer runtimes. */
	disableRuntimeCoordinationInbound?: boolean;
	/** Notify an active wait_agent after signal-driven shared-channel delivery advances its cursor. */
	onSharedChannelMessageDelivered?: (prompt: string) => void;
	/** Custom tools to register (in addition to built-in tools). */
	customTools?: ToolDefinition[];

	/** Resource loader. When omitted, DefaultResourceLoader is used. */
	resourceLoader?: ResourceLoader;
	/** Override runtime-role rule discovery when creating the default resource loader. */
	rulesScope?: RulesScope;
	/** Inline extension factories to load when creating the default resource loader. */
	extensionFactories?: ExtensionFactory[];

	/** Session manager. Default: SessionManager.create(cwd) */
	sessionManager?: SessionManager;

	/** Settings manager. Default: SettingsManager.create(cwd, agentDir) */
	settingsManager?: SettingsManager;
	/** Session start event metadata for extension runtime startup. */
	sessionStartEvent?: SessionStartEvent;
	/** Override resident Supervisor transport for isolated tests. */
	supervisorDecisionRequester?: AgentSessionConfig["supervisorDecisionRequester"];
}

function rulesScopeForRuntime(
	role: MultiAgentRuntimeRole | undefined,
	settingsManager: SettingsManager,
	sessionManager: SessionManager,
): RulesScope {
	if (role === "child") return "sub-agent";
	if (role === "observer") return "shared";
	return mainSessionRulesScope(settingsManager, sessionManager);
}

/** Result from createAgentSession */
export interface CreateAgentSessionResult {
	/** The created session */
	session: AgentSession;
	/** Extensions result (for UI context setup in interactive mode) */
	extensionsResult: LoadExtensionsResult;
	/** Why the session has no model: its model could not be restored, or no model is available */
	modelFallbackMessage?: string;
}

// Re-exports

export * from "./agent-session-runtime.ts";
export type {
	ExtensionAPI,
	ExtensionCommandContext,
	ExtensionContext,
	ExtensionFactory,
	SlashCommandInfo,
	SlashCommandSource,
	ToolDefinition,
} from "./extensions/index.ts";
export type { PromptTemplate } from "./prompt-templates.ts";
export type { Skill } from "./skills.ts";
export type { Tool } from "./tools/index.ts";

export {
	withFileMutationQueue,
	// Tool factories (for custom cwd)
	createCodingTools,
	createReadOnlyTools,
	createReadTool,
	createBashTool,
	createEditTool,
	createWriteTool,
	createGrepTool,
	createFindTool,
	createLsTool,
	createOutlineTool,
	createSymbolTool,
	createReferencesTool,
};

// Helper Functions

function getDefaultAgentDir(): string {
	return getAgentDir();
}

/**
 * Create an AgentSession with the specified options.
 *
 * @example
 * ```typescript
 * // Minimal - uses defaults
 * const { session } = await createAgentSession();
 *
 * // With explicit model
 * import { getModel } from '@earendil-works/pi-ai';
 * const { session } = await createAgentSession({
 *   model: getModel('anthropic', 'claude-opus-4-5'),
 *   thinkingLevel: 'high',
 * });
 *
 * // Continue previous session
 * const { session, modelFallbackMessage } = await createAgentSession({
 *   continueSession: true,
 * });
 *
 * // Full control
 * const loader = new DefaultResourceLoader({
 *   cwd: process.cwd(),
 *   agentDir: getAgentDir(),
 *   settingsManager: SettingsManager.create(),
 * });
 * await loader.reload();
 * const { session } = await createAgentSession({
 *   model: myModel,
 *   tools: ["read", "bash"],
 *   resourceLoader: loader,
 *   sessionManager: SessionManager.inMemory(),
 * });
 * ```
 */
export async function createAgentSession(options: CreateAgentSessionOptions = {}): Promise<CreateAgentSessionResult> {
	return createAgentSessionInternal(options);
}

export async function createAgentSessionWithInternalOptions(
	options: CreateAgentSessionOptions,
): Promise<CreateAgentSessionResult> {
	return createAgentSessionInternal(options);
}

function restorePersistedSessionSettings(sessionManager: SessionManager, settingsManager: SettingsManager) {
	const persistedSettings = sessionManager.readPersistedSessionSettings();
	settingsManager.setSessionSandboxProfile(persistedSettings?.sandboxProfile);
	return persistedSettings;
}

/** A restored session keeps its model or gets none: substituting another model would answer with the wrong one. */
function restoreSessionModel(
	modelRegistry: ModelRegistry,
	ref: { provider: string; modelId: string },
): { model?: Model<Api>; error?: string } {
	const label = `${ref.provider}/${ref.modelId}`;
	const model = modelRegistry.find(ref.provider, ref.modelId);
	if (!model) return { error: `Could not restore model ${label}: it is not in the model registry. Select a model.` };
	if (!modelRegistry.hasConfiguredAuth(model)) {
		return {
			error: `Could not restore model ${label}: its provider has no configured auth or is disabled. Select a model.`,
		};
	}
	return { model };
}

function createDefaultSessionManager(cwd: string, agentDir: string, noSupervisor: boolean | undefined): SessionManager {
	if (noSupervisor) return SessionManager.inMemory(cwd);
	return SessionManager.create(cwd, getDefaultSessionDir(cwd, agentDir));
}

async function createAgentSessionInternal(options: CreateAgentSessionOptions): Promise<CreateAgentSessionResult> {
	assertStandaloneWorkerOptions(options);
	const cwd = resolvePath(options.cwd ?? options.sessionManager?.getCwd() ?? process.cwd());
	const agentDir = options.agentDir ? resolvePath(options.agentDir) : getDefaultAgentDir();
	let resourceLoader = options.resourceLoader;

	// Use provided or create AuthStorage and ModelRegistry
	const authPath = options.agentDir ? join(agentDir, "auth.json") : undefined;
	const modelsPath = options.agentDir ? join(agentDir, "models.json") : undefined;
	const authStorage = options.authStorage ?? AuthStorage.create(authPath);
	const modelRegistry = options.modelRegistry ?? ModelRegistry.create(authStorage, modelsPath);

	const settingsManager = options.settingsManager ?? SettingsManager.create(cwd, agentDir);
	const sessionManager = options.sessionManager ?? createDefaultSessionManager(cwd, agentDir, options.noSupervisor);

	if (!resourceLoader) {
		resourceLoader = new DefaultResourceLoader({
			cwd,
			agentDir,
			settingsManager,
			extensionFactories: options.extensionFactories,
			rulesScope:
				options.rulesScope ?? rulesScopeForRuntime(options.multiAgentRuntimeRole, settingsManager, sessionManager),
		});
		await resourceLoader.reload();
		time("resourceLoader.reload");
	}

	// Check if session has existing data to restore
	const existingSession = sessionManager.buildSessionContext();
	const hasExistingSession = existingSession.messages.length > 0;
	const persistedSettings = restorePersistedSessionSettings(sessionManager, settingsManager);

	let model = options.model;
	let modelFallbackMessage: string | undefined;

	// The selected model (session metadata), else the model of the transcript's last model change or assistant message.
	const sessionModel = persistedSettings?.model ?? existingSession.model;
	if (!model && sessionModel) {
		const restored = restoreSessionModel(modelRegistry, sessionModel);
		model = restored.model;
		modelFallbackMessage = restored.error;
	} else if (!model) {
		const result = await findInitialModel({
			scopedModels: [],
			isContinuing: hasExistingSession,
			defaultProvider: settingsManager.getDefaultProvider(),
			defaultModelId: settingsManager.getDefaultModel(),
			defaultThinkingLevel: settingsManager.getDefaultThinkingLevel(),
			modelRegistry,
		});
		model = result.model;
		if (!model) modelFallbackMessage = result.fallbackMessage ?? formatNoModelsAvailableMessage();
	}

	let thinkingLevel = options.thinkingLevel ?? (persistedSettings?.thinkingLevel as ThinkingLevel | undefined);

	// Fall back to settings default
	if (thinkingLevel === undefined) {
		thinkingLevel = settingsManager.getDefaultThinkingLevel() ?? DEFAULT_THINKING_LEVEL;
	}

	// Clamp to model capabilities
	if (!model) {
		thinkingLevel = "off";
	} else {
		thinkingLevel = clampThinkingLevel(model, thinkingLevel) as ThinkingLevel;
	}

	const allowedToolNames = options.tools ?? (options.noTools === "all" ? [] : undefined);
	const excludedToolNames = options.excludeTools;
	const excludedToolNameSet = excludedToolNames ? new Set(excludedToolNames) : undefined;
	const initialActiveToolNames: string[] = (
		options.tools ? [...options.tools] : options.noTools ? [] : DEFAULT_ACTIVE_TOOL_NAMES
	).filter((name) => !excludedToolNameSet?.has(name));

	let agent: Agent;

	// Create convertToLlm wrapper that filters images if blockImages is enabled (defense-in-depth)
	const convertToLlmWithBlockImages = (messages: AgentMessage[]): Message[] => {
		const converted = convertToLlm(messages);
		// Check setting dynamically so mid-session changes take effect
		if (!settingsManager.getBlockImages()) {
			return converted;
		}
		// Filter out ImageContent from all messages, replacing with text placeholder
		return converted.map((msg) => {
			if (msg.role === "user" || msg.role === "toolResult") {
				const content = msg.content;
				if (Array.isArray(content)) {
					const hasImages = content.some((c) => c.type === "image");
					if (hasImages) {
						const filteredContent = content
							.map((c) =>
								c.type === "image" ? { type: "text" as const, text: "Image reading is disabled." } : c,
							)
							.filter((c, i, arr) => {
								// Dedupe consecutive "Image reading is disabled." texts
								const previous = arr[i - 1];
								return !(
									c.type === "text" &&
									c.text === "Image reading is disabled." &&
									i > 0 &&
									previous?.type === "text" &&
									previous.text === "Image reading is disabled."
								);
							});
						return { ...msg, content: filteredContent };
					}
				}
			}
			return msg;
		});
	};

	const extensionRunnerRef: { current?: ExtensionRunner } = {};
	const sessionRef: { current?: AgentSession } = {};
	const providerDiagnostics = createProviderDiagnosticsLogger({ agentDir, warn: (warning) => console.warn(warning) });
	let logicalRequestNumber = 0;
	let lastDiagnosticRequest: { model: ProviderDiagnosticModel; context: ProviderDiagnosticContext } | undefined;

	// Pool members take this same path with the auth the pool resolved, so each gets its own
	// credentials and provider headers without resolving them twice.
	const streamModel = async (
		model: Model<Api>,
		context: Context,
		options: SimpleStreamOptions | undefined,
		memberAuth?: MemberAuth,
	) => {
		const auth = memberAuth ?? (await modelRegistry.getApiKeyAndHeaders(model));
		if (!auth.ok) {
			throw new Error(auth.error);
		}
		const diagnosticContext = {
			sessionId: sessionManager.getSessionId(),
			logicalRequestNumber: ++logicalRequestNumber,
		};
		lastDiagnosticRequest = { model, context: diagnosticContext };
		const env = auth.env || options?.env ? { ...(auth.env ?? {}), ...(options?.env ?? {}) } : undefined;
		const providerRetrySettings = settingsManager.getProviderRetrySettings();
		const httpIdleTimeoutMs = settingsManager.getHttpIdleTimeoutMs();
		// SDKs treat timeout=0 as 0ms (immediate timeout), not "no timeout".
		// Use max int32 to effectively disable the timeout.
		const effectiveTimeoutMs = httpIdleTimeoutMs === 0 ? 2147483647 : httpIdleTimeoutMs;
		const timeoutMs = options?.timeoutMs ?? providerRetrySettings.timeoutMs ?? effectiveTimeoutMs;
		const websocketConnectTimeoutMs =
			options?.websocketConnectTimeoutMs ?? settingsManager.getWebSocketConnectTimeoutMs();
		return streamSimple(model, context, {
			...options,
			cwd,
			onDiagnostic: (event, callbackModel) => {
				providerDiagnostics.append(event, callbackModel, diagnosticContext);
				return options?.onDiagnostic?.(event, callbackModel);
			},
			onRetry: (event, callbackModel) => {
				providerDiagnostics.append(
					{
						phase: "retry",
						timestamp: Date.now(),
						retryLayer: "provider",
						attempt: event.attempt,
						maxAttempts: event.maxAttempts,
						delayMs: event.delayMs,
						fallbackTransport: event.fallbackTransport,
					},
					callbackModel,
					diagnosticContext,
				);
				return options?.onRetry?.(event, callbackModel);
			},
			apiKey: auth.apiKey,
			env,
			timeoutMs,
			websocketConnectTimeoutMs,
			maxRetries: options?.maxRetries ?? providerRetrySettings.maxRetries,
			maxRetryDelayMs: options?.maxRetryDelayMs ?? providerRetrySettings.maxRetryDelayMs,
			headers: mergeProviderAttributionHeaders(
				model,
				settingsManager,
				options?.sessionId,
				auth.headers,
				options?.headers,
			),
		});
	};

	agent = new Agent({
		initialState: {
			systemPrompt: "",
			model,
			thinkingLevel,
			tools: [],
		},
		convertToLlm: convertToLlmWithBlockImages,
		streamFn: (model, context, options) =>
			model.provider === "pool"
				? modelRegistry.streamPool(
						model,
						context,
						{
							...options,
							maxRetryDelayMs:
								options?.maxRetryDelayMs ?? settingsManager.getProviderRetrySettings().maxRetryDelayMs,
						},
						streamModel,
					)
				: streamModel(model, context, options),
		onPayload: async (payload, model) => {
			const runner = extensionRunnerRef.current;
			if (!runner?.hasHandlers("before_provider_request")) {
				return payload;
			}
			return runner.emitBeforeProviderRequest(payload, model);
		},
		onResponse: async (response, _model) => {
			const runner = extensionRunnerRef.current;
			if (!runner?.hasHandlers("after_provider_response")) {
				return;
			}
			await runner.emit({
				type: "after_provider_response",
				status: response.status,
				headers: response.headers,
			});
		},
		onRetry: (event, _model) => {
			sessionRef.current?.notifyProviderRetry(event);
		},
		sessionId: sessionManager.getSessionId(),
		transformContext: async (messages) => {
			const runner = extensionRunnerRef.current;
			if (!runner) return messages;
			return runner.emitContext(messages);
		},
		steeringMode: settingsManager.getSteeringMode(),
		followUpMode: settingsManager.getFollowUpMode(),
		transport: settingsManager.getTransport(),
		thinkingBudgets: settingsManager.getThinkingBudgets(),
		maxRetryDelayMs: settingsManager.getProviderRetrySettings().maxRetryDelayMs,
	});

	// Restore messages if session has existing data
	if (hasExistingSession) {
		agent.state.messages = existingSession.messages;
	}
	const session = new AgentSession({
		noSupervisor: options.noSupervisor,
		agent,
		sessionManager,
		settingsManager,
		cwd,
		agentDir,
		scopedModels: options.scopedModels,
		resourceLoader,
		customTools: options.customTools,
		modelRegistry,
		initialActiveToolNames,
		allowedToolNames,
		excludedToolNames,
		permissionPromptTool: options.permissionPromptTool,
		multiAgentAgentId: options.multiAgentAgentId,
		multiAgentParentSessionId: options.multiAgentParentSessionId,
		multiAgentRequiresAgentId: options.multiAgentRequiresAgentId,
		disableRuntimeCoordinationInbound: options.disableRuntimeCoordinationInbound,
		onSharedChannelMessageDelivered: options.onSharedChannelMessageDelivered,
		multiAgentStore: options.multiAgentStore,
		multiAgentRuntimeRole: options.multiAgentRuntimeRole,
		multiAgentExecutionCapability: options.multiAgentExecutionCapability,
		extensionRunnerRef,
		sessionStartEvent: options.sessionStartEvent,
		supervisorDecisionRequester: options.supervisorDecisionRequester,
	});
	sessionRef.current = session;
	session.subscribe((event) => {
		if (event.type !== "auto_retry_start" || !lastDiagnosticRequest) return;
		providerDiagnostics.append(
			{
				phase: "retry",
				timestamp: Date.now(),
				retryLayer: "session",
				attempt: event.attempt + 1,
				maxAttempts: event.maxAttempts + 1,
				delayMs: event.delayMs,
			},
			lastDiagnosticRequest.model,
			lastDiagnosticRequest.context,
		);
	});
	const extensionsResult = resourceLoader.getExtensions();

	return {
		session,
		extensionsResult,
		modelFallbackMessage,
	};
}
