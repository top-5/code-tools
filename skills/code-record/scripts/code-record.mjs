#!/usr/bin/env node
// code-record: periodic JPEG screenshots, optional ffmpeg MP4.
// Works on VS Code and Grok Build / Cursor. Node >= 22. ffmpeg is optional for mp4.
// Does not click or type.
//
//   node code-record.mjs drill --out dir [--port n] [--window id|title]
//   node code-record.mjs shots --out dir [--seconds 2] [--fps 2] [--quality 40]
//   node code-record.mjs mp4 --out dir [--seconds 2] [--fps 2]

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { arg, connect, pageTarget, resolvePort } from "./cdp.mjs";

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port", "--window", "--out", "--seconds", "--fps", "--quality"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "drill";
const SECONDS = Number(arg(argv, "--seconds", 2));
const FPS = Number(arg(argv, "--fps", 2));
const QUALITY = Number(arg(argv, "--quality", 40));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

const port = await resolvePort(arg(argv, "--port"));
const target = await pageTarget(port, arg(argv, "--window"));
const cdp = await connect(target.webSocketDebuggerUrl);
let ok = false;
try {
  await cdp.call("Page.enable");
  const out = arg(argv, "--out");
  if (!out) throw new Error("usage: drill|shots|mp4 --out dir");
  if (cmd === "drill" || cmd === "shots" || cmd === "mp4") {
    const report = await shots(cdp, out);
    if (cmd === "mp4") report.mux = mux(out);
    console.log(JSON.stringify({ port, page: target.title, ...report }, null, 2));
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
