/**
 * Model resolution, scoping, and initial selection
 */

import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import { type Api, type KnownProvider, type Model, modelsAreEqual } from "@earendil-works/pi-ai";
import chalk from "chalk";
import { minimatch } from "minimatch";
import { isValidThinkingLevel } from "../cli/args.ts";
import { DEFAULT_THINKING_LEVEL } from "./defaults.ts";
import type { ModelRegistry } from "./model-registry.ts";

/** Default model IDs for each known provider */
export const defaultModelPerProvider: Record<KnownProvider, string> = {
	"amazon-bedrock": "us.anthropic.claude-opus-4-6-v1",
	"ant-ling": "Ring-2.6-1T",
	"openai-codex": "gpt-5.5",
	"openai-codex-gc": "gpt-5.5",
	"openai-codex-team": "gpt-5.5",
	anthropic: "claude-opus-4-8",
	openai: "gpt-5.5",
	nvidia: "nvidia/nemotron-3-super-120b-a12b",
	deepseek: "deepseek-v4-pro",
	google: "gemini-3.1-pro-preview",
	"google-vertex": "gemini-3.1-pro-preview",
	"github-copilot": "gpt-5.4",
	openrouter: "moonshotai/kimi-k2.6",
	"vercel-ai-gateway": "zai/glm-5.1",
	xai: "grok-4.20-0309-reasoning",
	groq: "openai/gpt-oss-120b",
	cerebras: "zai-glm-4.7",
	zai: "glm-5.1",
	"zai-coding-cn": "glm-5.1",
	mistral: "devstral-medium-latest",
	minimax: "MiniMax-M2.7",
	"minimax-cn": "MiniMax-M2.7",
	moonshotai: "kimi-k2.6",
	"moonshotai-cn": "kimi-k2.6",
	huggingface: "moonshotai/Kimi-K2.6",
	fireworks: "accounts/fireworks/models/kimi-k2p6",
	together: "moonshotai/Kimi-K2.6",
	opencode: "kimi-k2.6",
	"opencode-go": "kimi-k2.6",
	"kimi-coding": "kimi-for-coding",
	"cloudflare-workers-ai": "@cf/moonshotai/kimi-k2.6",
	"cloudflare-ai-gateway": "workers-ai/@cf/moonshotai/kimi-k2.6",
	xiaomi: "mimo-v2.5-pro",
	"xiaomi-token-plan-cn": "mimo-v2.5-pro",
	"xiaomi-token-plan-ams": "mimo-v2.5-pro",
	"xiaomi-token-plan-sgp": "mimo-v2.5-pro",
};

export interface ScopedModel {
	model: Model<Api>;
	/** Thinking level if explicitly specified in pattern (e.g., "model:high"), undefined otherwise */
	thinkingLevel?: ThinkingLevel;
}

/**
 * Helper to check if a model ID looks like an alias (no date suffix)
 * Dates are typically in format: -20241022 or -20250929
 */
function isAlias(id: string): boolean {
	// Check if ID ends with -latest
	if (id.endsWith("-latest")) return true;

	// Check if ID ends with a date pattern (-YYYYMMDD)
	const datePattern = /-\d{8}$/;
	return !datePattern.test(id);
}

/**
 * Find an exact model reference match.
 * Supports either a bare model id or a canonical provider/modelId reference.
 * When matching by bare id, ambiguous matches across providers are rejected.
 */
export function findExactModelReferenceMatch(
	modelReference: string,
	availableModels: Model<Api>[],
): Model<Api> | undefined {
	const trimmedReference = modelReference.trim();
	if (!trimmedReference) {
		return undefined;
	}

	const normalizedReference = trimmedReference.toLowerCase();

	const canonicalMatches = availableModels.filter(
		(model) => `${model.provider}/${model.id}`.toLowerCase() === normalizedReference,
	);
	if (canonicalMatches.length === 1) {
		return canonicalMatches[0];
	}
	if (canonicalMatches.length > 1) {
		return undefined;
	}

	const slashIndex = trimmedReference.indexOf("/");
	if (slashIndex !== -1) {
		const provider = trimmedReference.substring(0, slashIndex).trim();
		const modelId = trimmedReference.substring(slashIndex + 1).trim();
		if (provider && modelId) {
			const providerMatches = availableModels.filter(
				(model) =>
					model.provider.toLowerCase() === provider.toLowerCase() &&
					model.id.toLowerCase() === modelId.toLowerCase(),
			);
			if (providerMatches.length === 1) {
				return providerMatches[0];
			}
			if (providerMatches.length > 1) {
				return undefined;
			}
		}
	}

	const idMatches = availableModels.filter((model) => model.id.toLowerCase() === normalizedReference);
	return idMatches.length === 1 ? idMatches[0] : undefined;
}

