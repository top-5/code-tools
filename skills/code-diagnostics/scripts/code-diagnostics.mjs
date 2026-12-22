#!/usr/bin/env node
// code-diagnostics: CDP performance, memory, process types, and renderer extras.
// Read-only. Does not take a heap snapshot or print command lines.
// Works on VS Code and Grok Build / Cursor. Node >= 22, no dependencies.
//
//   node code-diagnostics.mjs [--port n] [--window id|title]
//   node code-diagnostics.mjs drill [--port n] [--window id|title]

import { arg, connect, pageTarget, resolvePort, tryCall } from "./cdp.mjs";

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port", "--window"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "diagnostics";

const port = await resolvePort(arg(argv, "--port"));
const version = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(4000) })).json();
const page = await pageTarget(port, arg(argv, "--window"));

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
    port,
    page: { id: page.id, title: page.title },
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
