#!/usr/bin/env node
// vscode-cdp: check or document CDP for stock VS Code. No patch. Node >= 22.
//
//   node vscode-cdp.mjs status [--port 9333]
//   node vscode-cdp.mjs drill [--port 9333]

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "status";
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const PORT = Number(opt("--port", 9333));

async function status() {
  const version = await (await fetch(`http://127.0.0.1:${PORT}/json/version`, { signal: AbortSignal.timeout(4000) })).json();
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(4000) })).json();
  const pages = list.filter((t) => t.type === "page" && /workbench\.html/.test(t.url || ""));
  const ua = version["User-Agent"] || "";
  return {
    port: PORT,
    browser: version.Browser,
    userAgent: ua,
    looksLikeVsCode: /Code\//.test(ua) && !/Cursor\//.test(ua),
    workbenchPages: pages.map((p) => ({ id: p.id, title: p.title })),
    targetCounts: list.reduce((acc, t) => { acc[t.type] = (acc[t.type] || 0) + 1; return acc; }, {}),
  };
}

let ok = false;
try {
  if (cmd === "status" || cmd === "drill") {
    const report = await status();
    console.log(JSON.stringify(report, null, 2));
    if (cmd === "drill") {
      if (!report.looksLikeVsCode) throw new Error(`port ${PORT} is not a VS Code CDP endpoint`);
      if (!report.workbenchPages.length) throw new Error("no VS Code workbench page");
      console.log("RESULT: PASS");
    }
    ok = true;
  } else throw new Error(`unknown command ${cmd}; use status | drill`);
} catch (e) {
  console.error("ERROR " + e.message);
}
process.exit(ok ? 0 : 1);
