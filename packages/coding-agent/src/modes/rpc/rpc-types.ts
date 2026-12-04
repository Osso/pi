/**
 * RPC protocol types for headless operation.
 *
 * Commands are sent as JSON lines on stdin.
 * Responses and events are emitted as JSON lines on stdout.
 */

import type { AgentMessage, AgentToolResult, ThinkingLevel } from "@earendil-works/pi-agent-core";
import type { Api, AssistantMessage, ImageContent, Model } from "@earendil-works/pi-ai";
import type { AgentSessionEvent, SessionStats } from "../../core/agent-session.ts";
import type { BashResult } from "../../core/bash-executor.ts";
import type { CompactionResult } from "../../core/compaction/index.ts";
import type { ExtensionUIQuestion } from "../../core/extensions/types.ts";
import type { AgentSnapshot } from "../../core/multi-agent-store.ts";
import type { SessionEntry, SessionTreeNode } from "../../core/session-manager.ts";
import type { SourceInfo } from "../../core/source-info.ts";

// ============================================================================
// RPC Commands (stdin)
// ============================================================================

export type RpcCommand =
	// Prompting
	| { id?: string; type: "prompt"; message: string; images?: ImageContent[]; streamingBehavior?: "steer" | "followUp" }
	| { id?: string; type: "steer"; message: string; images?: ImageContent[] }
	| { id?: string; type: "follow_up"; message: string; images?: ImageContent[] }
	| { id?: string; type: "abort" }
	| { id?: string; type: "interrupt" }
	| { id?: string; type: "new_session"; parentSession?: string }

	// State
	| { id?: string; type: "get_state" }
	| RpcInfoCommand

	// Model
	| { id?: string; type: "set_model"; provider: string; modelId: string }
	| { id?: string; type: "cycle_model" }
	| { id?: string; type: "get_available_models" }

	// Thinking
	| { id?: string; type: "set_thinking_level"; level: ThinkingLevel }
	| { id?: string; type: "cycle_thinking_level" }

	// Queue modes
	| { id?: string; type: "set_steering_mode"; mode: "all" | "one-at-a-time" }
	| { id?: string; type: "set_follow_up_mode"; mode: "all" | "one-at-a-time" }

	// Compaction
	| { id?: string; type: "compact"; customInstructions?: string }
	| { id?: string; type: "set_auto_compaction"; enabled: boolean }

	// Retry
	| { id?: string; type: "set_auto_retry"; enabled: boolean }
	| { id?: string; type: "abort_retry" }

	// Bash
	| { id?: string; type: "bash"; command: string; excludeFromContext?: boolean }
	| { id?: string; type: "abort_bash" }
	| { id?: string; type: "detach_running_tool" }

	// Session
	| { id?: string; type: "get_session_stats" }
	| { id?: string; type: "export_html"; outputPath?: string }
	| { id?: string; type: "switch_session"; sessionPath: string }
	| { id?: string; type: "fork"; entryId: string }
	| { id?: string; type: "clone" }
	| { id?: string; type: "get_fork_messages" }
	| { id?: string; type: "get_last_assistant_text" }
	| { id?: string; type: "set_session_name"; name: string }

	// Messages
	| { id?: string; type: "get_messages"; includeStreaming?: boolean }

	// Commands (available for invocation via prompt)
	| { id?: string; type: "get_commands" }

	// Sessions for a resume picker: this project's (default) or all projects'
	| { id?: string; type: "list_sessions"; scope?: "cwd" | "all" }

	// Remove and return the pending steering and follow-up messages
	| { id?: string; type: "clear_queue" }

	// Agents
	| RpcAgentCommand
	| RpcTreeCommand;

