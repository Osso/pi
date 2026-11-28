/**
 * CLI argument parsing and help display
 */

import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import chalk from "chalk";
import { APP_NAME, CONFIG_DIR_NAME, ENV_AGENT_DIR, ENV_SESSION_DIR } from "../config.ts";
import type { ExtensionFlag } from "../core/extensions/types.ts";
import { isApprovalPolicy } from "../core/permissions/policy.ts";
import { type ApprovalPresetName, approvalPresetForPolicy, isApprovalPresetName } from "../core/permissions/presets.ts";

export type Mode = "text" | "json" | "rpc";

export interface Args {
	provider?: string;
	model?: string;
	apiKey?: string;
	systemPrompt?: string;
	appendSystemPrompt?: string[];
	thinking?: ThinkingLevel;
	continue?: boolean;
	resume?: boolean;
	help?: boolean;
	version?: boolean;
	mode?: Mode;
	name?: string;
	/** Parent reference of a new sub-agent session (its header `parentSession`), set by `pi server` for remote children. */
	subagentOf?: string;
	noSession?: boolean;
	noSupervisor?: boolean;
	session?: string;
	sessionId?: string;
	fork?: string;
	sessionDir?: string;
	worktree?: string;
	models?: string[];
	tools?: string[];
	excludeTools?: string[];
	permissionPromptTool?: string;
	approvalPreset?: ApprovalPresetName;
	noTools?: boolean;
	noBuiltinTools?: boolean;
	extensions?: string[];
	noExtensions?: boolean;
	print?: boolean;
	export?: string;
	/** Set when --export-terminal or --export-columns is parsed as an option, not consumed as another option's value. */
	terminalExport?: true;
	exportTerminal?: string;
	exportColumns?: number;
	noSkills?: boolean;
	skills?: string[];
	promptTemplates?: string[];
	noPromptTemplates?: boolean;
	themes?: string[];
	noThemes?: boolean;
	noContextFiles?: boolean;
	listModels?: string | true;
	refreshModels?: boolean;
	listTools?: boolean;
	listExtensions?: boolean;
	loginProvider?: string;
	offline?: boolean;
	verbose?: boolean;
	projectTrustOverride?: boolean;
	messages: string[];
	fileArgs: string[];
	/** Unknown flags (potentially extension flags) - map of flag name to value */
	unknownFlags: Map<string, boolean | string>;
	diagnostics: Array<{ type: "warning" | "error"; message: string }>;
}

const VALID_THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"] as const;

export function isValidThinkingLevel(level: string): level is ThinkingLevel {
	return VALID_THINKING_LEVELS.includes(level as ThinkingLevel);
}

const EPHEMERAL_SESSION_FLAGS = new Map<string, "noSession" | "noSupervisor">([
	["--no-session", "noSession"],
	["--no-supervisor", "noSupervisor"],
]);

