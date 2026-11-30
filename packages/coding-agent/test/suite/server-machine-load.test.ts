import { expect, it } from "vitest";
import { withHeadlessPi } from "./headless-pi.ts";
import { type Frame, localHubCommand, startDaemon, stopDaemon } from "./server-daemon-fixture.ts";

const percent = expect.toSatisfy((n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 100);

it("reports the CPU and memory load of the hub and of a linked spoke, and none while the spoke is offline", async () => {
	await withHeadlessPi(async (hubAgent) => {
		await withHeadlessPi(async (spokeAgent) => {
			const hub = await startDaemon(hubAgent, null, { hostId: "hub-id", hub: "hub-id" });
			const client = hub.client;
			let spoke: Awaited<ReturnType<typeof startDaemon>> | undefined;
			try {
				await client.request("hello", { version: 1 });
				expect(await client.request("list_machines")).toMatchObject({
					data: { machines: [{ hostId: "hub-id", load: { cpu: percent, memory: percent } }] },
				});

				spoke = await startDaemon(spokeAgent, null, {
					hostId: "spoke-id",
					hub: "hub-id",
					hubCommand: localHubCommand(hub.runtimeDir),
				});
				// The spoke reports its load as soon as the hub accepts its link.
				const update = await client.waitForEvent(
					(event) =>
						event.type === "machine_updated" &&
						(event.machine as Frame).hostId === "spoke-id" &&
						(event.machine as Frame).load !== undefined,
				);
				expect(update.machine).toMatchObject({ status: "online", load: { cpu: percent, memory: percent } });
				const machines = ((await client.request("list_machines")).data as { machines: Frame[] }).machines;
				expect(machines[1]).toMatchObject({ hostId: "spoke-id", load: { cpu: percent, memory: percent } });

				await stopDaemon(spoke.daemon, spoke.runtimeDir);
				spoke = undefined;
				const offline = await client.waitForEvent(
					(event) =>
						event.type === "machine_updated" &&
						(event.machine as Frame).hostId === "spoke-id" &&
						(event.machine as Frame).status === "offline",
				);
				expect(offline.machine).not.toHaveProperty("load");
			} finally {
				if (spoke) await stopDaemon(spoke.daemon, spoke.runtimeDir);
				await stopDaemon(hub.daemon, hub.runtimeDir);
			}
		});
	});
}, 120_000);
