#!/usr/bin/env node
// code-screencast: JPEG frames from Page.startScreencast, with a screenshot heartbeat.
// Works on VS Code and Grok Build / Cursor. Node >= 22, no dependencies. Does not click or type.
//
//   node code-screencast.mjs drill [--seconds 1] [--port n] [--window id|title]
//   node code-screencast.mjs frames --out dir [--seconds 3] [--quality 80]
//        [--max-width n] [--every-nth 1] [--heartbeat-ms 1000]

import fs from "node:fs";
import path from "node:path";
import { arg, connect, pageTarget, resolvePort } from "./cdp.mjs";

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port", "--window", "--out", "--seconds", "--quality", "--max-width", "--max-height", "--every-nth", "--heartbeat-ms"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "drill";
const SECONDS = Number(arg(argv, "--seconds", cmd === "drill" ? 1 : 3));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function capture(cdp, outDir, writeFiles) {
  const quality = Number(arg(argv, "--quality", 80));
  const everyNth = Number(arg(argv, "--every-nth", 1));
  const heartbeat = Number(arg(argv, "--heartbeat-ms", 1000));
  const params = { format: "jpeg", quality, everyNthFrame: everyNth, sendLastFrame: true };
  if (arg(argv, "--max-width")) params.maxWidth = Number(arg(argv, "--max-width"));
  if (arg(argv, "--max-height")) params.maxHeight = Number(arg(argv, "--max-height"));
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

const port = await resolvePort(arg(argv, "--port"));
const target = await pageTarget(port, arg(argv, "--window"));
const cdp = await connect(target.webSocketDebuggerUrl);
let ok = false;
try {
  await cdp.call("Page.enable");
  if (cmd === "drill") {
    const report = await capture(cdp, null, false);
    console.log(JSON.stringify({ port, page: target.title, ...report }, null, 2));
    console.log("RESULT: PASS");
    ok = true;
  } else if (cmd === "frames") {
    const out = arg(argv, "--out");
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