export function parseArgs(args: string[]): Args {
	const result: Args = {
		messages: [],
		fileArgs: [],
		unknownFlags: new Map(),
		diagnostics: [],
	};
	for (let i = 0; i < args.length; i++) {
		const arg = args[i];
		if (arg === undefined) throw new Error("Argument missing while parsing CLI arguments");
		const consumeNext = (): string => {
			const value = args[++i];
			if (value === undefined) throw new Error("Argument missing after validated option");
			return value;
		};
		const ephemeralSessionFlag = EPHEMERAL_SESSION_FLAGS.get(arg);
		const isCommandPosition = result.print !== true && result.messages.length === 0 && result.fileArgs.length === 0;

		if (arg === "--") {
			// End of options: everything after is a message or @file argument, even when it starts with "-".
			for (const positional of args.slice(i + 1)) {
				if (positional.startsWith("@")) result.fileArgs.push(positional);
				else result.messages.push(positional);
			}
			break;
		} else if (arg === "--help" || arg === "-h") {
			result.help = true;
		} else if (arg === "--version" || arg === "-v") {
			result.version = true;
		} else if (arg === "--mode") {
			const mode = args[i + 1];
			if (mode === undefined || mode.startsWith("-")) {
				result.diagnostics.push({ type: "error", message: "--mode requires text, json, or rpc" });
				continue;
			}
			i++;
			if (mode === "text" || mode === "json" || mode === "rpc") {
				result.mode = mode;
			} else {
				result.diagnostics.push({
					type: "error",
					message: `Invalid --mode value: ${mode}. Valid values: text, json, rpc`,
				});
			}
		} else if (arg === "--continue" || arg === "-c") {
			result.continue = true;
		} else if (arg === "--resume" || arg === "-r") {
			result.resume = true;
		} else if (arg === "--provider" && i + 1 < args.length) {
			result.provider = consumeNext();
		} else if (arg === "--model" && i + 1 < args.length) {
			result.model = consumeNext();
		} else if (arg === "--api-key" && i + 1 < args.length) {
			result.apiKey = consumeNext();
		} else if (arg === "--system-prompt" && i + 1 < args.length) {
			result.systemPrompt = consumeNext();
		} else if (arg === "--append-system-prompt" && i + 1 < args.length) {
			result.appendSystemPrompt = result.appendSystemPrompt ?? [];
			result.appendSystemPrompt.push(consumeNext());
		} else if (arg === "--name" || arg === "-n") {
			if (i + 1 < args.length) {
				result.name = consumeNext();
			} else {
				result.diagnostics.push({ type: "error", message: "--name requires a value" });
			}
		} else if (arg === "--subagent-of" && i + 1 < args.length) {
			result.subagentOf = consumeNext();
		} else if (ephemeralSessionFlag !== undefined) {
			result[ephemeralSessionFlag] = true;
		} else if (arg === "--session" && i + 1 < args.length) {
			result.session = consumeNext();
		} else if (arg === "--session-id" && i + 1 < args.length) {
			result.sessionId = consumeNext();
		} else if (arg === "--fork" && i + 1 < args.length) {
			result.fork = consumeNext();
		} else if (arg === "--session-dir" && i + 1 < args.length) {
			result.sessionDir = consumeNext();
		} else if (arg === "--worktree" || arg === "-w") {
			if (i + 1 < args.length) {
				result.worktree = consumeNext();
			} else {
				result.diagnostics.push({ type: "error", message: "--worktree requires a value" });
			}
		} else if (arg === "--models" && i + 1 < args.length) {
			result.models = consumeNext()
				.split(",")
				.map((s) => s.trim())
				.filter((pattern) => pattern.length > 0);
		} else if (arg === "--no-tools" || arg === "-nt") {
			result.noTools = true;
		} else if (arg === "--no-builtin-tools" || arg === "-nbt") {
			result.noBuiltinTools = true;
		} else if ((arg === "--tools" || arg === "-t") && i + 1 < args.length) {
			result.tools = consumeNext()
				.split(",")
				.map((s) => s.trim())
				.filter((name) => name.length > 0);
		} else if ((arg === "--exclude-tools" || arg === "-xt") && i + 1 < args.length) {
			result.excludeTools = consumeNext()
				.split(",")
				.map((s) => s.trim())
				.filter((name) => name.length > 0);
		} else if (arg === "--permission-prompt-tool") {
			if (i + 1 < args.length) {
				result.permissionPromptTool = consumeNext();
			} else {
				result.diagnostics.push({ type: "error", message: "--permission-prompt-tool requires a value" });
			}
		} else if (arg === "--approval-preset") {
			if (i + 1 < args.length && !args[i + 1]?.startsWith("-")) {
				const preset = consumeNext();
				if (isApprovalPresetName(preset)) {
					result.approvalPreset = preset;
				} else {
					result.diagnostics.push({ type: "error", message: `Invalid --approval-preset value: ${preset}` });
				}
			} else {
				result.diagnostics.push({ type: "error", message: "--approval-preset requires a value" });
			}
		} else if (arg === "--approval-policy") {
			if (i + 1 < args.length && !args[i + 1]?.startsWith("-")) {
				const policy = consumeNext();
				if (isApprovalPolicy(policy)) {
					result.approvalPreset = approvalPresetForPolicy(policy);
				} else {
					result.diagnostics.push({ type: "error", message: `Invalid --approval-policy value: ${policy}` });
				}
			} else {
				result.diagnostics.push({ type: "error", message: "--approval-policy requires a value" });
			}
		} else if (arg === "--dangerously-bypass-approvals") {
			result.approvalPreset = "auto-approve";
		} else if (arg === "--thinking" && i + 1 < args.length) {
			const level = consumeNext();
			if (isValidThinkingLevel(level)) {
				result.thinking = level;
			} else {
				result.diagnostics.push({
					type: "warning",
					message: `Invalid thinking level "${level}". Valid values: ${VALID_THINKING_LEVELS.join(", ")}`,
				});
			}
		} else if (arg === "--print" || arg === "-p") {
			result.print = true;
			const next = args[i + 1];
			if (next !== undefined && !next.startsWith("@") && (!next.startsWith("-") || next.startsWith("---"))) {
				result.messages.push(next);
				i++;
			}
		} else if (arg === "--export-terminal") {
			result.terminalExport = true;
			const value = args[i + 1];
			if (value && !value.startsWith("-")) {
				result.exportTerminal = value;
				i++;
			} else {
				result.diagnostics.push({ type: "error", message: "--export-terminal requires a session file or ID" });
			}
		} else if (arg === "--export-columns") {
			result.terminalExport = true;
			const value = args[i + 1];
			if (value !== undefined && !value.startsWith("--")) i++;
			const columns = Number(value);
			if (value !== undefined && /^\d+$/.test(value) && Number.isSafeInteger(columns) && columns > 0) {
				result.exportColumns = columns;
			} else {
				result.diagnostics.push({ type: "error", message: "--export-columns requires a positive integer" });
			}
		} else if (arg === "--export" && i + 1 < args.length) {
			result.export = consumeNext();
		} else if ((arg === "--extension" || arg === "-e") && i + 1 < args.length) {
			result.extensions = result.extensions ?? [];
			result.extensions.push(consumeNext());
		} else if (arg === "--no-extensions" || arg === "-ne") {
			result.noExtensions = true;
		} else if (arg === "--skill" && i + 1 < args.length) {
			result.skills = result.skills ?? [];
			result.skills.push(consumeNext());
		} else if (arg === "--prompt-template" && i + 1 < args.length) {
			result.promptTemplates = result.promptTemplates ?? [];
			result.promptTemplates.push(consumeNext());
		} else if (arg === "--theme" && i + 1 < args.length) {
			result.themes = result.themes ?? [];
			result.themes.push(consumeNext());
		} else if (arg === "--no-skills" || arg === "-ns") {
			result.noSkills = true;
		} else if (arg === "--no-prompt-templates" || arg === "-np") {
			result.noPromptTemplates = true;
		} else if (arg === "--no-themes") {
			result.noThemes = true;
		} else if (arg === "--no-context-files" || arg === "-nc") {
			result.noContextFiles = true;
		} else if (arg === "--list-models") {
			// Check if next arg is a search pattern (not a flag or file arg)
			if (i + 1 < args.length && !args[i + 1]?.startsWith("-") && !args[i + 1]?.startsWith("@")) {
				result.listModels = consumeNext();
			} else {
				result.listModels = true;
			}
		} else if (arg === "--refresh-models") {
			result.refreshModels = true;
		} else if (arg === "tools" && isCommandPosition) {
			result.listTools = true;
		} else if (arg === "extensions" && isCommandPosition) {
			result.listExtensions = true;
		} else if (arg === "login" && isCommandPosition) {
			const provider = args[i + 1];
			if (provider !== undefined && !provider.startsWith("-") && !provider.startsWith("@")) {
				result.loginProvider = provider;
				i++;
			} else {
				result.diagnostics.push({ type: "error", message: "login requires a provider" });
			}
		} else if (arg === "--verbose") {
			result.verbose = true;
		} else if (arg === "--approve" || arg === "-a") {
			result.projectTrustOverride = true;
		} else if (arg === "--no-approve" || arg === "-na") {
			result.projectTrustOverride = false;
		} else if (arg === "--offline") {
			result.offline = true;
		} else if (arg.startsWith("@")) {
			result.fileArgs.push(arg); // processFileArguments strips the @ prefix once
		} else if (arg.startsWith("--")) {
			const eqIndex = arg.indexOf("=");
			if (eqIndex !== -1) {
				result.unknownFlags.set(arg.slice(2, eqIndex), arg.slice(eqIndex + 1));
			} else {
				const flagName = arg.slice(2);
				const next = args[i + 1];
				if (next !== undefined && !next.startsWith("-") && !next.startsWith("@")) {
					result.unknownFlags.set(flagName, next);
					i++;
				} else {
					result.unknownFlags.set(flagName, true);
				}
			}
		} else if (arg.startsWith("-") && !arg.startsWith("--")) {
			result.diagnostics.push({ type: "error", message: `Unknown option: ${arg}` });
		} else if (!arg.startsWith("-")) {
			result.messages.push(arg);
		}
	}

	result.diagnostics.push(...collectStandaloneWorkerDiagnostics(result));
	if (result.terminalExport) {
		result.diagnostics.push(...collectTerminalExportDiagnostics(result));
	}
	return result;
}