/**
 * Try to match a pattern to a model from the available models list.
 * Returns the matched model or undefined if no match found.
 */
function tryMatchModel(modelPattern: string, availableModels: Model<Api>[]): Model<Api> | undefined {
	const exactMatch = findExactModelReferenceMatch(modelPattern, availableModels);
	if (exactMatch) {
		return exactMatch;
	}

	// "provider/pattern" matches within that provider first, as --model does.
	const slashIndex = modelPattern.indexOf("/");
	const provider = modelPattern.slice(0, Math.max(slashIndex, 0)).toLowerCase();
	const providerModels = availableModels.filter((m) => m.provider.toLowerCase() === provider);
	const providerMatch = providerModels.length > 0 && tryMatchModel(modelPattern.slice(slashIndex + 1), providerModels);
	if (providerMatch) return providerMatch;

	// An exact id that several providers share still names that model, never a longer id containing it.
	const pattern = modelPattern.toLowerCase();
	const exactIds = availableModels.filter((m) => m.id.toLowerCase() === pattern);
	const matches =
		exactIds.length > 0
			? exactIds
			: availableModels.filter(
					(m) => m.id.toLowerCase().includes(pattern) || m.name?.toLowerCase().includes(pattern),
				);

	// Prefer aliases over dated versions; within the group, pick the id that sorts highest.
	const aliases = matches.filter((m) => isAlias(m.id));
	const candidates = aliases.length > 0 ? aliases : matches;
	candidates.sort((a, b) => b.id.localeCompare(a.id));
	return candidates[0];
}

export interface ParsedModelResult {
	model: Model<Api> | undefined;
	/** Thinking level if explicitly specified in pattern, undefined otherwise */
	thinkingLevel?: ThinkingLevel;
	warning: string | undefined;
}

function buildFallbackModel(provider: string, modelId: string, availableModels: Model<Api>[]): Model<Api> | undefined {
	const providerModels = availableModels.filter((m) => m.provider === provider);
	if (providerModels.length === 0) return undefined;

	const defaultId = defaultModelPerProvider[provider as KnownProvider];
	const baseModel = defaultId
		? (providerModels.find((m) => m.id === defaultId) ?? providerModels[0])
		: providerModels[0];

	if (baseModel === undefined) throw new Error(`default model not found for provider ${provider}`);
	return {
		...baseModel,
		id: modelId,
		name: modelId,
	};
}

/**
 * Parse a pattern to extract model and thinking level.
 * Handles models with colons in their IDs (e.g., OpenRouter's :exacto suffix).
 *
 * Algorithm:
 * 1. Try to match full pattern as a model
 * 2. If found, return it with "off" thinking level
 * 3. If not found and has colons, split on last colon:
 *    - If suffix is valid thinking level, use it and recurse on prefix
 *    - If suffix is invalid, warn and recurse on prefix with "off"
 *
 * @internal Exported for testing
 */
export function parseModelPattern(
	pattern: string,
	availableModels: Model<Api>[],
	options?: { allowInvalidThinkingLevelFallback?: boolean },
): ParsedModelResult {
	// Try exact match first
	const exactMatch = tryMatchModel(pattern, availableModels);
	if (exactMatch) {
		return { model: exactMatch, thinkingLevel: undefined, warning: undefined };
	}

	// No match - try splitting on last colon if present
	const lastColonIndex = pattern.lastIndexOf(":");
	if (lastColonIndex === -1) {
		// No colons, pattern simply doesn't match any model
		return { model: undefined, thinkingLevel: undefined, warning: undefined };
	}

	const prefix = pattern.substring(0, lastColonIndex);
	const suffix = pattern.substring(lastColonIndex + 1);

	if (isValidThinkingLevel(suffix)) {
		// Valid thinking level - recurse on prefix and use this level
		const result = parseModelPattern(prefix, availableModels, options);
		if (result.model) {
			// Only use this thinking level if no warning from inner recursion
			return {
				model: result.model,
				thinkingLevel: result.warning ? undefined : suffix,
				warning: result.warning,
			};
		}
		return result;
	} else {
		// Invalid suffix
		const allowFallback = options?.allowInvalidThinkingLevelFallback ?? true;
		if (!allowFallback) {
			// In strict mode (CLI --model parsing), treat it as part of the model id and fail.
			// This avoids accidentally resolving to a different model.
			return { model: undefined, thinkingLevel: undefined, warning: undefined };
		}

		// Scope mode: recurse on prefix and warn
		const result = parseModelPattern(prefix, availableModels, options);
		if (result.model) {
			return {
				model: result.model,
				thinkingLevel: undefined,
				warning: `Invalid thinking level "${suffix}" in pattern "${pattern}". Using default instead.`,
			};
		}
		return result;
	}
}

