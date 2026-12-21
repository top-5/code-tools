#!/usr/bin/env node
// grok-build-cdp-inventory: list CDP version, targets, protocol domains, and page schema.
// Read-only. Needs CDP on 127.0.0.1:9334. Node >= 22, no dependencies.
//
//   node grok-build-cdp-inventory.mjs [--port 9334]
//   node grok-build-cdp-inventory.mjs drill

const argv = process.argv.slice(2);
const cmd = argv.find((a) => !a.startsWith("--")) ?? "inventory";
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const PORT = Number(opt("--port", 9334));

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let id = 0; const pending = new Map();
    ws.onopen = () => resolve({
      call(method, params = {}) {
        return new Promise((res, rej) => {
          const i = ++id; pending.set(i, { res, rej });
          ws.send(JSON.stringify({ id: i, method, params }));
          setTimeout(() => { if (pending.delete(i)) rej(new Error(`${method} timed out`)); }, 8000);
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
      const p = d.id && pending.get(d.id);
      if (!p) return;
      pending.delete(d.id);
      d.error ? p.rej(new Error(d.error.message)) : p.res(d.result);
    };
  });
}

async function tryCall(cdp, method, params) {
  try { return { ok: true, result: await cdp.call(method, params) }; }
  catch (e) { return { ok: false, error: e.message }; }
}

const version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(4000) })).json();
const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(4000) })).json();
const protocol = await (await fetch(`http://127.0.0.1:${PORT}/json/protocol`, { signal: AbortSignal.timeout(4000) })).json();
const page = list.find((t) => t.type === "page" && /Grok Build/i.test(t.title || "")) ?? list.find((t) => t.type === "page");
if (!page) throw new Error(`no page target on CDP port ${PORT}`);

const pageCdp = await connect(page.webSocketDebuggerUrl);
const browserCdp = version.webSocketDebuggerUrl ? await connect(version.webSocketDebuggerUrl) : null;
let ok = false;
try {
  const pageSchema = await tryCall(pageCdp, "Schema.getDomains");
  const extensions = await tryCall(pageCdp, "Extensions.getExtensions");
  const browserNetwork = browserCdp ? await tryCall(browserCdp, "Network.enable") : { ok: false, error: "no browser websocket" };
  if (browserNetwork.ok) await tryCall(browserCdp, "Network.disable");
  const report = {
    browser: version.Browser,
    protocolVersion: version["Protocol-Version"],
    userAgent: version["User-Agent"],
    targets: list.map((t) => ({ id: t.id, type: t.type, title: t.title, url: t.url })),
    protocolDomainCount: (protocol.domains || []).length,
    protocolDomains: (protocol.domains || []).map((d) => d.domain),
    pageSchemaDomains: (pageSchema.result?.domains || []).map((d) => d.name),
    extensionsGetExtensions: { ok: extensions.ok, error: extensions.error ?? null },
    browserNetworkEnable: { ok: browserNetwork.ok, error: browserNetwork.error ?? null },
  };
  console.log(JSON.stringify(report, null, 2));
  if (cmd === "drill") {
    if (!report.pageSchemaDomains.includes("Runtime") || !report.pageSchemaDomains.includes("Input")) {
      throw new Error("page schema missing Runtime or Input");
    }
    console.log("RESULT: PASS");
  } else if (cmd !== "inventory") {
    throw new Error(`unknown command ${cmd}; use inventory | drill`);
  }
  ok = true;
} catch (e) {
  console.error("ERROR " + e.message);
} finally {
  await pageCdp.close();
  if (browserCdp) await browserCdp.close();
}
process.exit(ok ? 0 : 1);
