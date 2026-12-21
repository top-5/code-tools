#!/usr/bin/env node
// grok-build-diagnostics: CDP performance, memory, process types, and renderer extras.
// Read-only. Does not take a heap snapshot or print command lines.
// Needs CDP on 127.0.0.1:9334. Node >= 22, no dependencies.
//
//   node grok-build-diagnostics.mjs [--port 9334]
//   node grok-build-diagnostics.mjs drill

const argv = process.argv.slice(2);
const cmd = argv.find((a) => !a.startsWith("--")) ?? "diagnostics";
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
          setTimeout(() => { if (pending.delete(i)) rej(new Error(`${method} timed out`)); }, 10000);
        });
      },
      close: () => new Promise((r) => {
        if (ws.readyState === WebSocket.CLOSED) return r();
        ws.addEventListener("close", () => r(), { once: true });
        if (ws.readyState === WebSocket.CLOSING) return;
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
const page = list.find((t) => t.type === "page" && /Grok Build/i.test(t.title || ""));
if (!page) throw new Error(`no Grok Build window on CDP port ${PORT}`);

const pageCdp = await connect(page.webSocketDebuggerUrl);
const browserCdp = await connect(version.webSocketDebuggerUrl);
let ok = false;
try {
  await pageCdp.call("Runtime.enable");
  await tryCall(pageCdp, "Performance.enable");
  const metrics = await tryCall(pageCdp, "Performance.getMetrics");
  const dom = await tryCall(pageCdp, "Memory.getDOMCounters");
  const heap = await tryCall(pageCdp, "Runtime.getHeapUsage");
  const isolate = await tryCall(pageCdp, "Runtime.getIsolateId");
  const tracing = await tryCall(pageCdp, "Tracing.getCategories");
  const processes = await tryCall(browserCdp, "SystemInfo.getProcessInfo");
  const sys = await tryCall(browserCdp, "SystemInfo.getInfo");
  const extras = await pageCdp.call("Runtime.evaluate", {
    expression: `({
      vscode: typeof vscode,
      monaco: typeof monaco,
      require: typeof require,
      process: typeof process,
      electron: typeof electron,
      MonacoEnvironment: typeof MonacoEnvironment,
      vscodeWindowId: typeof vscodeWindowId,
      moltenProcessMemory: typeof moltenProcessMemory,
      performanceMemory: Boolean(performance.memory),
    })`,
    returnByValue: true,
  });
  const report = {
    browser: version.Browser,
    metrics: metrics.ok ? Object.fromEntries((metrics.result.metrics || []).map((m) => [m.name, m.value])) : { error: metrics.error },
    dom: dom.ok ? dom.result : { error: dom.error },
    heap: heap.ok ? heap.result : { error: heap.error },
    isolateId: isolate.ok ? isolate.result.id : isolate.error,
    tracingCategories: tracing.ok ? (tracing.result.categories || []).length : tracing.error,
    processes: processes.ok ? (processes.result.processInfo || []).map((p) => ({ id: p.id, type: p.type })) : { error: processes.error },
    gpu: sys.ok ? (sys.result.gpu?.devices || []).map((d) => d.deviceString || d.vendorString) : sys.error,
    extras: extras.result.value,
  };
  console.log(JSON.stringify(report, null, 2));
  if (cmd === "drill") {
    if (!metrics.ok || !dom.ok) throw new Error("Performance or Memory diagnostics failed");
    console.log("RESULT: PASS");
  } else if (cmd !== "diagnostics") {
    throw new Error(`unknown command ${cmd}; use diagnostics | drill`);
  }
  ok = true;
} catch (e) {
  console.error("ERROR " + e.message);
} finally {
  await tryCall(pageCdp, "Performance.disable");
  await pageCdp.close();
  await browserCdp.close();
}
await new Promise((r) => setTimeout(r, 50));
process.exit(ok ? 0 : 1);