/** RPC commands for TUI information and session controls. */
export type RpcInfoCommand =
	| { id?: string; type: "call_tool"; toolName: string; params: unknown }
	| { id?: string; type: "get_tools" }
	| { id?: string; type: "get_extensions" }
	| { id?: string; type: "get_changelog" }
	| { id?: string; type: "share_session" }
	| { id?: string; type: "get_keybindings" }
	| { id?: string; type: "get_scoped_models" }
	| { id?: string; type: "set_scoped_models"; models: string[] }
	| { id?: string; type: "clear_session_name" }
	| { id?: string; type: "continue" }
	| { id?: string; type: "reload" }
	| { id?: string; type: "import_session"; path: string }
	| { id?: string; type: "set_cwd"; cwd: string }
	| { id?: string; type: "get_project_trust" }
	| { id?: string; type: "set_project_trust"; trusted: boolean };

/** Session-tree commands behind the TUI's `/tree`. */
export type RpcTreeCommand =
	| { id?: string; type: "get_entries"; since?: string; customType?: string }
	| { id?: string; type: "get_tree" }
	| { id?: string; type: "navigate_tree"; entryId: string; summarize?: boolean; customInstructions?: string }
	| { id?: string; type: "abort_branch_summary" };

/** Multi-agent commands; fail when the session runs with --no-supervisor. */
export type RpcAgentCommand =
	| { id?: string; type: "get_agents" }
	| { id?: string; type: "get_agent_messages"; agentId: string }
	| { id?: string; type: "steer_agent"; agentId: string; message: string };

/** A session in a `list_sessions` response, newest first. */
export interface RpcSessionSummary {
	path: string;
	id: string;
	/** Working directory the session started in; empty for old sessions. */
	cwd: string;
	name?: string;
	/** ISO 8601 time of the last change. */
	modified: string;
	messageCount: number;
	firstMessage: string;
}

/** Emitted whenever an agent in the multi-agent store changes. */
export type RpcAgentUpdatedEvent = { type: "agent_updated"; agent: AgentSnapshot };

/** Emitted when an extension changes the status message shown while pi is working. */
export type RpcWorkingStatusEvent = { type: "working_status"; message?: string };

/** Any event emitted on the RPC stream, including events not produced by AgentSession. */
export type RpcEvent = AgentSessionEvent | RpcAgentUpdatedEvent | RpcWorkingStatusEvent;

// ============================================================================
// RPC Slash Command (for get_commands response)
// ============================================================================

/** A command available for invocation via prompt */
export interface RpcSlashCommand {
	/** Command name (without leading slash) */
	name: string;
	/** Human-readable description */
	description?: string;
	/** What kind of command this is */
	source: "extension" | "prompt" | "skill";
	/** Source metadata for the owning resource */
	sourceInfo: SourceInfo;
}

// ============================================================================
// RPC State
// ============================================================================

export interface RpcSessionState {
	model?: Model<Api>;
	/** Why the session has no model, e.g. "Could not restore model x/y: …"; `prompt` fails with it until `set_model` */
	modelError?: string;
	thinkingLevel: ThinkingLevel;
	isStreaming: boolean;
	isCompacting: boolean;
	steeringMode: "all" | "one-at-a-time";
	followUpMode: "all" | "one-at-a-time";
	sessionFile?: string;
	sessionId: string;
	sessionName?: string;
	autoCompactionEnabled: boolean;
	messageCount: number;
	pendingMessageCount: number;
	/** Footer statuses extensions set (`setStatus`), by key: goal, mission, bwrap, ... */
	extensionStatuses: Record<string, string>;
}

// ============================================================================
// RPC Responses (stdout)
// ============================================================================