/**
 * Resolve model patterns to actual Model objects with optional thinking levels
 * Format: "pattern:level" where :level is optional
 * For each pattern, finds all matching models and picks the best version:
 * 1. Prefer alias (e.g., claude-sonnet-4-5) over dated versions (claude-sonnet-4-5-20250929)
 * 2. If no alias, pick the latest dated version
 *
 * Supports models with colons in their IDs (e.g., OpenRouter's model:exacto).
 * The algorithm tries to match the full pattern first, then progressively
 * strips colon-suffixes to find a match.
 */
export interface ModelScopeDiagnostic {
	type: "warning";
	message: string;
	pattern: string;
}

export interface ResolveModelScopeResult {
	scopedModels: ScopedModel[];
	diagnostics: ModelScopeDiagnostic[];
}

function matchesModelGlob(reference: string, pattern: string): boolean {
	// Model references are not paths: keep slashes literal without giving them segment boundaries.
	return minimatch(reference.replaceAll("/", "\0"), pattern.replaceAll("/", "\0"), { nocase: true });
}

export async function resolveModelScopeWithDiagnostics(
	patterns: string[],
	modelRegistry: ModelRegistry,
	options?: { includeUnauthenticated?: boolean },
): Promise<ResolveModelScopeResult> {
	if (patterns.length === 0) return { scopedModels: [], diagnostics: [] };
	const availableModels = options?.includeUnauthenticated
		? modelRegistry.getAll()
		: await modelRegistry.getAvailable();
	const scopedModels: ScopedModel[] = [];
	const diagnostics: ModelScopeDiagnostic[] = [];

	for (const pattern of patterns) {
		// Check if pattern contains glob characters
		if (pattern.includes("*") || pattern.includes("?") || pattern.includes("[")) {
			// Extract optional thinking level suffix (e.g., "provider/*:high")
			const colonIdx = pattern.lastIndexOf(":");
			const suffix = colonIdx === -1 ? undefined : pattern.substring(colonIdx + 1);
			const levelSuffix = suffix !== undefined && isValidThinkingLevel(suffix) ? suffix : undefined;
			let thinkingLevel: typeof levelSuffix;
			// Match against "provider/modelId" or just the model ID, so "*sonnet*" needs no provider.
			const matchGlob = (glob: string) =>
				availableModels.filter(
					(m) => matchesModelGlob(`${m.provider}/${m.id}`, glob) || matchesModelGlob(m.id, glob),
				);
			// A literal ID with glob characters (e.g. "vendor/sonnet[fast]") selects that model, not a glob expansion.
			const exactModel = findExactModelReferenceMatch(pattern, availableModels);
			const exactBase =
				exactModel || !levelSuffix
					? undefined
					: findExactModelReferenceMatch(pattern.slice(0, colonIdx), availableModels);
			if (exactBase) thinkingLevel = levelSuffix;
			// The full pattern comes first, so a literal ":high" tag in a model ID is not a thinking level.
			let matchingModels = exactModel ? [exactModel] : exactBase ? [exactBase] : matchGlob(pattern);
			if (matchingModels.length === 0 && suffix !== undefined) {
				matchingModels = matchGlob(pattern.substring(0, colonIdx));
				thinkingLevel = levelSuffix;
				// An invalid level suffix falls back to the default level with a warning, as for plain patterns.
				if (matchingModels.length > 0 && !levelSuffix) {
					const message = `Invalid thinking level "${suffix}" in pattern "${pattern}". Using default instead.`;
					diagnostics.push({ type: "warning", message, pattern });
				}
			}

			if (matchingModels.length === 0) {
				diagnostics.push({ type: "warning", message: `No models match pattern "${pattern}"`, pattern });
				continue;
			}

			for (const model of matchingModels) {
				if (!scopedModels.find((sm) => modelsAreEqual(sm.model, model))) {
					scopedModels.push({ model, thinkingLevel });
				}
			}
			continue;
		}

		const { model, thinkingLevel, warning } = parseModelPattern(pattern, availableModels);

		if (warning) {
			diagnostics.push({ type: "warning", message: warning, pattern });
		}

		if (!model) {
			diagnostics.push({ type: "warning", message: `No models match pattern "${pattern}"`, pattern });
			continue;
		}

		// Avoid duplicates
		if (!scopedModels.find((sm) => modelsAreEqual(sm.model, model))) {
			scopedModels.push({ model, thinkingLevel });
		}
	}

	return { scopedModels, diagnostics };
}

