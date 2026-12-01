import { type Client, handleCommand, type ServerState } from "./server-command.ts";
import type { HubLink, ServerHub } from "./server-hub.ts";

type Frame = Record<string, unknown>;

/**
 * Sends one protocol frame through the hub, as a hub client does: a frame with another machine's `hostId` reaches
 * that machine. Always resolves with the response frame; a link that is down gives `machine_offline`.
 */
export type HubRequest = (frame: Frame) => Promise<Frame>;

/** A spoke can deliver a session move or a grant issued by that spoke. */
function canReceiveLinkRequest(frame: Frame, link: HubLink): boolean {
	if (frame.type === "move_session_receive") return true;
	return frame.type === "store_remote_grant" && frame.grantorHostId === link.hostId;
}

function offline(frame: Frame, message: string): Frame {
	return {
		type: "response",
		id: frame.id,
		command: frame.type,
		success: false,
		error: { code: "machine_offline", message },
	};
}

/** A client of this server whose responses resolve pending requests by `id`; on the hub it can forward to spokes. */
function createRequestClient(hub: ServerHub | undefined, send: (frame: Frame) => void): Client {
	const client: Client = { send: (frame) => send(frame as Frame), attachments: new Map(), subscriptions: new Set() };
	if (hub) client.hubClient = hub.addClient(send);
	return client;
}

/** On the hub: runs frames in this server as a local client, so a frame with a spoke's `hostId` is forwarded there. */
export function createLocalHubRequest(state: ServerState): HubRequest {
	const pending = new Map<string, (frame: Frame) => void>();
	let next = 0;
	const client = createRequestClient(state.hub, (frame) => {
		if (frame.type !== "response") return;
		const resolve = pending.get(String(frame.id));
		pending.delete(String(frame.id));
		resolve?.(frame);
	});
	return (frame) =>
		new Promise((resolve) => {
			const id = `local-${++next}`;
			pending.set(id, resolve);
			void handleCommand({ ...frame, id }, client, state);
		});
}

/**
 * On a spoke: sends frames to the hub over the open link as `{ type: "link_request", frame }`; the hub answers
 * with `{ type: "link_reply", frame }`. Requests pending when the link closes fail with `machine_offline`.
 */
export class LinkRequester {
	private write: ((frame: Frame) => void) | undefined;
	private readonly pending = new Map<string, { frame: Frame; resolve: (frame: Frame) => void }>();
	private next = 0;

	open(write: (frame: Frame) => void): void {
		this.write = write;
	}

	close(): void {
		this.write = undefined;
		for (const { frame, resolve } of this.pending.values()) resolve(offline(frame, "The link to the hub closed"));
		this.pending.clear();
	}

	receive(reply: Frame): void {
		const frame = reply.frame as Frame | undefined;
		if (!frame) return;
		const pending = this.pending.get(String(frame.id));
		this.pending.delete(String(frame.id));
		pending?.resolve(frame);
	}

	readonly request: HubRequest = (frame) => {
		const write = this.write;
		if (!write) return Promise.resolve(offline(frame, "This machine is not linked to the hub"));
		const id = `link-${++this.next}`;
		const sent = { ...frame, id };
		return new Promise((resolve) => {
			this.pending.set(id, { frame: sent, resolve });
			write({ type: "link_request", frame: sent });
		});
	};
}

/** On the hub: runs the allowed `link_request` frames of one spoke link; replies go back over the same link. */
export function createLinkRequestHandler(
	link: HubLink,
	state: ServerState,
): { receive: (request: Frame) => void; close: () => void } {
	const send = (frame: Frame) => link.write({ type: "link_reply", frame });
	const client = createRequestClient(state.hub, send);
	return {
		receive: (request) => {
			const frame = request.frame as Frame | undefined;
			if (!frame || typeof frame !== "object") return;
			if (!canReceiveLinkRequest(frame, link))
				return send({
					type: "response",
					id: frame.id,
					command: frame.type,
					success: false,
					error: { code: "not_allowed", message: `A spoke link cannot send ${String(frame.type)}` },
				});
			void handleCommand(frame, client, state);
		},
		close: () => {
			if (client.hubClient) state.hub?.removeClient(client.hubClient);
		},
	};
}
