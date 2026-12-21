#!/usr/bin/env node
// grok-build-screencast: JPEG frames from Page.startScreencast, with a screenshot heartbeat.
// Needs CDP on 127.0.0.1:9334. Node >= 22, no dependencies. Does not click or type.
//
//   node grok-build-screencast.mjs drill [--seconds 1] [--port 9334]
//   node grok-build-screencast.mjs frames --out dir [--seconds 3] [--quality 80]
//        [--max-width n] [--every-nth 1] [--heartbeat-ms 1000]

import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port", "--window", "--out", "--seconds", "--quality", "--max-width", "--max-height", "--every-nth", "--heartbeat-ms"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "drill";
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const PORT = Number(opt("--port", 9334));
const SECONDS = Number(opt("--seconds", cmd === "drill" ? 1 : 3));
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
    const events = [];
    ws.onopen = () => resolve({
      events,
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
      if (d.method) events.push(d);
      const p = d.id && pending.get(d.id);
      if (!p) return;
      pending.delete(d.id);
      d.error ? p.rej(new Error(d.error.message)) : p.res(d.result);
    };
  });
}

async function capture(cdp, outDir, writeFiles) {
  const quality = Number(opt("--quality", 80));
  const everyNth = Number(opt("--every-nth", 1));
  const heartbeat = Number(opt("--heartbeat-ms", 1000));
  const params = { format: "jpeg", quality, everyNthFrame: everyNth, sendLastFrame: true };
  if (opt("--max-width")) params.maxWidth = Number(opt("--max-width"));
  if (opt("--max-height")) params.maxHeight = Number(opt("--max-height"));
  if (writeFiles) fs.mkdirSync(outDir, { recursive: true });

  const startAt = cdp.events.length;
  await cdp.call("Page.startScreencast", params);
  const t0 = Date.now();
  let frames = 0;
  let heartbeats = 0;
  let lastBeat = 0;
  const sizes = [];
  while (Date.now() - t0 < SECONDS * 1000) {
    await sleep(40);
    for (const ev of cdp.events.slice(startAt)) {
      if (ev.method !== "Page.screencastFrame" || ev._acked) continue;
      ev._acked = true;
      const buf = Buffer.from(ev.params.data, "base64");
      sizes.push(buf.length);
      if (writeFiles) fs.writeFileSync(path.join(outDir, `cast-${String(frames).padStart(4, "0")}.jpg`), buf);
      frames++;
      await cdp.call("Page.screencastFrameAck", { sessionId: ev.params.sessionId });
    }
    if (writeFiles && heartbeat > 0 && Date.now() - lastBeat >= heartbeat) {
      const shot = await cdp.call("Page.captureScreenshot", { format: "jpeg", quality, fromSurface: true });
      const buf = Buffer.from(shot.data, "base64");
      fs.writeFileSync(path.join(outDir, `beat-${String(heartbeats).padStart(4, "0")}.jpg`), buf);
      heartbeats++;
      lastBeat = Date.now();
    }
  }
  await cdp.call("Page.stopScreencast");
  return {
    frames,
    heartbeats,
    seconds: SECONDS,
    jpegBytes: sizes.length ? { min: Math.min(...sizes), max: Math.max(...sizes), avg: Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length) } : null,
    out: writeFiles ? path.resolve(outDir) : null,
  };
}

const target = await pageTarget();
const cdp = await connect(target.webSocketDebuggerUrl);
let ok = false;
try {
  await cdp.call("Page.enable");
  if (cmd === "drill") {
    const report = await capture(cdp, null, false);
    console.log(JSON.stringify(report, null, 2));
    console.log("RESULT: PASS");
    ok = true;
  } else if (cmd === "frames") {
    const out = opt("--out");
    if (!out) throw new Error("usage: frames --out dir");
    console.log(JSON.stringify(await capture(cdp, out, true), null, 2));
    ok = true;
  } else throw new Error(`unknown command ${cmd}; use drill | frames`);
} catch (e) {
  try { await cdp.call("Page.stopScreencast"); } catch { /* already stopped */ }
  console.error("ERROR " + e.message);
} finally {
  await cdp.close();
}
await new Promise((r) => setTimeout(r, 50));
process.exit(ok ? 0 : 1);
