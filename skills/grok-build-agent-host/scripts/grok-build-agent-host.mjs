#!/usr/bin/env node
// grok-build-agent-host: talk to the Grok Build agent host daemon from any local process.
// The daemon owns every agent session and listens on a local socket (Windows named pipe, Linux unix socket).
// Protocol: Connect (https://connectrpc.com) over HTTP/2 cleartext (h2c), service agent.v1.AgentHostService, JSON.
// Node >= 22, no dependencies.
//
//   node grok-build-agent-host.mjs info                         daemon version, pid, schema revision, running sessions
//   node grok-build-agent-host.mjs sessions [--all] [--limit N] list sessions (default: active only; --all includes idle)
//   node grok-build-agent-host.mjs watch [--seconds 30]         stream turn started/settled events for all sessions
//   node grok-build-agent-host.mjs send <sessionId> "text"      SendMessage; prints turnId. HTTP 200 is acceptance
//   node grok-build-agent-host.mjs ask <sessionId> "text" [--seconds 120]  send, then wait for the reply out of process
//   node grok-build-agent-host.mjs reply <sessionId>            last assistant text from the transcript or AttachSession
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
import { fileURLToPath } from "node:url";

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--pipe", "--limit", "--seconds"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "info";
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const SERVICE = "/agent.v1.AgentHostService/";
const SCHEMA_REVISION = "1";
const CLIENT_ID = `grok-build-agent-host-skill-${process.pid}`;
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

function loadCatalog() {
  const candidates = [
    path.join(SCRIPT_DIR, "..", "..", "grok-build-cdp", "patches", "catalog.json"),
    path.join(SCRIPT_DIR, "..", "..", "..", "patches", "catalog.json"),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  return found ? JSON.parse(fs.readFileSync(found, "utf8")) : null;
}
const CATALOG = loadCatalog();

function discoverPipe() {
  const forced = opt("--pipe");
  if (forced) return forced;
  if (process.platform === "win32") {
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

function installedVersion() {
  const pkg = process.platform === "win32"
    ? path.join(process.env.LOCALAPPDATA ?? "", "Programs", "cursor", "resources", "app", "package.json")
    : "/usr/share/cursor/resources/app/package.json";
  try { return JSON.parse(fs.readFileSync(pkg, "utf8")).version; } catch { return CATALOG?.latest?.version ?? ""; }
}

function h2() {
  const client = http2.connect("http://localhost", { createConnection: () => net.connect(PIPE) });
  client.on("error", (e) => { console.error(`connection to ${PIPE} failed: ${e.code || e.message}`); process.exit(1); });
  return client;
}

// Outside SendMessage must not stamp glass identity headers. On 3.35.4 those headers
// made the turn fail signed-out / outdated-client. The daemon's own identity is used
// when the caller sends no client-type headers and omits clientInstanceId.
function callerHeaders() {
  return {};
}

let CACHED_INFO = null;
async function daemonInfo() {
  if (CACHED_INFO) return CACHED_INFO;
  const r = await unaryRaw("GetDaemonInfo", { expectedApiSchemaRevision: SCHEMA_REVISION, desiredLocalLoopEnabled: true, allowNewerSchema: true }, {
    "x-agent-host-caller-client-type": "glass",
    "x-agent-host-caller-client-version": installedVersion(),
  });
  if (r.status !== 200) throw new Error(`GetDaemonInfo HTTP ${r.status}: ${JSON.stringify(r.body)}`);
  CACHED_INFO = r.body;
  return CACHED_INFO;
}

function unaryRaw(method, message, headers) {
  return new Promise((resolve, reject) => {
    const client = h2();
    const req = client.request({ ":method": "POST", ":path": SERVICE + method, "content-type": "application/json", "connect-protocol-version": "1", ...headers });
    let status, data = "";
    req.on("response", (h) => { status = h[":status"]; });
    req.on("data", (d) => { data += d; });
    req.on("end", () => { client.close(); let body; try { body = JSON.parse(data); } catch { body = data; } resolve({ status, body }); });
    req.on("error", reject);
    req.setTimeout(15000, () => { req.close(); client.close(); reject(new Error(`${method} timed out`)); });
    req.end(JSON.stringify(message));
  });
}

async function unary(method, message) {
  const info = method === "GetDaemonInfo" ? null : await daemonInfo();
  return unaryRaw(method, message, callerHeaders());
}

function stream(method, message, onEvent, ms) {
  let close = () => {};
  let pendingClose = false;
  const done = daemonInfo().then(() => new Promise((resolve, reject) => {
    const client = h2();
    const req = client.request({ ":method": "POST", ":path": SERVICE + method, "content-type": "application/connect+json", "connect-protocol-version": "1", ...callerHeaders() });
    let buf = Buffer.alloc(0);
    let finished = false;
    let timer;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try { req.close(); } catch {}
      try { client.close(); } catch {}
      resolve();
    };
    close = finish;
    if (pendingClose) { finish(); return; }
    req.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 5 && buf.length >= 5 + buf.readUInt32BE(1)) {
        const flags = buf[0], len = buf.readUInt32BE(1);
        const payload = buf.subarray(5, 5 + len).toString("utf8");
        buf = buf.subarray(5 + len);
        if (flags & 0x02) { const end = JSON.parse(payload || "{}"); if (end.error) reject(new Error(end.error.message)); }
        else if (onEvent(JSON.parse(payload)) === true) finish();
      }
    });
    req.on("error", reject);
    req.on("end", () => finish());
    timer = setTimeout(finish, ms);
    const body = Buffer.from(JSON.stringify(message));
    const frame = Buffer.alloc(5 + body.length);
    frame.writeUInt32BE(body.length, 1);
    body.copy(frame, 5);
    req.end(frame);
  }));
  done.close = () => { pendingClose = true; close(); };
  return done;
}

