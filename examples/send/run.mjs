#!/usr/bin/env node
// List CDP chats. Optional --session and --text send one message and wait for the reply.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(root, "skills", "grok-build-send", "scripts", "grok-build-send.mjs");
const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : ""; };
const session = opt("--session");
const text = opt("--text");

if (!session && !text) {
  const r = spawnSync(process.execPath, [script, "targets"], { stdio: "inherit" });
  process.exit(r.status ?? 1);
}
if (!session || !text) {
  console.error("usage: node examples/send/run.mjs [--session <id> --text <message>]");
  process.exit(2);
}
const extra = ["--no-switch", "--queue", "--force", "--dry-run"].filter((flag) => argv.includes(flag));
const r = spawnSync(process.execPath, [script, "send", text, "--session", session, "--wait-reply", "120", ...extra], { stdio: "inherit" });
process.exit(r.status ?? 1);
