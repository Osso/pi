import type { AgentSession } from "../../core/agent-session.ts";
import type { RpcSessionState } from "./rpc-types.ts";

/**
 * Why the session has no model (its model could not be restored, or none is available), and the agent's placeholder
 * model that stands in for it. An RPC worker still starts, so its client can select a model.
 */
export interface MissingModel {
	error: string;
	placeholder: AgentSession["model"];
}

export function findMissingModel(session: AgentSession, modelFallbackMessage?: string): MissingModel | undefined {
	return modelFallbackMessage ? { error: modelFallbackMessage, placeholder: session.model } : undefined;
}

/** Selecting a model (set_model, cycle_model, an extension) replaces the placeholder and ends the error. */
export function readModelError(session: AgentSession, missing: MissingModel | undefined): string | undefined {
	return missing && session.model === missing.placeholder ? missing.error : undefined;
}

export function readRpcSessionState(
	session: AgentSession,
	missingModel: MissingModel | undefined,
	extensionStatuses: ReadonlyMap<string, string>,
): RpcSessionState {
	const modelError = readModelError(session, missingModel);
	return {
		model: modelError ? undefined : session.model,
		modelError,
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
}
