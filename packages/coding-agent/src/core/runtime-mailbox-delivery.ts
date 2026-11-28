import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ImageContent } from "@earendil-works/pi-ai/compat";
import type { InputSource } from "./extensions/types.ts";
import { formatRuntimeMailboxPrompt } from "./runtime-coordination-format.ts";
import { acceptRuntimeMailboxMessages, releaseUnacceptedRuntimeMailboxMessages } from "./runtime-mailbox-acceptance.ts";
import type { RuntimeMailboxMessage } from "./session-control-db.ts";
import type { SessionManager } from "./session-manager.ts";

export function createRuntimeMailboxUserMessage(
	text: string,
	source: InputSource,
	images: ImageContent[] = [],
): AgentMessage {
	return { role: "user", content: [{ type: "text", text }, ...images], inputSource: source, timestamp: Date.now() };
}

interface ClaimedMailboxDelivery {
	controlDbPath: string;
	messages: RuntimeMailboxMessage[];
	recipientSessionId: string;
	sessionManager: SessionManager;
	intercept: (message: RuntimeMailboxMessage) => Promise<boolean>;
	onAccepted: (message: RuntimeMailboxMessage) => void;
	steer?: (message: AgentMessage) => void;
	prompt: (text: string, source: InputSource, accept: (message?: AgentMessage) => void) => Promise<void>;
}

export async function deliverClaimedRuntimeMailboxMessages(delivery: ClaimedMailboxDelivery): Promise<boolean> {
	const { controlDbPath, messages, sessionManager } = delivery;
	const accepted = new Set<RuntimeMailboxMessage>();
	const accept = (batch: RuntimeMailboxMessage[], message?: AgentMessage) => {
		acceptRuntimeMailboxMessages(sessionManager, controlDbPath, batch, message);
		for (const acceptedMessage of batch) accepted.add(acceptedMessage);
		for (const acceptedMessage of batch) delivery.onAccepted(acceptedMessage);
	};
	try {
		const promptMessages: RuntimeMailboxMessage[] = [];
		for (const message of messages) {
			if (await delivery.intercept(message)) accept([message]);
			else promptMessages.push(message);
		}
		if (promptMessages.length === 0) return false;
		const prompt = promptMessages
			.map((message) => formatRuntimeMailboxPrompt(message, delivery.recipientSessionId))
			.join("\n\n");
		// Text the user typed into this agent is user input; anything else is coordination.
		const source = promptMessages.every((message) => message.fromUser) ? "interactive" : "extension";
		if (delivery.steer) {
			const message = createRuntimeMailboxUserMessage(prompt, source);
			delivery.steer(message);
			accept(promptMessages, message);
			return true;
		}
		await delivery.prompt(prompt, source, (message) => accept(promptMessages, message));
		return false;
	} finally {
		const unconfirmed = messages.filter((message) => !accepted.has(message));
		releaseUnacceptedRuntimeMailboxMessages(sessionManager, controlDbPath, unconfirmed);
	}
}
