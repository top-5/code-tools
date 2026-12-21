#!/usr/bin/env node
// grok-build-screenshot: PNG of the Grok Build window, or a clipped selector.
// Needs CDP on 127.0.0.1:9334. Node >= 22, no dependencies. Does not click or type.
//
//   node grok-build-screenshot.mjs --out path [--window id|title] [--selector css] [--port 9334]
//   node grok-build-screenshot.mjs drill --out path

import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port", "--window", "--out", "--selector"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "shot";
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const PORT = Number(opt("--port", 9334));

const UI = {
  windowUrl: "^(cursor|vscode)-file://renderer/|workbench\\.html",
};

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
    ws.onopen = () => resolve({
      call(method, params = {}) {
        return new Promise((res, rej) => {
          const i = ++id; pending.set(i, { res, rej });
          ws.send(JSON.stringify({ id: i, method, params }));
          setTimeout(() => { if (pending.delete(i)) rej(new Error(`${method} timed out`)); }, 15000);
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

async function evaluate(cdp, expression) {
  const r = await cdp.call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception?.description ?? ""));
  return r.result.value;
}

async function shot(cdp) {
  const out = opt("--out");
  if (!out) throw new Error("usage: --out path [--selector css]");
  const selector = opt("--selector");
  let clip;
  if (selector) {
    const box = await evaluate(cdp, `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    if (!box) throw new Error(`selector not found: ${selector}`);
    clip = { x: Math.max(0, box.x), y: Math.max(0, box.y), width: Math.max(1, box.w), height: Math.max(1, box.h), scale: 1 };
  }
  const params = { format: "png", fromSurface: true };
  if (clip) params.clip = clip;
  const png = await cdp.call("Page.captureScreenshot", params);
  const abs = path.resolve(out);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, Buffer.from(png.data, "base64"));
  console.log(`SHOT ${abs}${clip ? " clip=" + JSON.stringify(clip) : ""}`);
  return abs;
}

const target = await pageTarget();
const cdp = await connect(target.webSocketDebuggerUrl);
let ok = false;
try {
  await cdp.call("Runtime.enable");
  await cdp.call("Page.enable");
  if (cmd === "shot" || cmd === "drill" || cmd === "screenshot") {
    await shot(cdp);
    ok = true;
  } else throw new Error(`unknown command ${cmd}; use --out path [--selector css] or drill --out path`);
} catch (e) {
  console.error("ERROR " + e.message);
} finally {
  await cdp.close();
}
process.exit(ok ? 0 : 1);