/** Startup reports the diagnostics; later callers run under the TUI, where printing would draw over it. */
export async function resolveModelScope(
	patterns: string[],
	modelRegistry: ModelRegistry,
	options?: { includeUnauthenticated?: boolean },
): Promise<ScopedModel[]> {
	return (await resolveModelScopeWithDiagnostics(patterns, modelRegistry, options)).scopedModels;
}

export interface ResolveCliModelResult {
	model: Model<Api> | undefined;
	thinkingLevel?: ThinkingLevel;
	warning: string | undefined;
	/**
	 * Error message suitable for CLI display.
	 * When set, model will be undefined.
	 */
	error: string | undefined;
}

/**
 * Choose among models whose ID matches the input exactly: the only one, else the only authenticated one.
 * Several matches without one authenticated provider are ambiguous and need an explicit provider.
 */
function chooseExactModel(
	cliModel: string,
	exactMatches: Model<Api>[],
	hasAuth: (model: Model<Api>) => boolean,
	inlineApiKey: boolean,
): { model?: Model<Api>; error?: string } {
	if (exactMatches.length <= 1) return { model: exactMatches[0] };
	const authenticated = exactMatches.filter(hasAuth);
	if (authenticated.length === 1) return { model: authenticated[0] };
	const matches = exactMatches
		.map((m) => `${m.provider}/${m.id}`)
		.sort((a, b) => a.localeCompare(b))
		.join(", ");
	const authHint = inlineApiKey
		? "--api-key does not choose a provider."
		: authenticated.length === 0
			? "No matching provider is authenticated."
			: "More than one matching provider is authenticated.";
	return {
		error: `Model "${cliModel}" is ambiguous across providers: ${matches}. ${authHint} Use --provider or provider/model.`,
	};
}

function notFoundCliModel(display: string, warning?: string): ResolveCliModelResult {
	return {
		model: undefined,
		thinkingLevel: undefined,
		warning,
		error: `Model "${display}" not found. Use --list-models to see available models.`,
	};
}

function disabledModelIds(modelId: string): string[] {
	const colon = modelId.lastIndexOf(":");
	if (colon === -1 || !isValidThinkingLevel(modelId.slice(colon + 1))) return [modelId];
	return [modelId, modelId.slice(0, colon)];
}

function isDisabledThinkingBaseId(provider: string, modelId: string, modelRegistry: ModelRegistry): boolean {
	const colon = modelId.lastIndexOf(":");
	if (colon === -1 || !isValidThinkingLevel(modelId.slice(colon + 1))) return false;

	const baseId = modelId.slice(0, colon);
	if (!modelRegistry.isModelDisabled(provider, baseId)) return false;

	const providerId = provider.toLowerCase();
	const literalId = modelId.toLowerCase();
	return !modelRegistry
		.getAll()
		.some((model) => model.provider.toLowerCase() === providerId && model.id.toLowerCase() === literalId);
}

