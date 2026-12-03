#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const args = process.argv.slice(2);
const sessionFile = args[args.indexOf("--session") + 1];
const header = JSON.parse(readFileSync(sessionFile, "utf8").split("\n")[0]);
const state = { sessionId: header.id, sessionFile, args, pid: process.pid };
for await (const line of createInterface({ input: process.stdin })) {
	const { id, type: command } = JSON.parse(line);
	const data = command === "get_state" ? state : [];
	console.log(JSON.stringify({ type: "response", id, command, success: true, data }));
}
