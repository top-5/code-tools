#!/usr/bin/env node
// grok-build-agent-host: talk to the Grok Build agent host daemon from any local process.
// The daemon owns every agent session and listens on a local socket (Windows named pipe, Linux unix socket).
// Protocol: Connect (https://connectrpc.com) over HTTP/2 cleartext (h2c), service agent.v1.AgentHostService, JSON.
// Node >= 22, no dependencies.
//
//   node grok-build-agent-host.mjs info                         daemon version, pid, schema revision, running sessions
//   node grok-build-agent-host.mjs sessions [--all] [--limit N] list sessions (default: active only; --all includes idle)
//   node grok-build-agent-host.mjs watch [--seconds 30]         stream turn started/settled events for all sessions
//   node grok-build-agent-host.mjs send <sessionId> "text"      SendMessage; prints turnId. HTTP 200 is acceptance, not a finished reply
//   node grok-build-agent-host.mjs attach <sessionId> [--seconds 30]  stream that session's events
//   node grok-build-agent-host.mjs interrupt <sessionId> <turnId> [reason]
//   node grok-build-agent-host.mjs drill                        read-only: info + sessions + 5 s watch
//   options: --pipe <path>   (default: discovered from the running daemon process)
//
// Exit 0 on success.

import net from "node:net";
import http2 from "node:http2";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--pipe", "--limit", "--seconds"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "info";
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const SERVICE = "/agent.v1.AgentHostService/";
const SCHEMA_REVISION = "1"; // apiSchemaRevision of daemon 3.35.4; GetDaemonInfo refuses a mismatch unless allowNewerSchema
const CLIENT_ID = `grok-build-agent-host-skill-${process.pid}`;

// ---------- find the daemon socket ----------
function discoverPipe() {
  const forced = opt("--pipe");
  if (forced) return forced;
  if (process.platform === "win32") {
    // daemon.cjs --listen unix://\\.\pipe\<name>
    const out = execFileSync("powershell", ["-NoProfile", "-Command",
      "(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ? { $_.CommandLine -match 'daemon\\.cjs --listen unix://(\\S+)' } | % { $_.CommandLine })"], { encoding: "utf8" });
    const m = /--listen unix:\/\/(\S+)/.exec(out);
    if (m) return m[1];
  } else {
    for (const p of [path.join(os.homedir(), ".cursor-agents", "daemon.sock"), path.join(os.homedir(), ".grok", "agent-host-daemon", "daemon.sock")])
      if (fs.existsSync(p)) return p;
    try {
      const out = execFileSync("sh", ["-c", "ps -eo args | grep '[d]aemon.cjs --listen'"], { encoding: "utf8" });
      const m = /--listen unix:\/\/(\S+)/.exec(out);
      if (m) return m[1];
    } catch {}
  }
  throw new Error("agent host daemon not found; is Grok Build running? Or pass --pipe <path>");
}
const PIPE = discoverPipe();

function h2() {
  const client = http2.connect("http://localhost", { createConnection: () => net.connect(PIPE) });
  client.on("error", (e) => { console.error(`connection to ${PIPE} failed: ${e.code || e.message}`); process.exit(1); });
  return client;
}

const callerHeaders = {
  "x-agent-host-caller-client-type": "grok-build-agent-host-skill",
  "x-agent-host-caller-client-version": "1",
};

// Unary call: POST, application/json, plain JSON body. Resolves { status, body }.
function unary(method, message) {
  return new Promise((resolve, reject) => {
    const client = h2();
    const req = client.request({ ":method": "POST", ":path": SERVICE + method, "content-type": "application/json", "connect-protocol-version": "1", ...callerHeaders });
    let status, data = "";
    req.on("response", (h) => { status = h[":status"]; });
    req.on("data", (d) => { data += d; });
    req.on("end", () => { client.close(); let body; try { body = JSON.parse(data); } catch { body = data; } resolve({ status, body }); });
    req.on("error", reject);
    req.setTimeout(15000, () => { req.close(); client.close(); reject(new Error(`${method} timed out`)); });
    req.end(JSON.stringify(message));
  });
}

// Server-streaming call: Connect envelope framing, 1 flag byte + 4-byte big-endian length + JSON; flag 0x02 = end.
function stream(method, message, onEvent, ms) {
  return new Promise((resolve, reject) => {
    const client = h2();
    const req = client.request({ ":method": "POST", ":path": SERVICE + method, "content-type": "application/connect+json", "connect-protocol-version": "1", ...callerHeaders });
    let buf = Buffer.alloc(0);
    req.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 5 && buf.length >= 5 + buf.readUInt32BE(1)) {
        const flags = buf[0], len = buf.readUInt32BE(1);
        const payload = buf.subarray(5, 5 + len).toString("utf8");
        buf = buf.subarray(5 + len);
        if (flags & 0x02) { const end = JSON.parse(payload || "{}"); if (end.error) reject(new Error(end.error.message)); }
        else onEvent(JSON.parse(payload));
      }
    });
    req.on("error", reject);
    req.on("end", () => { client.close(); resolve(); });
    setTimeout(() => { req.close(); client.close(); resolve(); }, ms);
    const body = Buffer.from(JSON.stringify(message));
    const frame = Buffer.alloc(5 + body.length);
    frame.writeUInt32BE(body.length, 1);
    body.copy(frame, 5);
    req.end(frame);
  });
}