function findDisabledExplicitCliModel(
	cliProvider: string | undefined,
	cliModel: string,
	modelRegistry: ModelRegistry,
): string | undefined {
	let provider = cliProvider;
	let modelId = cliModel;
	if (cliProvider) {
		const prefix = `${cliProvider}/`;
		if (cliModel.toLowerCase().startsWith(prefix.toLowerCase())) modelId = cliModel.slice(prefix.length);
	} else {
		const slashIndex = cliModel.indexOf("/");
		if (slashIndex === -1) return undefined;
		provider = cliModel.slice(0, slashIndex);
		modelId = cliModel.slice(slashIndex + 1);
	}

	if (!provider) return undefined;
	const isDisabled =
		modelRegistry.isModelDisabled(provider, modelId) || isDisabledThinkingBaseId(provider, modelId, modelRegistry);
	if (!isDisabled) return undefined;
	return `${provider.toLowerCase()}/${modelId}`;
}

/**
 * Resolve a single model from CLI flags.
 *
 * Supports:
 * - --provider <provider> --model <pattern>
 * - --model <provider>/<pattern>
 * - Fuzzy matching (same rules as model scoping: exact id, then partial id/name)
 *
 * Note: This does not apply the thinking level by itself, but it may *parse* and
 * return a thinking level from "<pattern>:<thinking>" so the caller can apply it.
 */