// Success responses with data
export type RpcResponse =
	// Prompting (async - events follow)
	| { id?: string; type: "response"; command: "prompt"; success: true }
	| { id?: string; type: "response"; command: "steer"; success: true }
	| { id?: string; type: "response"; command: "follow_up"; success: true }
	| { id?: string; type: "response"; command: "abort"; success: true }
	| { id?: string; type: "response"; command: "interrupt"; success: true }
	| { id?: string; type: "response"; command: "new_session"; success: true; data: { cancelled: boolean } }

	// State
	| { id?: string; type: "response"; command: "get_state"; success: true; data: RpcSessionState }
	| { id?: string; type: "response"; command: "call_tool"; success: true; data: { result: AgentToolResult<unknown> } }
	| {
			id?: string;
			type: "response";
			command: "get_tools";
			success: true;
			data: { tools: Array<{ name: string; description: string }> };
	  }
	| {
			id?: string;
			type: "response";
			command: "get_extensions";
			success: true;
			data: { extensions: Array<{ path: string }>; errors: Array<{ path: string; error: string }> };
	  }
	| { id?: string; type: "response"; command: "get_changelog"; success: true; data: { changelog: string } }
	| { id?: string; type: "response"; command: "share_session"; success: true; data: { url: string } }
	| {
			id?: string;
			type: "response";
			command: "get_keybindings";
			success: true;
			data: { keybindings: Record<string, unknown>; shortcuts: Record<string, unknown> };
	  }
	| {
			id?: string;
			type: "response";
			command: "get_scoped_models" | "set_scoped_models";
			success: true;
			data: { models: Array<{ provider: string; id: string; thinkingLevel?: string }> };
	  }
	| { id?: string; type: "response"; command: "set_scoped_models"; success: false; error: string }
	| { id?: string; type: "response"; command: "clear_session_name" | "continue" | "reload"; success: true }
	| { id?: string; type: "response"; command: "import_session"; success: true; data: { cancelled: boolean } }
	| { id?: string; type: "response"; command: "set_cwd"; success: true; data: { cwd: string } }
	| {
			id?: string;
			type: "response";
			command: "get_project_trust" | "set_project_trust";
			success: true;
			data: { cwd: string; decision: boolean | null; path: string | null };
	  }

	// Model
	| {
			id?: string;
			type: "response";
			command: "set_model";
			success: true;
			data: Model<Api>;
	  }
	| {
			id?: string;
			type: "response";
			command: "cycle_model";
			success: true;
			data: { model: Model<Api>; thinkingLevel: ThinkingLevel; isScoped: boolean } | null;
	  }
	| {
			id?: string;
			type: "response";
			command: "get_available_models";
			success: true;
			data: { models: Model<Api>[] };
	  }

	// Thinking
	| { id?: string; type: "response"; command: "set_thinking_level"; success: true }
	| {
			id?: string;
			type: "response";
			command: "cycle_thinking_level";
			success: true;
			data: { level: ThinkingLevel } | null;
	  }

	// Queue modes
	| { id?: string; type: "response"; command: "set_steering_mode"; success: true }
	| { id?: string; type: "response"; command: "set_follow_up_mode"; success: true }

	// Compaction
	| { id?: string; type: "response"; command: "compact"; success: true; data: CompactionResult }
	| { id?: string; type: "response"; command: "set_auto_compaction"; success: true }

	// Retry
	| { id?: string; type: "response"; command: "set_auto_retry"; success: true }
	| { id?: string; type: "response"; command: "abort_retry"; success: true }

	// Bash
	| { id?: string; type: "response"; command: "bash"; success: true; data: BashResult }
	| { id?: string; type: "response"; command: "abort_bash"; success: true }
	| { id?: string; type: "response"; command: "detach_running_tool"; success: true; data: { detached: boolean } }

	// Session
	| { id?: string; type: "response"; command: "get_session_stats"; success: true; data: SessionStats }
	| { id?: string; type: "response"; command: "export_html"; success: true; data: { path: string } }
	| { id?: string; type: "response"; command: "switch_session"; success: true; data: { cancelled: boolean } }
	| { id?: string; type: "response"; command: "fork"; success: true; data: { text: string; cancelled: boolean } }
	| { id?: string; type: "response"; command: "clone"; success: true; data: { cancelled: boolean } }
	| {
			id?: string;
			type: "response";
			command: "get_fork_messages";
			success: true;
			data: { messages: Array<{ entryId: string; text: string }> };
	  }
	| {
			id?: string;
			type: "response";
			command: "get_entries";
			success: true;
			data: { entries: SessionEntry[]; leafId: string | null };
	  }
	| {
			id?: string;
			type: "response";
			command: "get_tree";
			success: true;
			data: { tree: SessionTreeNode[]; leafId: string | null; branchSummarySkipPrompt: boolean };
	  }
	| {
			id?: string;
			type: "response";
			command: "navigate_tree";
			success: true;
			data: { cancelled: boolean; aborted: boolean; editorText?: string };
	  }
	| { id?: string; type: "response"; command: "abort_branch_summary"; success: true }
	| {
			id?: string;
			type: "response";
			command: "get_last_assistant_text";
			success: true;
			data: { text: string | null };
	  }
	| { id?: string; type: "response"; command: "set_session_name"; success: true }

	// Messages
	| {
			id?: string;
			type: "response";
			command: "get_messages";
			success: true;
			data: {
				messages: AgentMessage[];
				toolCallStarts: Record<string, number>;
				streamingMessage?: AssistantMessage;
			};
	  }

	// Commands
	| {
			id?: string;
			type: "response";
			command: "get_commands";
			success: true;
			data: { commands: RpcSlashCommand[] };
	  }

	// Agents
	| {
			id?: string;
			type: "response";
			command: "clear_queue";
			success: true;
			data: { steering: string[]; followUp: string[] };
	  }
	| { id?: string; type: "response"; command: "list_sessions"; success: true; data: { sessions: RpcSessionSummary[] } }
	| { id?: string; type: "response"; command: "get_agents"; success: true; data: { agents: AgentSnapshot[] } }
	| { id?: string; type: "response"; command: "get_agent_messages"; success: true; data: { messages: AgentMessage[] } }
	| { id?: string; type: "response"; command: "steer_agent"; success: true }

	// Error response (any command can fail)
	| { id?: string; type: "response"; command: string; success: false; error: string };