async function info() {
  return daemonInfo();
}

async function sessions() {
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

function eventText(e) {
  const iu = e.interactionUpdate;
  if (!iu) return "";
  if (iu.textDelta?.text) return iu.textDelta.text;
  if (iu.userMessageAppended?.userMessage?.text) return iu.userMessageAppended.userMessage.text;
  return "";
}

function attach(sessionId, seconds, onEvent) {
  if (!sessionId) throw new Error("usage: attach <sessionId> [--seconds 30]");
  return stream("AttachSession", { sessionId, clientInstanceId: CLIENT_ID }, onEvent ?? ((e) => {
    const kind = Object.keys(e).filter((k) => !["eventId", "historyRevision", "saved", "keepalive"].includes(k)).join(",") || "meta";
    const settled = e.turnSettled;
    console.log(`${e.eventId ?? "?"}  ${kind}  ${e.turnStarted?.turnId ?? settled?.turnId ?? ""}  ${settled?.outcome ?? ""}  ${settled?.detail ?? eventText(e)}`);
  }), seconds * 1000);
}

async function sessionRow(sessionId) {
  const r = await unary("ListSessions", { limit: 50, allWorkspaces: true });
  if (r.status !== 200) return undefined;
  return (r.body.sessions ?? []).find((s) => s.sessionId === sessionId);
}

function transcriptPath(sessionId) {
  const roots = [
    path.join(os.homedir(), ".grok", "agent-host-daemon", "projects"),
    path.join(os.homedir(), ".cursor", "agent-host-daemon", "projects"),
  ];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    for (const proj of fs.readdirSync(root)) {
      const f = path.join(root, proj, "agent-transcripts", sessionId, `${sessionId}.jsonl`);
      if (fs.existsSync(f)) return f;
    }
  }
  return null;
}

function lastAssistantFromJsonl(sessionId) {
  const f = transcriptPath(sessionId);
  if (!f) return null;
  const lines = fs.readFileSync(f, "utf8").trim().split(/\r?\n/).filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const row = JSON.parse(lines[i]);
    if (row.role !== "assistant") continue;
    const text = (row.message?.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("");
    if (text) return { source: f, text };
  }
  return { source: f, text: "" };
}