export function resolveCliModel(options: {
	cliProvider?: string;
	cliModel?: string;
	cliThinking?: ThinkingLevel;
	/** `--api-key` was supplied for the selected provider. */
	inlineApiKey?: boolean;
	modelRegistry: ModelRegistry;
}): ResolveCliModelResult {
	const { cliProvider, cliModel, cliThinking, inlineApiKey = false, modelRegistry } = options;

	if (!cliModel) {
		return { model: undefined, warning: undefined, error: undefined };
	}

	// An inline key goes to whichever provider is selected, so stored credentials must not choose it.
	const hasAuth = (model: Model<Api>) => !inlineApiKey && modelRegistry.hasConfiguredAuth(model);

	const disabledDisplay = findDisabledExplicitCliModel(cliProvider, cliModel, modelRegistry);
	if (disabledDisplay) return notFoundCliModel(disabledDisplay);

	// Important: use *all* models here, not just models with pre-configured auth.
	// This allows "--api-key" to be used for first-time setup.
	const availableModels = modelRegistry.getAll();
	if (availableModels.length === 0) {
		return {
			model: undefined,
			warning: undefined,
			error: "No models available. Check your installation or add models to models.json.",
		};
	}

	// Build canonical provider lookup (case-insensitive)
	const providerMap = new Map<string, string>();
	for (const m of availableModels) {
		providerMap.set(m.provider.toLowerCase(), m.provider);
	}

	let provider = cliProvider ? providerMap.get(cliProvider.toLowerCase()) : undefined;
	if (cliProvider && !provider) {
		return {
			model: undefined,
			warning: undefined,
			error: `Unknown provider "${cliProvider}". Use --list-models to see available providers/models.`,
		};
	}

	// If no explicit --provider, try to interpret "provider/model" format first.
	// When the prefix before the first slash matches a known provider, prefer that
	// interpretation over matching models whose IDs literally contain slashes
	// (e.g. "zai/glm-5" should resolve to provider=zai, model=glm-5, not to a
	// vercel-ai-gateway model with id "zai/glm-5").
	let pattern = cliModel;
	let inferredProvider = false;

	if (!provider) {
		const slashIndex = cliModel.indexOf("/");
		if (slashIndex !== -1) {
			const maybeProvider = cliModel.substring(0, slashIndex);
			const canonical = providerMap.get(maybeProvider.toLowerCase());
			if (canonical) {
				provider = canonical;
				pattern = cliModel.substring(slashIndex + 1);
				inferredProvider = true;
			}
		}
	}

	// If no provider was inferred from the slash, try exact matches without provider inference.
	// This handles models whose IDs naturally contain slashes (e.g. OpenRouter-style IDs).
	// Bare exact IDs can exist in multiple providers, so do not choose by catalog order.
	// Prefer the sole authenticated provider when there is one; otherwise require an
	// explicit provider to avoid silently selecting an unusable provider.
	if (!provider) {
		const lower = cliModel.toLowerCase();
		const findExact = (id: string) =>
			availableModels.filter((m) => m.id.toLowerCase() === id || `${m.provider}/${m.id}`.toLowerCase() === id);
		// "<id>:<thinking>" names the same models as "<id>", so it gets the same ambiguity check. When one model
		// is chosen, its provider is fixed and the pattern parsing below applies the thinking level.
		const colon = lower.lastIndexOf(":");
		let exactMatches = findExact(lower);
		const byBaseId = exactMatches.length === 0 && colon !== -1 && isValidThinkingLevel(lower.slice(colon + 1));
		if (byBaseId) exactMatches = findExact(lower.slice(0, colon));
		const choice = chooseExactModel(cliModel, exactMatches, hasAuth, inlineApiKey);
		if (choice.model && !byBaseId) {
			return { model: choice.model, warning: undefined, thinkingLevel: undefined, error: undefined };
		}
		if (choice.model) {
			provider = choice.model.provider;
		} else if (choice.error) {
			return { model: undefined, warning: undefined, thinkingLevel: undefined, error: choice.error };
		} else if (disabledModelIds(cliModel).some((id) => modelRegistry.hasDisabledModelId(id))) {
			return notFoundCliModel(cliModel);
		}
	}

	if (cliProvider && provider) {
		// If both were provided, tolerate --model <provider>/<pattern> by stripping the provider prefix
		const prefix = `${provider}/`;
		if (cliModel.toLowerCase().startsWith(prefix.toLowerCase())) {
			pattern = cliModel.substring(prefix.length);
		}
	}

	const candidates = provider ? availableModels.filter((m) => m.provider === provider) : availableModels;
	const parse = (models: Model<Api>[]) =>
		parseModelPattern(pattern, models, { allowInvalidThinkingLevelFallback: false });
	// Without a provider, prefer a match among models with credentials over one on an unusable provider.
	const usable = provider ? undefined : parse(candidates.filter(hasAuth));
	const { model, thinkingLevel, warning } = usable?.model ? usable : parse(candidates);

	if (model) {
		// If provider inference matched an unauthenticated provider/model pair, prefer
		// one exact raw model-id match that is authenticated. This keeps
		// "provider/model" syntax preferred when usable, but handles models whose
		// literal id starts with a known provider name (for example
		// commandcode model id "xiaomi/mimo-v2.5-pro").
		if (inferredProvider) {
			const rawId = (thinkingLevel ? cliModel.slice(0, cliModel.lastIndexOf(":")) : cliModel).toLowerCase();
			const rawExactMatches = availableModels.filter(
				(m) => m.id.toLowerCase() === rawId && !modelsAreEqual(m, model),
			);
			if (rawExactMatches.length > 0 && !hasAuth(model)) {
				const authenticatedRawMatches = rawExactMatches.filter(hasAuth);
				if (authenticatedRawMatches.length === 1) {
					return { model: authenticatedRawMatches[0], thinkingLevel, warning: undefined, error: undefined };
				}
			}
		}
		return { model, thinkingLevel, warning, error: undefined };
	}

	// If we inferred a provider from the slash but found no match within that provider,
	// fall back to matching the full input as a raw model id across all models.
	// This handles OpenRouter-style IDs like "openai/gpt-4o:extended" where "openai"
	// looks like a provider but the full string is actually a model id on openrouter.
	if (inferredProvider) {
		const lower = cliModel.toLowerCase();
		const exactMatches = availableModels.filter(
			(m) => m.id.toLowerCase() === lower || `${m.provider}/${m.id}`.toLowerCase() === lower,
		);
		const choice = chooseExactModel(cliModel, exactMatches, hasAuth, inlineApiKey);
		if (choice.model || choice.error) {
			return { model: choice.model, warning: undefined, thinkingLevel: undefined, error: choice.error };
		}
		// Also try parseModelPattern on the full input against all models
		const fallback = parseModelPattern(cliModel, availableModels, {
			allowInvalidThinkingLevelFallback: false,
		});
		if (fallback.model) {
			return {
				model: fallback.model,
				thinkingLevel: fallback.thinkingLevel,
				warning: fallback.warning,
				error: undefined,
			};
		}
	}

	if (provider) {
		// Parse thinking level suffix from the pattern before building the fallback model,
		// but only when --thinking is not explicitly provided.
		// e.g. "zai-org/GLM-5.1-FP8:high" → modelId="zai-org/GLM-5.1-FP8", fallbackThinking="high"
		let fallbackPattern = pattern;
		let fallbackThinking: ThinkingLevel | undefined;
		if (!cliThinking) {
			const lastColon = pattern.lastIndexOf(":");
			if (lastColon !== -1) {
				const suffix = pattern.substring(lastColon + 1);
				if (isValidThinkingLevel(suffix)) {
					fallbackPattern = pattern.substring(0, lastColon);
					fallbackThinking = suffix;
				}
			}
		}

		const fallbackModel = buildFallbackModel(provider, fallbackPattern, availableModels);
		if (fallbackModel) {
			const requestedThinking = cliThinking ?? fallbackThinking;
			const model =
				requestedThinking && requestedThinking !== "off" ? { ...fallbackModel, reasoning: true } : fallbackModel;
			const fallbackWarning = warning
				? `${warning} Model "${fallbackPattern}" not found for provider "${provider}". Using custom model id.`
				: `Model "${fallbackPattern}" not found for provider "${provider}". Using custom model id.`;
			return { model, thinkingLevel: fallbackThinking, warning: fallbackWarning, error: undefined };
		}
	}

	const display = provider ? `${provider}/${pattern}` : cliModel;
	return notFoundCliModel(display, warning);
}

