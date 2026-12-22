#!/usr/bin/env node
// code-network: record renderer HTTP over CDP Network. Hosts and paths only.
// Never prints headers, cookies, query strings, or bodies.
// Works on VS Code and Grok Build / Cursor. Node >= 22, no dependencies.
//
//   node code-network.mjs listen [--seconds 3] [--window id|title] [--port n]
//   node code-network.mjs resources
//   node code-network.mjs drill

import { arg, connect, evaluate, pageTarget, resolvePort } from "./cdp.mjs";

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port", "--window", "--seconds"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "listen";
const SECONDS = Number(arg(argv, "--seconds", 3));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function redact(u) {
  try {
    const x = new URL(u);
    return { scheme: x.protocol.replace(":", ""), host: x.host, path: x.pathname };
  } catch {
    return { scheme: "", host: "", path: String(u).split("?")[0] };
  }
}

async function resources(cdp) {
  return evaluate(cdp, `(() => {
    const hosts = {};
    const initiators = {};
    const rows = [];
    for (const e of performance.getEntriesByType("resource")) {
      let host = "", path = "";
      try { const u = new URL(e.name); host = u.host; path = u.pathname; } catch { path = String(e.name).split("?")[0]; }
      hosts[host || "(other)"] = (hosts[host || "(other)"] || 0) + 1;
      initiators[e.initiatorType] = (initiators[e.initiatorType] || 0) + 1;
      rows.push({ host, path, initiator: e.initiatorType });
    }
    return { count: rows.length, hosts, initiators, sample: rows.slice(-20) };
  })()`);
}

async function listen(cdp) {
  await cdp.call("Network.enable");
  await sleep(Math.max(0.5, SECONDS) * 1000);
  const requests = cdp.events
    .filter((e) => e.method === "Network.requestWillBeSent")
    .map((e) => ({ method: e.params?.request?.method, type: e.params?.type, ...redact(e.params?.request?.url || "") }));
  const responses = cdp.events
    .filter((e) => e.method === "Network.responseReceived")
    .map((e) => ({ status: e.params?.response?.status, mime: e.params?.response?.mimeType, type: e.params?.type, ...redact(e.params?.response?.url || "") }));
  const websockets = cdp.events.filter((e) => String(e.method || "").startsWith("Network.webSocket")).length;
  await cdp.call("Network.disable");
  return { seconds: SECONDS, requestCount: requests.length, requests, responses, websocketEvents: websockets };
}

const port = await resolvePort(arg(argv, "--port"));
const target = await pageTarget(port, arg(argv, "--window"));
const cdp = await connect(target.webSocketDebuggerUrl);
let ok = false;
try {
  await cdp.call("Runtime.enable");
  if (cmd === "resources") {
    console.log(JSON.stringify(await resources(cdp), null, 2));
    ok = true;
  } else if (cmd === "listen") {
    console.log(JSON.stringify(await listen(cdp), null, 2));
    ok = true;
  } else if (cmd === "drill") {
    const res = await resources(cdp);
    const net = await listen(cdp);
    console.log(JSON.stringify({ port, page: target.title, resources: { count: res.count, hosts: res.hosts, initiators: res.initiators }, listen: net }, null, 2));
    console.log("RESULT: PASS (hosts/paths only; no bodies)");
    ok = true;
  } else throw new Error(`unknown command ${cmd}; use listen | resources | drill`);
} catch (e) {
  try { await cdp.call("Network.disable"); } catch { /* already off */ }
  console.error("ERROR " + e.message);
} finally {
  await cdp.close();
}
process.exit(ok ? 0 : 1);
