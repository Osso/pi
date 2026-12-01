import type { CommandContext } from "./server-command.ts";
import type { HubRequest } from "./server-hub-requests.ts";
import {
	issueRemoteGrant,
	listIssuedRemoteGrants,
	revokeRemoteGrants,
	revokeRemoteGrantToken,
	storeHeldRemoteGrant,
} from "./server-remote-grants.ts";
import { serverHostId } from "./server-wire.ts";

/** Keeps a remote execution grant that another machine issued to a session this server runs. */
export async function handleStoreRemoteGrant({ frame, workers, respond, fail }: CommandContext): Promise<void> {
	const { sessionId, grantorHostId, token } = frame;
	if (typeof sessionId !== "string" || typeof grantorHostId !== "string" || typeof token !== "string" || !token)
		return fail("invalid_request", "store_remote_grant needs sessionId, grantorHostId and token");
	if (!workers.has(sessionId)) return fail("not_managed", "Session is not owned by this server");
	storeHeldRemoteGrant(sessionId, grantorHostId, token);
	return respond({});
}

async function issueAndDeliverRemoteGrant(hubRequest: HubRequest, grantee: { hostId: string; sessionId: string }) {
	const token = issueRemoteGrant(grantee);
	let accepted = false;
	try {
		const reply = await hubRequest({ type: "store_remote_grant", ...grantee, grantorHostId: serverHostId(), token });
		accepted = reply.success === true;
		return reply;
	} finally {
		if (!accepted) revokeRemoteGrantToken(token);
	}
}

async function grantRemoteExecution({ frame, hubRequest, respond, fail }: CommandContext): Promise<void> {
	const { hostId, sessionId } = frame;
	if (typeof hostId !== "string" || !hostId || typeof sessionId !== "string" || !sessionId)
		return fail("invalid_request", "grant_remote_execution needs hostId and sessionId");
	if (hostId === serverHostId()) return fail("invalid_request", "The grantee must be on another machine");
	if (!hubRequest) return fail("not_hub", "Remote grants require server.hub to be configured");
	const reply = await issueAndDeliverRemoteGrant(hubRequest, { hostId, sessionId });
	if (reply.success === true) return respond({});
	const error = reply.error as { code: string; message: string };
	if (error.code === "not_managed")
		return fail("not_managed", `Session ${sessionId} on ${hostId} is not a running server worker. Start it first.`);
	return fail(error.code, error.message);
}

async function revokeRemoteExecution({ frame, respond, fail }: CommandContext): Promise<void> {
	const { hostId, sessionId } = frame;
	if (typeof hostId !== "string" || !hostId || typeof sessionId !== "string" || !sessionId)
		return fail("invalid_request", "revoke_remote_execution needs hostId and sessionId");
	revokeRemoteGrants({ hostId, sessionId });
	return respond({});
}

async function listRemoteGrants({ respond }: CommandContext): Promise<void> {
	return respond({ grants: listIssuedRemoteGrants() });
}

export const localRemoteGrantCommands: ReadonlyMap<string, (context: CommandContext) => Promise<void>> = new Map([
	["grant_remote_execution", grantRemoteExecution],
	["revoke_remote_execution", revokeRemoteExecution],
	["list_remote_grants", listRemoteGrants],
]);