// ============================================================================
// Extension UI Events (stdout)
// ============================================================================

/** Emitted when an extension needs user input */
export type RpcExtensionUIRequest =
	| { type: "extension_ui_request"; id: string; method: "select"; title: string; options: string[]; timeout?: number }
	| { type: "extension_ui_request"; id: string; method: "confirm"; title: string; message: string; timeout?: number }
	| {
			type: "extension_ui_request";
			id: string;
			method: "input";
			title: string;
			placeholder?: string;
			timeout?: number;
			/** Present only when true: mask the entry and do not keep the value. */
			secret?: boolean;
	  }
	| { type: "extension_ui_request"; id: string; method: "editor"; title: string; prefill?: string }
	| {
			type: "extension_ui_request";
			id: string;
			method: "questions";
			questions: ExtensionUIQuestion[];
			blocking?: boolean;
			toolCallId?: string;
			review?: "supervisor";
	  }
	| {
			type: "extension_ui_request";
			id: string;
			method: "notify";
			message: string;
			notifyType?: "info" | "warning" | "error";
	  }
	| {
			type: "extension_ui_request";
			id: string;
			method: "setStatus";
			statusKey: string;
			statusText: string | undefined;
	  }
	| {
			type: "extension_ui_request";
			id: string;
			method: "setWidget";
			widgetKey: string;
			widgetLines: string[] | undefined;
			widgetPlacement?: "aboveEditor" | "belowEditor";
	  }
	| { type: "extension_ui_request"; id: string; method: "setTitle"; title: string }
	| { type: "extension_ui_request"; id: string; method: "set_editor_text"; text: string };

/** Emitted when pi withdraws a pending dialog (abort, timeout, or another answer won); the client closes it. */
export type RpcExtensionUIDismiss = { type: "extension_ui_dismiss"; id: string };

/** Emitted when the Supervisor escalates a pending `questions` dialog to the user; the dialog stays open. */
export type RpcExtensionUIUpdate = { type: "extension_ui_update"; id: string; review: "escalated" };

// ============================================================================
// Extension UI Commands (stdin)
// ============================================================================

/** Response to an extension UI request */
export type RpcExtensionUIResponse =
	| { type: "extension_ui_response"; id: string; value: string }
	| { type: "extension_ui_response"; id: string; confirmed: boolean }
	| { type: "extension_ui_response"; id: string; answers: Record<string, string> }
	| { type: "extension_ui_response"; id: string; cancelled: true };
