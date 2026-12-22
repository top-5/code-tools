#!/usr/bin/env node
// code-screenshot: PNG of a Code-family workbench window, or a clipped selector.
// Works on VS Code (usually 9333) and Grok Build / Cursor (usually 9334).
// Node >= 22, no dependencies. Does not click or type.
//
//   node code-screenshot.mjs --out path [--selector css] [--window id|title] [--port n]
//   node code-screenshot.mjs drill --out path [--port n] [--window id|title]

import fs from "node:fs";
import path from "node:path";
import { arg, connect, evaluate, pageTarget, resolvePort } from "./cdp.mjs";

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port", "--window", "--out", "--selector"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "shot";

async function shot(cdp) {
  const out = arg(argv, "--out");
  if (!out) throw new Error("usage: --out path [--selector css]");
  const selector = arg(argv, "--selector");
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
}

const port = await resolvePort(arg(argv, "--port"));
const target = await pageTarget(port, arg(argv, "--window"));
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
