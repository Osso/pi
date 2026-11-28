import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { withHeadlessPi } from "./headless-pi.ts";
import { type Frame, localHubCommand, startDaemon, stopDaemon } from "./server-daemon-fixture.ts";

function listing(response: Frame): Frame[] {
	return (response.data as { entries: Frame[] }).entries;
}

it("reports each machine's home and lists directories on the hub and on a linked spoke", async () => {
	await withHeadlessPi(async (hubAgent) => {
		await withHeadlessPi(async (spokeAgent) => {
			const hubHome = join(hubAgent.paths.tempDir, "home");
			mkdirSync(join(hubHome, "beta"), { recursive: true });
			mkdirSync(join(hubHome, "Alpha"));
			writeFileSync(join(hubHome, ".profile"), "");
			writeFileSync(join(hubHome, "notes.txt"), "");
			symlinkSync(join(hubHome, "beta"), join(hubHome, "link-to-beta"));
			symlinkSync(join(hubHome, "gone"), join(hubHome, "dangling"));
			const many = join(hubHome, "many");
			mkdirSync(many);
			for (let index = 0; index <= 500; index++) writeFileSync(join(many, `f${String(index).padStart(3, "0")}`), "");
			const spokeHome = join(spokeAgent.paths.tempDir, "home");
			mkdirSync(join(spokeHome, "spoke-project"), { recursive: true });
			writeFileSync(join(spokeHome, "spoke.txt"), "");

			const hub = await startDaemon(hubAgent, null, { hostId: "hub-id", hub: "hub-id", home: hubHome });
			const client = hub.client;
			let spoke: Awaited<ReturnType<typeof startDaemon>> | undefined;
			try {
				expect(await client.request("hello", { version: 1 })).toMatchObject({
					success: true,
					data: { hostId: "hub-id", home: hubHome },
				});
				// list_machines also subscribes this connection to machine_updated.
				expect(await client.request("list_machines")).toMatchObject({
					data: { machines: [{ hostId: "hub-id", status: "online", home: hubHome }] },
				});

				spoke = await startDaemon(spokeAgent, null, {
					hostId: "spoke-id",
					hub: "hub-id",
					hubCommand: localHubCommand(hub.runtimeDir),
					home: spokeHome,
				});
				const update = await client.waitForEvent(
					(event) =>
						event.type === "machine_updated" &&
						(event.machine as Frame).hostId === "spoke-id" &&
						(event.machine as Frame).status === "online",
				);
				expect(update.machine).toMatchObject({ hostId: "spoke-id", home: spokeHome });
				expect(((await client.request("list_machines")).data as { machines: Frame[] }).machines).toEqual([
					expect.objectContaining({ hostId: "hub-id", home: hubHome }),
					expect.objectContaining({ hostId: "spoke-id", status: "online", home: spokeHome }),
				]);

				const local = await client.request("list_directory", { path: hubHome });
				expect(local).toMatchObject({ success: true, command: "list_directory" });
				expect(listing(local)).toEqual([
					{ name: ".profile", dir: false },
					{ name: "Alpha", dir: true },
					{ name: "beta", dir: true },
					{ name: "dangling", dir: false },
					{ name: "link-to-beta", dir: true },
					{ name: "many", dir: true },
					{ name: "notes.txt", dir: false },
				]);
				const capped = listing(await client.request("list_directory", { path: many }));
				expect(capped).toHaveLength(500);
				expect(capped[0]).toEqual({ name: "f000", dir: false });
				expect(capped[499]).toEqual({ name: "f499", dir: false });

				const remote = await client.request("list_directory", { hostId: "spoke-id", path: spokeHome });
				expect(remote).toMatchObject({ success: true, command: "list_directory", hostId: "spoke-id" });
				expect(listing(remote)).toEqual([
					{ name: "spoke-project", dir: true },
					{ name: "spoke.txt", dir: false },
				]);

				expect(
					await client.request("list_directory", { hostId: "spoke-id", path: join(spokeHome, "missing") }),
				).toMatchObject({ success: false, hostId: "spoke-id", error: { code: "not_found" } });
				expect(await client.request("list_directory", { path: join(hubHome, "missing") })).toMatchObject({
					success: false,
					error: { code: "not_found" },
				});
				expect(await client.request("list_directory", { path: join(hubHome, "notes.txt") })).toMatchObject({
					success: false,
					error: { code: "not_a_directory" },
				});
				expect(await client.request("list_directory", { path: "home/relative" })).toMatchObject({
					success: false,
					error: { code: "invalid_request" },
				});
			} finally {
				if (spoke) await stopDaemon(spoke.daemon, spoke.runtimeDir);
				await stopDaemon(hub.daemon, hub.runtimeDir);
			}
		});
	});
}, 120_000);