export interface InitialModelResult {
	model: Model<Api> | undefined;
	thinkingLevel: ThinkingLevel;
	fallbackMessage: string | undefined;
}

/**
 * Find the initial model to use based on priority:
 * 1. CLI args (provider + model)
 * 2. First model from scoped models (if not continuing/resuming)
 * 3. Saved default from settings
 * 4. First available model with valid API key (new sessions only: a resumed session gets no model and a
 *    `fallbackMessage` instead of an arbitrary one)
 */
export async function findInitialModel(options: {
	cliProvider?: string;
	cliModel?: string;
	scopedModels: ScopedModel[];
	isContinuing: boolean;
	defaultProvider?: string;
	defaultModelId?: string;
	defaultThinkingLevel?: ThinkingLevel;
	modelRegistry: ModelRegistry;
}): Promise<InitialModelResult> {
	const {
		cliProvider,
		cliModel,
		scopedModels,
		isContinuing,
		defaultProvider,
		defaultModelId,
		defaultThinkingLevel,
		modelRegistry,
	} = options;

	// 1. CLI args take priority
	if (cliProvider && cliModel) {
		const resolved = resolveCliModel({ cliProvider, cliModel, modelRegistry });
		if (resolved.error) {
			console.error(chalk.red(resolved.error));
			process.exit(1);
		}
		if (resolved.model) {
			return { model: resolved.model, thinkingLevel: DEFAULT_THINKING_LEVEL, fallbackMessage: undefined };
		}
	}

	// 2. Use first model from scoped models (skip if continuing/resuming)
	if (scopedModels.length > 0 && !isContinuing) {
		const firstScopedModel = scopedModels[0];
		if (firstScopedModel === undefined) throw new Error("scoped model missing");
		return {
			model: firstScopedModel.model,
			thinkingLevel: firstScopedModel.thinkingLevel ?? defaultThinkingLevel ?? DEFAULT_THINKING_LEVEL,
			fallbackMessage: undefined,
		};
	}

	// 3. Try saved default from settings if auth is configured.
	if (defaultProvider && defaultModelId) {
		const found = modelRegistry.find(defaultProvider, defaultModelId);
		if (found && modelRegistry.hasConfiguredAuth(found)) {
			return {
				model: found,
				thinkingLevel: defaultThinkingLevel ?? DEFAULT_THINKING_LEVEL,
				fallbackMessage: undefined,
			};
		}
	}

	if (isContinuing) {
		const reason =
			defaultProvider && defaultModelId
				? `the default model ${defaultProvider}/${defaultModelId} is not available`
				: "no default model is set";
		return {
			model: undefined,
			thinkingLevel: DEFAULT_THINKING_LEVEL,
			fallbackMessage: `Could not restore a model: the session records none and ${reason}. Select a model.`,
		};
	}

	// 4. A known provider's default model with valid API key, else the first available model, else none
	const availableModels = await modelRegistry.getAvailable();
	for (const provider of Object.keys(defaultModelPerProvider) as KnownProvider[]) {
		const match = availableModels.find((m) => m.provider === provider && m.id === defaultModelPerProvider[provider]);
		if (match) return { model: match, thinkingLevel: DEFAULT_THINKING_LEVEL, fallbackMessage: undefined };
	}
	return { model: availableModels[0], thinkingLevel: DEFAULT_THINKING_LEVEL, fallbackMessage: undefined };
}
