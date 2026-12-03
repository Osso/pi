import { chmodSync, mkdirSync, rmSync } from "node:fs";
import { createConnection, createServer, type Socket } from "node:net";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { getAgentDir } from "../config.ts";
import { parseWorkerExecutables } from "../core/server-settings.ts";
import { SettingsManager } from "../core/settings-manager.ts";
import {
	type Client,
	handleCommand,
	PROTOCOL_VERSION,
	type RevisionCounters,
	releaseClient,
	restoreOwnedSessions,
	type ServerState,
	type Subscription,
	type Worker,
} from "./server-command.ts";
import { type HubLink, ServerHub } from "./server-hub.ts";
import { createLinkRequestHandler, createLocalHubRequest, LinkRequester } from "./server-hub-requests.ts";
import { removeStaleSocket } from "./server-launch.ts";
import { createLoadSampler, LOAD_INTERVAL_MS, parseLoad } from "./server-load.ts";
import { questionUpdates } from "./server-question-utils.ts";
import { startLinkRelay } from "./server-relay.ts";
import { startSpokeLink } from "./server-spoke-link.ts";
import { defaultHubCommand, errorMessage, readFrames, serverHostId, socketPath, writeFrame } from "./server-wire.ts";
import { sessionSummaries } from "./server-worker.ts";

const SERVER_DIR_MODE = 0o700;
const SOCKET_MODE = 0o600;

function broadcast(clients: Set<Client>, subscription: Subscription, frames: unknown[]): void {
	for (const client of clients) {
		if (client.subscriptions.has(subscription)) for (const frame of frames) client.send(frame);
	}
}

/** A session gets at most one session_updated per interval, so the activity of a busy session's agents cannot flood. */
const SESSION_UPDATE_INTERVAL_MS = 2_000;

/**
 * The session events between the published and the current summaries, and the summaries published after them.
 * A change within the interval after a session's previous update stays unpublished until a later call.
 */
function sessionChanges(
	published: Map<string, string>,
	current: Map<string, string>,
	updatedAt: Map<string, number>,
	revisions: RevisionCounters,
): { events: unknown[]; published: Map<string, string> } {
	const now = Date.now();
	const events: unknown[] = [];
	const next = new Map<string, string>();
	for (const [sessionId, value] of current) {
		const previous = published.get(sessionId);
		const throttled = now - (updatedAt.get(sessionId) ?? 0) < SESSION_UPDATE_INTERVAL_MS;
		if (previous !== undefined && (previous === value || throttled)) {
			next.set(sessionId, previous);
			continue;
		}
		events.push({ type: "session_updated", revision: ++revisions.sessions, session: JSON.parse(value) });
		updatedAt.set(sessionId, now);
		next.set(sessionId, value);
	}
	for (const sessionId of published.keys()) {
		if (current.has(sessionId)) continue;
		events.push({ type: "session_removed", revision: ++revisions.sessions, sessionId });
		updatedAt.delete(sessionId);
	}
	return { events, published: next };
}

/** Returns a function that emits session and question changes since its previous call to subscribed clients. */
function createUpdatePublisher(
	workers: Map<string, Worker>,
	clients: Set<Client>,
	revisions: RevisionCounters,
): () => void {
	let previousSessions = new Map<string, string>();
	const sessionUpdatedAt = new Map<string, number>();
	let previousQuestions = new Map<string, string>();
	return () => {
		try {
			const currentSessions = new Map(
				sessionSummaries(workers).map((session) => [session.sessionId, JSON.stringify(session)]),
			);
			const currentQuestions = new Map(
				questionUpdates(workers).map((question) => [String(question.questionId), JSON.stringify(question)]),
			);
			const sessions = sessionChanges(previousSessions, currentSessions, sessionUpdatedAt, revisions);
			const questionEvents: unknown[] = [];
			for (const [questionId, value] of currentQuestions) {
				if (previousQuestions.get(questionId) !== value)
					questionEvents.push({
						type: "question_updated",
						revision: ++revisions.questions,
						question: JSON.parse(value),
					});
			}
			for (const [questionId, value] of previousQuestions) {
				const previous = JSON.parse(value) as Record<string, unknown>;
				// A pending question that leaves without an answer record (its dialog was dismissed or its worker
				// ended) is reported cancelled, or clients and the hub keep it pending forever.
				if (!currentQuestions.has(questionId) && previous.state === "pending")
					questionEvents.push({
						type: "question_updated",
						revision: ++revisions.questions,
						question: { ...previous, state: "cancelled", answerable: false },
					});
			}
			broadcast(clients, "sessions", sessions.events);
			broadcast(clients, "questions", questionEvents);
			previousSessions = sessions.published;
			previousQuestions = currentQuestions;
		} catch (error) {
			console.error(`pi server update: ${errorMessage(error)}`);
		}
	};
}