/** Arguments before `--`; everything after it is message text, even when it looks like an option. */
export function optionArgs(args: string[]): string[] {
	const end = args.indexOf("--");
	return end === -1 ? args : args.slice(0, end);
}

function collectTerminalExportDiagnostics(parsed: Args): Args["diagnostics"] {
	const diagnostics: Args["diagnostics"] = [];
	if (parsed.exportTerminal === undefined) {
		diagnostics.push({ type: "error", message: "--export-columns requires --export-terminal <session-file-or-id>" });
	}
	if (parsed.exportColumns === undefined) {
		diagnostics.push({ type: "error", message: "--export-terminal requires --export-columns <positive integer>" });
	}
	const allowed = new Set([
		"terminalExport",
		"exportTerminal",
		"exportColumns",
		"sessionDir",
		"offline",
		"messages",
		"fileArgs",
		"unknownFlags",
		"diagnostics",
	]);
	const incompatible = Object.keys(parsed).filter((key) => !allowed.has(key));
	if (
		incompatible.length > 0 ||
		parsed.unknownFlags.size > 0 ||
		parsed.messages.length > 0 ||
		parsed.fileArgs.length > 0
	) {
		diagnostics.push({
			type: "error",
			message: "--export-terminal accepts only --export-columns, --session-dir, and --offline",
		});
	}
	return diagnostics;
}