async function collectTurn(sessionId, turnId, seconds, beforeReply = "") {
  let live = "";
  let started = !turnId;
  let settled = null;
  const attached = attach(sessionId, seconds, (e) => {
    if (e.turnStarted && (!turnId || e.turnStarted.turnId === turnId)) started = true;
    if (started && e.interactionUpdate?.textDelta?.text) live += e.interactionUpdate.textDelta.text;
    if (e.turnSettled && (!turnId || e.turnSettled.turnId === turnId)) {
      settled = e.turnSettled;
      return true;
    }
  });
  const until = Date.now() + seconds * 1000;
  let reply = "";
  while (Date.now() < until) {
    const jsonl = lastAssistantFromJsonl(sessionId);
    if (jsonl?.text && jsonl.text !== beforeReply) {
      reply = jsonl.text;
      settled = settled ?? { turnId, outcome: "AGENT_HOST_TURN_OUTCOME_COMPLETED" };
      break;
    }
    if (settled && settled.outcome && settled.outcome !== "AGENT_HOST_TURN_OUTCOME_COMPLETED") break;
    if (settled?.outcome === "AGENT_HOST_TURN_OUTCOME_COMPLETED" && live) {
      reply = live;
      break;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  attached.close();
  await Promise.race([attached, new Promise((r) => setTimeout(r, 500))]);
  if (!reply) reply = live || lastAssistantFromJsonl(sessionId)?.text || "";
  if (reply === beforeReply) reply = "";
  return { reply, settled };
}

async function sessionModel(sessionId) {
  const row = await sessionRow(sessionId);
  if (row?.requestedModel?.modelId) return row.requestedModel;
  if (row?.modelId) return { modelId: row.modelId };
  const listed = await unary("ListSessions", { limit: 50, allWorkspaces: true });
  const withModel = (listed.body.sessions ?? []).find((s) => s.requestedModel?.modelId || s.modelId);
  if (withModel?.requestedModel?.modelId) return withModel.requestedModel;
  if (withModel?.modelId) return { modelId: withModel.modelId };
  const models = await unary("ListModels", {});
  const grok = (models.body.models ?? []).find((m) => m.modelId === "grok-4.7" || m.id === "grok-4.7");
  if (grok) return { modelId: "grok-4.7" };
  return models.body.defaultModelId ? { modelId: models.body.defaultModelId } : undefined;
}

async function send(sessionId, text) {
  if (!sessionId || !text) throw new Error('usage: send <sessionId> "text"');
  const requestedModel = await sessionModel(sessionId);
  const r = await unary("SendMessage", {
    sessionId, text, messageId: crypto.randomUUID(),
    ...(requestedModel ? { requestedModel, modelId: requestedModel.modelId } : {}),
  });
  if (r.status !== 200) throw new Error(`SendMessage HTTP ${r.status}: ${JSON.stringify(r.body)}`);
  console.log(`ACCEPTED session=${sessionId} turn=${r.body.turnId} deliveredAs=${r.body.deliveredAs ?? ""} model=${requestedModel?.modelId ?? ""}`);
  return r.body;
}

async function reply(sessionId) {
  if (!sessionId) throw new Error("usage: reply <sessionId>");
  const jsonl = lastAssistantFromJsonl(sessionId);
  if (jsonl?.text) {
    console.log(`source=jsonl ${jsonl.source}`);
    console.log(jsonl.text);
    return true;
  }
  const collected = await collectTurn(sessionId, null, Number(opt("--seconds", 8)));
  if (collected.reply) {
    console.log("source=attach");
    console.log(collected.reply);
    return true;
  }
  if (jsonl) {
    console.log(`source=jsonl ${jsonl.source}`);
    console.log(jsonl.text);
    return jsonl.text.length > 0;
  }
  throw new Error("no assistant reply found in the transcript or AttachSession replay");
}

async function ask(sessionId, text) {
  const before = lastAssistantFromJsonl(sessionId)?.text ?? "";
  const accepted = await send(sessionId, text);
  const seconds = Number(opt("--seconds", 120));
  const collected = await collectTurn(sessionId, accepted.turnId, seconds, before);
  const outcome = collected.settled?.outcome ?? "timeout";
  console.log(`SETTLED ${outcome} ${collected.settled?.detail ?? ""}`.trim());
  if (collected.settled?.outcome === "AGENT_HOST_TURN_OUTCOME_COMPLETED") {
    if (!collected.reply) {
      const jsonl = lastAssistantFromJsonl(sessionId);
      if (jsonl?.text) collected.reply = jsonl.text;
    }
    if (collected.reply) {
      console.log("REPLY:");
      console.log(collected.reply);
    }
  }
  const ok = collected.settled?.outcome === "AGENT_HOST_TURN_OUTCOME_COMPLETED" && !!(collected.reply);
  if (!ok) throw new Error(`turn did not complete with a reply (${outcome})`);
  return true;
}

async function interrupt(sessionId, turnId, reason) {
  const r = await unary("InterruptTurn", { sessionId, turnId, ...(reason ? { reason } : {}) });
  if (r.status !== 200) throw new Error(`InterruptTurn HTTP ${r.status}: ${JSON.stringify(r.body)}`);
  console.log(`interrupt requested: ${JSON.stringify(r.body)}`);
}

async function drill() {
  const i = await info();
  console.log(`PASS  daemon answers  pid=${i.processPid}  version=${i.daemonVersion}  schema=${i.apiSchemaRevision}  running=${i.runningSessionCount}  client=${i.clientType}/${i.clientVersion}`);
  const list = await sessions();
  console.log(`${list.length ? "PASS" : "FAIL"}  sessions listed  ${list.length}`);
  let events = 0;
  await watch(5, () => { events++; });
  console.log(`PASS  WatchTurns stream open for 5 s  events=${events}`);
  const scratch = "4964f0be-7eed-484d-98a3-cc85f4947a23";
  const jsonl = lastAssistantFromJsonl(scratch);
  if (jsonl?.text) console.log(`PASS  reply readable out of process  ${jsonl.text}`);
  else console.log("note: scratch transcript reply not found; skip reply check");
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
  else if (cmd === "ask") ok = await ask(positional[1], positional.slice(2).join(" "));
  else if (cmd === "reply") ok = await reply(positional[1]);
  else if (cmd === "attach") await attach(positional[1], Number(opt("--seconds", 30)));
  else if (cmd === "interrupt") await interrupt(positional[1], positional[2], positional.slice(3).join(" ") || undefined);
  else if (cmd === "drill") ok = await drill();
  else throw new Error(`unknown command ${cmd}; use info | sessions | watch | attach | send | ask | reply | interrupt | drill`);
  process.exitCode = ok ? 0 : 1;
} catch (e) { console.error("ERROR " + e.message); process.exitCode = 1; }