/** The client subscription that receives a hub-wide event. */
function hubEventScope(frame: Record<string, unknown>): Subscription | undefined {
	if (frame.type === "machine_updated") return "machines";
	if (frame.type === "session_updated" || frame.type === "session_removed") return "sessions";
	if (frame.type === "question_updated") return "questions";
	if (frame.type === "resync_required" && (frame.scope === "sessions" || frame.scope === "questions"))
		return frame.scope;
	return undefined;
}

function registerLink(
	frame: Record<string, unknown>,
	send: (frame: unknown) => void,
	hub: ServerHub | undefined,
): HubLink | undefined {
	const reject = (code: string, message: string) => {
		send({ type: "link_hello_rejected", error: { code, message } });
		return undefined;
	};
	if (!hub) return reject("not_hub", "This server is not the hub");
	if (
		frame.version !== PROTOCOL_VERSION ||
		typeof frame.hostId !== "string" ||
		!frame.hostId ||
		typeof frame.serverInstanceId !== "string" ||
		(frame.home !== undefined && typeof frame.home !== "string")
	)
		return reject("invalid_link_hello", "version 1, hostId, and serverInstanceId are required; home is a string");
	if (frame.hostId === hub.hostId) return reject("invalid_link_hello", "A spoke cannot use the hub's host ID");
	const home = typeof frame.home === "string" ? frame.home : undefined;
	const link = hub.register(frame.hostId, frame.serverInstanceId, send, home);
	if (!link) return reject("duplicate_host", `A live link already exists for ${frame.hostId}`);
	send({ type: "link_hello_ack", version: PROTOCOL_VERSION, hostId: hub.hostId });
	return link;
}

/** Serves one socket: a protocol client, or on the hub, a spoke link once its first frame is link_hello. */
function acceptConnection(socket: Socket, state: ServerState, clients: Set<Client>): void {
	const { hub } = state;
	const send = (frame: unknown) => writeFrame(socket, frame);
	const client: Client = { send, attachments: new Map(), subscriptions: new Set() };
	if (hub) client.hubClient = hub.addClient(send);
	clients.add(client);
	let link: HubLink | undefined;
	let relay: ReturnType<typeof startLinkRelay> | undefined;
	let linkRequests: ReturnType<typeof createLinkRequestHandler> | undefined;
	const releaseProtocolClient = () => {
		clients.delete(client);
		if (client.hubClient) hub?.removeClient(client.hubClient);
		releaseClient(client, state.workers);
	};
	const onFrame = (frame: Record<string, unknown>) => {
		if (link && frame.type === "relay") return relay?.receive(frame);
		if (link && frame.type === "link_request") return linkRequests?.receive(frame);
		if (link && frame.type === "link_load") return acceptLoad(hub, link, frame.load);
		if (link) return hub?.accept(link, frame);
		if (frame.type !== "link_hello") return void handleCommand(frame, client, state);
		link = registerLink(frame, send, hub);
		if (!link) return void socket.end();
		releaseProtocolClient();
		relay = startLinkRelay("hub", link.hostId, send);
		linkRequests = createLinkRequestHandler(link, state);
	};
	readFrames(socket, onFrame, () =>
		send({ type: "response", success: false, error: { code: "invalid_json", message: "Invalid JSON frame" } }),
	);
	socket.on("error", (error) => console.error(`pi server connection: ${errorMessage(error)}`));
	socket.on("close", () => {
		relay?.stop();
		linkRequests?.close();
		if (link) hub?.disconnect(link);
		else releaseProtocolClient();
	});
}

/** A spoke's `link_load`; a malformed one is logged and dropped. */
function acceptLoad(hub: ServerHub | undefined, link: HubLink, value: unknown): void {
	const load = parseLoad(value);
	if (load) hub?.setLoad(link, load);
	else console.error(`pi server hub: invalid link_load from ${link.hostId}: ${JSON.stringify(value)}`);
}

/** Sends this machine's load to the hub now and every LOAD_INTERVAL_MS; returns the stop function. */
function startLoadReports(write: (frame: Record<string, unknown>) => void): () => void {
	const sample = createLoadSampler();
	const report = () => write({ type: "link_load", load: sample() });
	report();
	const timer = setInterval(report, LOAD_INTERVAL_MS);
	return () => clearInterval(timer);
}