function collectStandaloneWorkerDiagnostics(parsed: Args): Args["diagnostics"] {
	if (!parsed.noSupervisor) return [];
	const diagnostics: Args["diagnostics"] = [];
	if (!parsed.noSession) {
		diagnostics.push({ type: "error", message: "--no-supervisor requires --no-session" });
	}
	const incompatible = [
		parsed.session !== undefined ? "--session" : undefined,
		parsed.sessionId !== undefined ? "--session-id" : undefined,
		parsed.sessionDir !== undefined ? "--session-dir" : undefined,
		parsed.fork !== undefined ? "--fork" : undefined,
		parsed.resume ? "--resume" : undefined,
		parsed.continue ? "--continue" : undefined,
		parsed.name !== undefined ? "--name" : undefined,
		parsed.export !== undefined ? "--export" : undefined,
	].filter((flag) => flag !== undefined);
	if (incompatible.length > 0) {
		diagnostics.push({
			type: "error",
			message: `--no-supervisor cannot be combined with ${incompatible.join(", ")}`,
		});
	}
	return diagnostics;
}

export function printHelp(extensionFlags?: ExtensionFlag[]): void {
	const extensionFlagsText =
		extensionFlags && extensionFlags.length > 0
			? `\n${chalk.bold("Extension CLI Flags:")}\n${extensionFlags
					.map((flag) => {
						const value = flag.type === "string" ? " <value>" : "";
						const description = flag.description ?? `Registered by ${flag.extensionPath}`;
						return `  --${flag.name}${value}`.padEnd(30) + description;
					})
					.join("\n")}\n`
			: "";
	console.log(`${chalk.bold(APP_NAME)} - AI coding assistant with file, command, and structural code tools

${chalk.bold("Usage:")}
  ${APP_NAME} [options] [@files...] [messages...]

${chalk.bold("Commands:")}
  ${APP_NAME} install <source> [-l]     Install extension source and add to settings
  ${APP_NAME} remove <source> [-l]      Remove extension source from settings
  ${APP_NAME} uninstall <source> [-l]   Alias for remove
  ${APP_NAME} update [source|self|pi]   Update pi (use --all for pi and extensions)
  ${APP_NAME} list                      List installed extensions from settings
  ${APP_NAME} login <provider>          Log in to an OAuth provider (use --browser-cli to open auth URLs)
  ${APP_NAME} debug attach <session-id> Attach to an enabled live-process debug REPL
  ${APP_NAME} sessions archive           Archive sessions older than five days
  ${APP_NAME} sessions truncate-tool-output  Truncate oversized persisted tool results
  ${APP_NAME} questions                 Answer, revise, and ask stored questions (Supervisor host)
  ${APP_NAME} control questions ...     Same operations without a terminal UI
  ${APP_NAME} tools                     List tools available to the current session
  ${APP_NAME} extensions                List extensions loaded for the current session
  ${APP_NAME} config                    Open TUI to enable/disable package resources
  ${APP_NAME} <command> --help          Show help for install/remove/uninstall/update/list

${chalk.bold("Options:")}
  --provider <name>              Provider to search for --model (requires --model)
  --model <pattern>              Model pattern or ID (supports "provider/id" and optional ":<thinking>")
  --api-key <key>                API key (defaults to env vars)
  --system-prompt <text>         System prompt (default: coding assistant prompt)
  --append-system-prompt <text>  Append text or file contents to the system prompt (can be used multiple times)
  --mode <mode>                  Output mode: text (default), json, or rpc
  --print, -p                    Non-interactive mode: process prompt and exit
  --continue, -c                 Continue previous session
  --resume, -r                   Select a session to resume
  --session <path|id>            Use specific session file or partial UUID
  --session-id <id>              Use exact project session ID, creating it if missing
  --fork <path|id>               Fork specific session file or partial UUID into a new session
  --session-dir <dir>            Directory for session storage and lookup
  --worktree, -w <name>          Create or reuse a sibling git worktree before startup
  --no-session                   Don't save session (ephemeral)
  --no-supervisor                Standalone worker; requires --no-session; no orchestration or Supervisor
  --name, -n <name>              Set session display name
  --subagent-of <ref>            Start the new session as a sub-agent of <ref>, hidden from -r (used by pi server)
  --models <patterns>            Comma-separated model patterns for Ctrl+P cycling
                                 Supports globs (anthropic/*, *sonnet*) and fuzzy matching
  --no-tools, -nt                Disable all tools by default (built-in and extension)
  --no-builtin-tools, -nbt       Disable built-in tools by default but keep extension/custom tools enabled
  --tools, -t <tools>            Comma-separated allowlist of tool names to enable
                                 Applies to built-in, extension, and custom tools
  --exclude-tools, -xt <tools>   Comma-separated denylist of tool names to disable
                                 Applies to built-in, extension, and custom tools
  --permission-prompt-tool <mcp__server__tool>
                                 Delegate tool approval decisions to an MCP tool
  --thinking <level>             Set thinking level: off, minimal, low, medium, high, xhigh, max, ultra
  --extension, -e <path>         Load an extension file (can be used multiple times)
  --no-extensions, -ne           Disable extension discovery (explicit -e paths still work)
  --skill <path>                 Load a skill file or directory (can be used multiple times)
  --no-skills, -ns               Disable skills discovery and loading
  --prompt-template <path>       Load a prompt template file or directory (can be used multiple times)
  --no-prompt-templates, -np     Disable prompt template discovery and loading
  --theme <path>                 Load a theme file or directory (can be used multiple times)
  --no-themes                    Disable theme discovery and loading
  --no-context-files, -nc        Disable AGENTS.md, AGENTS.local.md, CLAUDE.md, and CLAUDE.local.md discovery/loading
  --export <file>                Export session file to HTML and exit
  --export-terminal <file|id>    Read-only ANSI history to stdout (exit 4: session ID not found)
  --export-columns <columns>     Positive integer width, required with --export-terminal
  --list-models [search]         List available models (with optional fuzzy search)
  --refresh-models               Refresh the cached OpenRouter model catalog and exit
  --verbose                      Force verbose startup (overrides quietStartup setting)
  --approve, -a                  Trust project-local files for this run
  --no-approve, -na              Ignore project-local files for this run
  --offline                      Disable startup network operations (same as PI_OFFLINE=1)
  --help, -h                     Show this help
  --version, -v                  Show version number

Extensions can register additional flags (e.g., --plan from plan-mode extension).${extensionFlagsText}

${chalk.bold("Examples:")}
  # Interactive mode
  ${APP_NAME}

  # Interactive mode with initial prompt
  ${APP_NAME} "List all .ts files in src/"

  # Include files in initial message
  ${APP_NAME} @prompt.md @image.png "What color is the sky?"

  # Non-interactive mode (process and exit)
  ${APP_NAME} -p "List all .ts files in src/"

  # Multiple messages (interactive)
  ${APP_NAME} "Read package.json" "What dependencies do we have?"

  # Continue previous session
  ${APP_NAME} --continue "What did we discuss?"

  # Start a named session
  ${APP_NAME} --name "Refactor auth module"

  # Use different model
  ${APP_NAME} --provider openai --model gpt-4o-mini "Help me refactor this code"

  # Use model with provider prefix (no --provider needed)
  ${APP_NAME} --model openai/gpt-4o "Help me refactor this code"

  # Use model with thinking level shorthand
  ${APP_NAME} --model sonnet:high "Solve this complex problem"

  # Limit model cycling to specific models
  ${APP_NAME} --models claude-sonnet,claude-haiku,gpt-4o

  # Limit to a specific provider with glob pattern
  ${APP_NAME} --models "github-copilot/*"

  # Cycle models with fixed thinking levels
  ${APP_NAME} --models sonnet:high,haiku:low

  # Start with a specific thinking level
  ${APP_NAME} --thinking high "Solve this complex problem"

  # Read-only mode (no file modifications possible)
  ${APP_NAME} --tools read,grep,find,ls -p "Review the code in src/"

  # Disable one tool while keeping the rest available
  ${APP_NAME} --exclude-tools ask_question

  # Export a session file to HTML
  ${APP_NAME} --export ~/${CONFIG_DIR_NAME}/agent/sessions/--path--/session.jsonl
  ${APP_NAME} --export session.jsonl output.html

${chalk.bold("Environment Variables:")}
  ANTHROPIC_API_KEY                - Anthropic Claude API key
  ANTHROPIC_OAUTH_TOKEN            - Anthropic OAuth token (alternative to API key)
  ANT_LING_API_KEY                 - Ant Ling API key
  OPENAI_API_KEY                   - OpenAI GPT API key
  AZURE_OPENAI_API_KEY             - Azure OpenAI API key
  AZURE_OPENAI_BASE_URL            - Azure OpenAI/Cognitive Services base URL (e.g. https://{resource}.openai.azure.com)
  AZURE_OPENAI_RESOURCE_NAME       - Azure OpenAI resource name (alternative to base URL)
  AZURE_OPENAI_API_VERSION         - Azure OpenAI API version (default: v1)
  AZURE_OPENAI_DEPLOYMENT_NAME_MAP - Azure OpenAI model=deployment map (comma-separated)
  DEEPSEEK_API_KEY                 - DeepSeek API key
  NVIDIA_API_KEY                   - NVIDIA NIM API key
  GEMINI_API_KEY                   - Google Gemini API key
  GROQ_API_KEY                     - Groq API key
  CEREBRAS_API_KEY                 - Cerebras API key
  XAI_API_KEY                      - xAI Grok API key
  FIREWORKS_API_KEY                - Fireworks API key
  TOGETHER_API_KEY                 - Together AI API key
  OPENROUTER_API_KEY               - OpenRouter API key
  AI_GATEWAY_API_KEY               - Vercel AI Gateway API key
  ZAI_API_KEY                      - ZAI Coding Plan API key (Global)
  ZAI_CODING_CN_API_KEY            - ZAI Coding Plan API key (China)
  MISTRAL_API_KEY                  - Mistral API key
  MINIMAX_API_KEY                  - MiniMax API key
  MOONSHOT_API_KEY                 - Moonshot AI API key
  OPENCODE_API_KEY                 - OpenCode Zen/OpenCode Go API key
  KIMI_API_KEY                     - Kimi For Coding API key
  CLOUDFLARE_API_KEY               - Cloudflare API token (Workers AI and AI Gateway)
  CLOUDFLARE_ACCOUNT_ID            - Cloudflare account id (required for both)
  CLOUDFLARE_GATEWAY_ID            - Cloudflare AI Gateway slug (required for AI Gateway)
  XIAOMI_API_KEY                   - Xiaomi MiMo API key (api.xiaomimimo.com billing)
  XIAOMI_TOKEN_PLAN_CN_API_KEY     - Xiaomi MiMo Token Plan API key (China region)
  XIAOMI_TOKEN_PLAN_AMS_API_KEY    - Xiaomi MiMo Token Plan API key (Amsterdam region)
  XIAOMI_TOKEN_PLAN_SGP_API_KEY    - Xiaomi MiMo Token Plan API key (Singapore region)
  AWS_PROFILE                      - AWS profile for Amazon Bedrock
  AWS_ACCESS_KEY_ID                - AWS access key for Amazon Bedrock
  AWS_SECRET_ACCESS_KEY            - AWS secret key for Amazon Bedrock
  AWS_BEARER_TOKEN_BEDROCK         - Bedrock API key (bearer token)
  AWS_REGION                       - AWS region for Amazon Bedrock (e.g., us-east-1)
  ${ENV_AGENT_DIR.padEnd(32)} - Config directory (default: ~/${CONFIG_DIR_NAME}/agent)
  ${ENV_SESSION_DIR.padEnd(32)} - Session storage directory (overridden by --session-dir)
  PI_PACKAGE_DIR                   - Override package directory (for Nix/Guix store paths)
  PI_OFFLINE                       - Disable startup network operations when set to 1/true/yes
  PI_TELEMETRY                     - Override install telemetry when set to 1/true/yes or 0/false/no
  PI_SHARE_VIEWER_URL              - Base URL for /share command (default: https://pi.dev/session/)

${chalk.bold("Built-in Tool Names:")}
  read   - Read file contents
  bash   - Execute bash commands
  edit   - Edit files with find/replace
  write  - Write files (creates/overwrites)
  grep   - Search file contents (read-only, off by default)
  find   - Find files by glob pattern (read-only, off by default)
  ls     - List directory contents (read-only, off by default)
`);
}
