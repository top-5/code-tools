#!/usr/bin/env node
// grok-build-record: periodic JPEG screenshots, optional ffmpeg MP4.
// Needs CDP on 127.0.0.1:9334. Node >= 22. ffmpeg is optional for mp4.
// Does not click or type.
//
//   node grok-build-record.mjs drill --out dir
//   node grok-build-record.mjs shots --out dir [--seconds 2] [--fps 2] [--quality 40]
//   node grok-build-record.mjs mp4 --out dir [--seconds 2] [--fps 2]

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port", "--window", "--out", "--seconds", "--fps", "--quality"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "drill";
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const PORT = Number(opt("--port", 9334));
const SECONDS = Number(opt("--seconds", 2));
const FPS = Number(opt("--fps", 2));
const QUALITY = Number(opt("--quality", 40));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const UI = { windowUrl: "^(cursor|vscode)-file://renderer/|workbench\\.html" };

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

async function shots(cdp, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const interval = Math.max(100, Math.round(1000 / Math.max(0.5, FPS)));
  const frames = [];
  const t0 = Date.now();
  let i = 0;
  while (Date.now() - t0 < SECONDS * 1000) {
    const shot = await cdp.call("Page.captureScreenshot", { format: "jpeg", quality: QUALITY, fromSurface: true });
    const buf = Buffer.from(shot.data, "base64");
    const file = path.join(outDir, `frame-${String(i).padStart(4, "0")}.jpg`);
    fs.writeFileSync(file, buf);
    frames.push({ file, bytes: buf.length });
    i++;
    await sleep(interval);
  }
  return { frames: frames.length, bytes: frames.map((f) => f.bytes), out: path.resolve(outDir) };
}

function mux(outDir) {
  const mp4 = path.join(outDir, "record.mp4");
  const pattern = path.join(outDir, "frame-%04d.jpg");
  const ff = spawnSync("ffmpeg", ["-y", "-framerate", String(FPS), "-i", pattern, "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-pix_fmt", "yuv420p", mp4], { encoding: "utf8" });
  if (ff.status !== 0) throw new Error(`ffmpeg failed: ${(ff.stderr || "").slice(-300)}`);
  return { mp4: path.resolve(mp4), bytes: fs.statSync(mp4).size };
}

const target = await pageTarget();
const cdp = await connect(target.webSocketDebuggerUrl);
let ok = false;
try {
  await cdp.call("Page.enable");
  const out = opt("--out");
  if (!out) throw new Error("usage: drill|shots|mp4 --out dir");
  if (cmd === "drill" || cmd === "shots" || cmd === "mp4") {
    const report = await shots(cdp, out);
    if (cmd === "mp4") report.mux = mux(out);
    console.log(JSON.stringify(report, null, 2));
    if (cmd === "drill") console.log("RESULT: PASS");
    ok = true;
  } else throw new Error(`unknown command ${cmd}; use drill | shots | mp4`);
} catch (e) {
  console.error("ERROR " + e.message);
} finally {
  await cdp.close();
}
await new Promise((r) => setTimeout(r, 50));
process.exit(ok ? 0 : 1);