/** On a spoke: one local client per hub connection, carried over the outbound link. */
function startHubLink(
	command: string[],
	state: ServerState,
	clients: Set<Client>,
	requester: LinkRequester,
): () => void {
	let relay: ReturnType<typeof startLinkRelay> | undefined;
	let stopLoadReports: (() => void) | undefined;
	return startSpokeLink<Client>(
		command,
		{
			type: "link_hello",
			version: PROTOCOL_VERSION,
			hostId: serverHostId(),
			serverInstanceId: state.serverInstanceId,
			home: homedir(),
		},
		{
			createClient: (send) => {
				const client: Client = { send, attachments: new Map(), subscriptions: new Set(), viaHubLink: true };
				clients.add(client);
				return client;
			},
			dropClient: (client) => {
				clients.delete(client);
				releaseClient(client, state.workers);
			},
			handle: (frame, client) => void handleCommand(frame, client, state),
			opened: (hubHostId, write) => {
				relay?.stop();
				relay = startLinkRelay("spoke", hubHostId, write);
				requester.open(write);
				stopLoadReports?.();
				stopLoadReports = startLoadReports(write);
			},
			linkFrame: (frame) => (frame.type === "link_reply" ? requester.receive(frame) : relay?.receive(frame)),
			closed: () => {
				stopLoadReports?.();
				stopLoadReports = undefined;
				relay?.stop();
				relay = undefined;
				requester.close();
			},
		},
	);
}

export async function runStdioConnector(path: string): Promise<void> {
	const socket = createConnection(path);
	await new Promise<void>((resolve, reject) => {
		socket.once("connect", resolve);
		socket.once("error", reject);
	});
	process.stdin.pipe(socket);
	socket.pipe(process.stdout);
	// The connection ends with whichever side goes first: the server socket, or the client's stdin or stdout
	// (an SSH client that went away; writing to its stdout fails with EPIPE).
	await new Promise<void>((resolve) => {
		socket.once("close", resolve);
		process.stdin.once("close", resolve);
		process.stdout.once("error", resolve);
	});
	socket.destroy();
}

export async function runServer(): Promise<void> {
	const path = socketPath();
	const settings = SettingsManager.create(process.cwd(), getAgentDir(), { projectTrusted: false });
	const serverSettings = settings.getGlobalSettings().server;
	const workerExecutables = parseWorkerExecutables(serverSettings?.workerExecutables);
	const hubName = serverSettings?.hub;
	const hub = hubName === serverHostId() ? new ServerHub() : undefined;
	mkdirSync(dirname(path), { recursive: true, mode: SERVER_DIR_MODE });
	chmodSync(dirname(path), SERVER_DIR_MODE);
	await removeStaleSocket(path);
	const workers = new Map<string, Worker>();
	const clients = new Set<Client>();
	const revisions: RevisionCounters = { sessions: 0, questions: 0 };
	const state: ServerState = {
		workers,
		workerExecutables,
		serverInstanceId: crypto.randomUUID(),
		revisions,
		publishUpdates: createUpdatePublisher(workers, clients, revisions),
		hub,
		allowRemoteExecution: serverSettings?.allowRemoteExecution !== false,
	};
	const requester = hubName && !hub ? new LinkRequester() : undefined;
	state.hubRequest = hub ? createLocalHubRequest(state) : requester?.request;
	hub?.addListener((frame) => {
		const scope = hubEventScope(frame);
		if (scope) broadcast(clients, scope, [frame]);
	});
	const sockets = new Set<Socket>();
	const server = createServer((socket) => {
		sockets.add(socket);
		socket.once("close", () => sockets.delete(socket));
		acceptConnection(socket, state, clients);
	});
	// The socket is created with the umask's mode: a client that connects before a later chmod would see it open.
	const umask = process.umask(0o777 & ~SOCKET_MODE);
	try {
		await new Promise<void>((resolve, reject) => {
			server.once("error", reject);
			server.listen(path, () => resolve());
		});
	} finally {
		process.umask(umask);
	}
	const updateTimer = setInterval(state.publishUpdates, 500);
	hub?.startLoadSampling();
	restoreOwnedSessions(state).catch((error) =>
		console.error(`pi server: reopening owned sessions failed: ${errorMessage(error)}`),
	);
	const stopHubLink =
		hubName && requester
			? startHubLink(serverSettings?.hubCommand ?? defaultHubCommand(hubName), state, clients, requester)
			: undefined;
	const close = () => {
		stopHubLink?.();
		clearInterval(updateTimer);
		hub?.stopLoadSampling();
		for (const worker of workers.values()) worker.child.kill("SIGTERM");
		server.close();
		for (const socket of sockets) socket.destroy();
		rmSync(path, { force: true });
	};
	process.once("SIGTERM", close);
	process.once("SIGINT", close);
	await new Promise<void>((resolve) => server.once("close", resolve));
}

/** Runs `pi server`, the SSH stdio connector (`--stdio`), or the hub link endpoint (`--link`). */
export async function handleServerCommand(args: string[]): Promise<boolean> {
	if (args[0] !== "server") return false;
	try {
		if (args.length === 2 && (args[1] === "--stdio" || args[1] === "--link")) {
			await runStdioConnector(socketPath());
			// Exit now: under Bun a closed stdin stays polled and spins a core while the process lives.
			process.exit(process.exitCode ?? 0);
		} else if (args.length === 1) await runServer();
		else throw new Error("Usage: pi server [--stdio|--link]");
	} catch (error) {
		console.error(`pi server: ${errorMessage(error)}`);
		process.exitCode = 1;
	}
	return true;
}
