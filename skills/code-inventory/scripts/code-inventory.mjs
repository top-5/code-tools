#!/usr/bin/env node
// code-inventory: list CDP version, targets, protocol domains, and page schema.
// Read-only. Works on VS Code and Grok Build / Cursor. Node >= 22, no dependencies.
//
//   node code-inventory.mjs [--port n] [--window id|title]
//   node code-inventory.mjs drill [--port n] [--window id|title]

import { arg, connect, pageTarget, resolvePort, tryCall } from "./cdp.mjs";

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port", "--window"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "inventory";

const port = await resolvePort(arg(argv, "--port"));
const version = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(4000) })).json();
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(4000) })).json();
const protocol = await (await fetch(`http://127.0.0.1:${port}/json/protocol`, { signal: AbortSignal.timeout(4000) })).json();
const page = await pageTarget(port, arg(argv, "--window"));

const pageCdp = await connect(page.webSocketDebuggerUrl);
const browserCdp = version.webSocketDebuggerUrl ? await connect(version.webSocketDebuggerUrl) : null;
let ok = false;
try {
  const pageSchema = await tryCall(pageCdp, "Schema.getDomains");
  const extensions = await tryCall(pageCdp, "Extensions.getExtensions");
  const browserNetwork = browserCdp ? await tryCall(browserCdp, "Network.enable") : { ok: false, error: "no browser websocket" };
  if (browserNetwork.ok) await tryCall(browserCdp, "Network.disable");
  const report = {
    port,
    browser: version.Browser,
    protocolVersion: version["Protocol-Version"],
    userAgent: version["User-Agent"],
    page: { id: page.id, title: page.title },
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
