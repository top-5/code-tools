#!/usr/bin/env node
// grok-build-network: record renderer HTTP over CDP Network. Hosts and paths only.
// Never prints headers, cookies, query strings, or bodies.
// Needs CDP on 127.0.0.1:9334. Node >= 22, no dependencies.
//
//   node grok-build-network.mjs listen [--seconds 3] [--window id|title] [--port 9334]
//   node grok-build-network.mjs resources
//   node grok-build-network.mjs drill

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port", "--window", "--seconds"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "listen";
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const PORT = Number(opt("--port", 9334));
const SECONDS = Number(opt("--seconds", 3));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const UI = {
  windowUrl: "^(cursor|vscode)-file://renderer/|workbench\\.html",
};

function redact(u) {
  try {
    const x = new URL(u);
    return { scheme: x.protocol.replace(":", ""), host: x.host, path: x.pathname };
  } catch {
    return { scheme: "", host: "", path: String(u).split("?")[0] };
  }
}

async function listPages() {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(4000) })).json();
  return list.filter((t) => t.type === "page" && new RegExp(UI.windowUrl).test(t.url));
}

async function pageTarget() {
  const pages = await listPages();
  if (!pages.length) throw new Error(`no Grok Build window on CDP port ${PORT}; run the grok-build-cdp skill first`);
  const want = opt("--window");
  if (!want) return pages.find((p) => /Grok Build/i.test(p.title || "")) ?? pages[0];
  const hit = pages.find((p) => p.id === want || (p.title || "").includes(want) || (p.url || "").includes(want));
  if (!hit) throw new Error(`no CDP window matching ${want}`);
  return hit;
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let id = 0; const pending = new Map();
    const events = [];
    ws.onopen = () => resolve({
      events,
      call(method, params = {}) {
        return new Promise((res, rej) => {
          const i = ++id; pending.set(i, { res, rej });
          ws.send(JSON.stringify({ id: i, method, params }));
          setTimeout(() => { if (pending.delete(i)) rej(new Error(`${method} timed out`)); }, 10000);
        });
      },
      close: () => new Promise((r) => {
        if (ws.readyState === WebSocket.CLOSED) return r();
        ws.addEventListener("close", () => r(), { once: true });
        try { ws.close(); } catch { r(); }
      }),
    });
    ws.onerror = () => reject(new Error("CDP WebSocket error"));
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.method) events.push(d);
      const p = d.id && pending.get(d.id);
      if (!p) return;
      pending.delete(d.id);
      d.error ? p.rej(new Error(d.error.message)) : p.res(d.result);
    };
  });
}

async function evaluate(cdp, expression) {
  const r = await cdp.call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception?.description ?? ""));
  return r.result.value;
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

const target = await pageTarget();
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
    console.log(JSON.stringify({ resources: { count: res.count, hosts: res.hosts, initiators: res.initiators }, listen: net }, null, 2));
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