async function info() {
  const r = await unary("GetDaemonInfo", { expectedApiSchemaRevision: SCHEMA_REVISION, desiredLocalLoopEnabled: true, allowNewerSchema: true });
  if (r.status !== 200) throw new Error(`GetDaemonInfo HTTP ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body;
}

async function sessions() {
  // The daemon requires a workspace filter unless allWorkspaces is set.
  const message = { limit: Number(opt("--limit", 20)), allWorkspaces: true };
  if (!argv.includes("--all")) message.activeOnly = true;
  const r = await unary("ListSessions", message);
  if (r.status !== 200) throw new Error(`ListSessions HTTP ${r.status}: ${JSON.stringify(r.body)}`);
  return r.body.sessions ?? [];
}

function printSessions(list) {
  for (const s of list)
    console.log(`${s.sessionId}  ${(s.status || "").replace("AGENT_HOST_SESSION_STATUS_", "").padEnd(8)}  ${(s.requestedModel?.modelId || s.modelId || "").padEnd(10)}  ${s.title ?? ""}`);
  console.log(`${list.length} session(s)`);
}

async function watch(seconds, onEvent) {
  await stream("WatchTurns", { clientInstanceId: CLIENT_ID }, onEvent ?? ((e) => {
    if (e.ready) { console.log(`${new Date().toISOString()}  ready`); return; }
    const turn = e.turn ?? e;
    const started = turn.started?.turnId;
    const settled = turn.settled;
    const kind = started ? "started" : settled ? "settled" : Object.keys(e)[0];
    console.log(`${new Date().toISOString()}  ${kind}  session=${turn.sessionId ?? "?"}  turn=${started ?? settled?.turnId ?? "?"}  ${settled?.outcome ?? ""}  ${settled?.detail ?? ""}`);
  }), seconds * 1000);
}

async function attach(sessionId, seconds) {
  if (!sessionId) throw new Error("usage: attach <sessionId> [--seconds 30]");
  await stream("AttachSession", { sessionId, clientInstanceId: CLIENT_ID }, (e) => {
    const kind = Object.keys(e).filter((k) => !["eventId", "historyRevision", "saved", "keepalive"].includes(k)).join(",") || "meta";
    const text = e.interactionUpdate?.userMessageAppended?.userMessage?.text ?? "";
    const settled = e.turnSettled;
    console.log(`${e.eventId ?? "?"}  ${kind}  ${e.turnStarted?.turnId ?? settled?.turnId ?? ""}  ${settled?.outcome ?? ""}  ${settled?.detail ?? text}`);
  }, seconds * 1000);
}

async function sessionModel(sessionId) {
  const r = await unary("ListSessions", { limit: 50, allWorkspaces: true });
  if (r.status !== 200) return undefined;
  return (r.body.sessions ?? []).find((s) => s.sessionId === sessionId)?.requestedModel;
}

async function send(sessionId, text) {
  if (!sessionId || !text) throw new Error('usage: send <sessionId> "text"');
  // A clientInstanceId with no auth slot fails the turn: "The account that owns this agent signed out".
  // Omit it so the daemon uses its active auth. Pass the session model so the turn does not fall back.
  const requestedModel = await sessionModel(sessionId);
  const r = await unary("SendMessage", { sessionId, text, messageId: crypto.randomUUID(), ...(requestedModel ? { requestedModel } : {}) });
  if (r.status !== 200) throw new Error(`SendMessage HTTP ${r.status}: ${JSON.stringify(r.body)}`);
  console.log(`ACCEPTED session=${sessionId} turn=${r.body.turnId} deliveredAs=${r.body.deliveredAs ?? ""}`);
  console.log("HTTP 200 is acceptance. Confirm the turn with: attach <sessionId>");
  return r.body;
}

async function interrupt(sessionId, turnId, reason) {
  const r = await unary("InterruptTurn", { sessionId, turnId, ...(reason ? { reason } : {}) });
  if (r.status !== 200) throw new Error(`InterruptTurn HTTP ${r.status}: ${JSON.stringify(r.body)}`);
  console.log(`interrupt requested: ${JSON.stringify(r.body)}`);
}

async function drill() {
  const i = await info();
  console.log(`PASS  daemon answers  pid=${i.processPid}  version=${i.daemonVersion}  schema=${i.apiSchemaRevision}  running=${i.runningSessionCount}`);
  const list = await sessions();
  console.log(`${list.length ? "PASS" : "FAIL"}  sessions listed  ${list.length}`);
  let events = 0;
  await watch(5, () => { events++; });
  console.log(`PASS  WatchTurns stream open for 5 s  events=${events}`);
  const ok = list.length > 0;
  console.log(ok ? "\nRESULT: PASS" : "\nRESULT: FAIL");
  return ok;
}

console.error(`daemon socket: ${PIPE}`);
try {
  let ok = true;
  if (cmd === "info") { const i = await info(); const { capabilities, buildIdentity, ...rest } = i; console.log(JSON.stringify(rest, null, 1)); console.log(`capabilities: ${(capabilities ?? []).length}`); }
  else if (cmd === "sessions") printSessions(await sessions());
  else if (cmd === "watch") await watch(Number(opt("--seconds", 30)));
  else if (cmd === "send") await send(positional[1], positional.slice(2).join(" "));
  else if (cmd === "attach") await attach(positional[1], Number(opt("--seconds", 30)));
  else if (cmd === "interrupt") await interrupt(positional[1], positional[2], positional.slice(3).join(" ") || undefined);
  else if (cmd === "drill") ok = await drill();
  else throw new Error(`unknown command ${cmd}; use info | sessions | watch | attach | send | interrupt | drill`);
  process.exitCode = ok ? 0 : 1;
} catch (e) { console.error("ERROR " + e.message); process.exitCode = 1; }
