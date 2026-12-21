#!/usr/bin/env node
// Agent host drill, or create a scratch session and bring the reply back out of process.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(root, "skills", "grok-build-agent-host", "scripts", "grok-build-agent-host.mjs");
const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : ""; };

function run(args, capture = false) {
  const r = spawnSync(process.execPath, [script, ...args], capture ? { encoding: "utf8" } : { stdio: "inherit" });
  if (capture) {
    if (r.stdout) process.stdout.write(r.stdout);
    if (r.stderr) process.stderr.write(r.stderr);
  }
  if (r.status) process.exit(r.status ?? 1);
  return (r.stdout ?? "").trim();
}

if (argv.includes("--demo")) {
  const created = run(["create", "--workspace", root], true);
  const sessionId = created.split(/\r?\n/).filter(Boolean).at(-1);
  run(["ask", sessionId, "reply with the single word pong-example and do nothing else.", "--seconds", "120"]);
  run(["reply", sessionId]);
  process.exit(0);
}

const session = opt("--session");
const text = opt("--text");
if (session && text) {
  run(["ask", session, text, "--seconds", "120"]);
  run(["reply", session]);
  process.exit(0);
}
if (session || text) {
  console.error("usage: node examples/agent-host/run.mjs [--demo | --session <id> --text <message>]");
  process.exit(2);
}

run(["drill"]);
run(["sessions", "--all", "--limit", "20"]);
