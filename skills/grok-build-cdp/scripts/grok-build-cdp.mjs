#!/usr/bin/env node
// grok-build-cdp: re-enable Chrome DevTools Protocol in the installed Grok Build / Cursor desktop app,
// then prove the agent screen is reachable over it. Windows and Linux. Node >= 22, no dependencies.
//
//   node grok-build-cdp.mjs status            installed version, catalog family, patch state, CDP, latest published
//   node grok-build-cdp.mjs latest            published version from the official download API
//   node grok-build-cdp.mjs inspect           dry-run: catalog family and whether every gate matches this main.js
//   node grok-build-cdp.mjs patch             patch main.js (backup kept), idempotent
//   node grok-build-cdp.mjs verify            the drill: endpoint, window, composer, prompt editor, transcript
//   node grok-build-cdp.mjs drill             patch, then launch a throwaway profile and verify it (daily window untouched)
//   node grok-build-cdp.mjs restore           put the newest backup of main.js back
//
// Options: --port 9334   --app <install dir>   --no-launch (drill: expect an already running patched app)
//
// Exit code 0 on success / PASS, 1 otherwise.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const argv = process.argv.slice(2);
const cmd = argv.find((a) => !a.startsWith("--")) ?? "status";
const opt = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : dflt; };
const PORT = Number(opt("--port", process.env.CURSOR_CDP_PORT && process.env.CURSOR_CDP_PORT !== "0" ? process.env.CURSOR_CDP_PORT : 9334));
const MARK = "/*CDP-LAB";
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

function catalogPath() {
  const candidates = [
    path.join(SCRIPT_DIR, "..", "patches", "catalog.json"),
    path.join(SCRIPT_DIR, "..", "..", "..", "patches", "catalog.json"),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error("patch catalog not found (skills/grok-build-cdp/patches/catalog.json)");
  return found;
}
const CATALOG = JSON.parse(fs.readFileSync(catalogPath(), "utf8"));

function findApp() {
  const forced = opt("--app");
  const candidates = forced ? [forced] : process.platform === "win32"
    ? [path.join(process.env.LOCALAPPDATA ?? "", "Programs", "cursor")]
    : ["/usr/share/cursor", "/opt/cursor", "/opt/Cursor", path.join(os.homedir(), ".local/share/cursor")];
  for (const dir of candidates) {
    const app = fs.existsSync(path.join(dir, "resources", "app", "out", "main.js")) ? dir
      : fs.existsSync(path.join(dir, "out", "main.js")) ? path.dirname(path.dirname(dir)) : null;
    if (app) return app;
  }
  throw new Error(`Grok Build / Cursor install not found (looked in ${candidates.join(", ")}). Pass --app <dir>.`);
}
const APP = findApp();
const MAIN = fs.existsSync(path.join(APP, "resources", "app", "out", "main.js"))
  ? path.join(APP, "resources", "app", "out", "main.js") : path.join(APP, "out", "main.js");
const APPDIR = path.dirname(path.dirname(MAIN));
const EXE = process.platform === "win32" ? path.join(APP, "Cursor.exe")
  : ["cursor", "grok-build"].map((n) => path.join(APP, n)).find((p) => fs.existsSync(p));
const VERSION = JSON.parse(fs.readFileSync(path.join(APPDIR, "package.json"), "utf8")).version;
const PRODUCT = fs.existsSync(path.join(APPDIR, "product.json"))
  ? JSON.parse(fs.readFileSync(path.join(APPDIR, "product.json"), "utf8")) : {};
const COMMIT = PRODUCT.realCommit ?? PRODUCT.commit ?? "";
const STATE = path.join(process.platform === "win32" ? process.env.LOCALAPPDATA : path.join(os.homedir(), ".local", "share"), "grok-build-cdp");
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

function familyByVersion(version) {
  const row = (CATALOG.versions ?? []).find((v) => v.version === version);
  if (row) return CATALOG.families.find((f) => f.id === row.family);
  return CATALOG.families.find((f) => new RegExp(f.match).test(version));
}

function gatePresent(gate, text) {
  return (gate.present ?? []).some((s) => text.includes(s));
}

function matchFamily(text, family) {
  const report = [];
  for (const gate of family.gates) {
    if (gate.replace) {
      const from = text.includes(gate.replace.from);
      const already = text.includes(gate.replace.to) || text.includes("developmentTooling:!0");
      report.push({ name: gate.name, ok: from || already || !gatePresent(gate, text), count: from ? 1 : 0, present: gatePresent(gate, text) });
      continue;
    }
    const re = new RegExp(gate.re);
    const all = text.match(new RegExp(gate.re, "g"));
    const count = all ? all.length : 0;
    const present = gatePresent(gate, text);
    report.push({ name: gate.name, ok: count === 1 || (!present && count === 0), count, present });
  }
  return report;
}

function resolveFamily(text) {
  const named = familyByVersion(VERSION);
  if (named) return { family: named, how: "catalog" };
  for (const family of CATALOG.families) {
    const report = matchFamily(text, family);
    if (report.every((g) => g.ok && (g.count === 1 || g.name === "developmentTooling"))) return { family, how: "shape" };
  }
  return { family: named, how: "none" };
}

function applyGates(text, family) {
  const done = [];
  for (const gate of family.gates) {
    if (gate.replace) {
      if (text.includes(gate.replace.from)) {
        text = text.replace(gate.replace.from, gate.replace.to);
        done.push(gate.name);
      }
      continue;
    }
    const re = new RegExp(gate.re);
    const m = text.match(re);
    if (m) {
      if (text.match(new RegExp(gate.re, "g")).length !== 1) throw new Error(`${gate.name}: pattern matches more than once, refusing to patch`);
      const to = gate.to.replaceAll("{{PORT}}", String(PORT));
      text = text.replace(re, to);
      done.push(gate.name);
    } else if (gatePresent(gate, text)) {
      throw new Error(`${gate.name}: present but pattern not found for family ${family.id} on ${VERSION}. Add a catalog entry. Nothing written.`);
    } else console.log(`note: no ${gate.name} in this build`);
  }
  return { text, done };
}

async function publishedLatest() {
  const platform = CATALOG.latest.platforms[process.platform] ?? CATALOG.latest.platforms.linux;
  const url = CATALOG.latest.downloadApi.replace("{platform}", platform);
  const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`download API HTTP ${r.status}`);
  return r.json();
}

function patch() {
  let text = fs.readFileSync(MAIN, "utf8");
  const { family, how } = resolveFamily(text);
  console.log(`install=${APP} version=${VERSION} commit=${COMMIT} family=${family?.id ?? "unknown"} via=${how}`);
  if (!family) throw new Error(`no catalog family for ${VERSION}. Add it to patches/catalog.json`);
  if (text.includes(MARK)) { console.log("main.js already patched"); return true; }
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  const bak = path.join(STATE, `backup-${VERSION}-${stamp}`);
  fs.mkdirSync(bak, { recursive: true });
  fs.copyFileSync(MAIN, path.join(bak, "main.js"));
  console.log(`backup=${bak}`);
  const applied = applyGates(text, family);
  fs.writeFileSync(MAIN, applied.text);
  console.log(`patched: ${applied.done.join(", ")}\nsha256 ${sha(MAIN)}`);
  return true;
}

function restore() {
  const dirs = fs.existsSync(STATE) ? fs.readdirSync(STATE).filter((d) => d.startsWith(`backup-${VERSION}-`)).sort() : [];
  if (!dirs.length) throw new Error(`no backup for ${VERSION} under ${STATE}; reinstall the app to restore main.js`);
  const bak = path.join(STATE, dirs.at(-1), "main.js");
  fs.copyFileSync(bak, MAIN);
  console.log(`restored ${MAIN} from ${bak}`);
}

async function getJson(port, p) {
  const r = await fetch(`http://127.0.0.1:${port}${p}`, { signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error(`${p} -> HTTP ${r.status}`);
  return r.json();
}

function evaluate(wsUrl, expression) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const timer = setTimeout(() => { ws.close(); reject(new Error("CDP evaluate timed out")); }, 8000);
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, returnByValue: true } }));
    ws.onerror = () => { clearTimeout(timer); reject(new Error("WebSocket error")); };
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id !== 1) return;
      clearTimeout(timer);
      ws.onclose = () => d.error ? reject(new Error(d.error.message))
        : d.result?.exceptionDetails ? reject(new Error(d.result.exceptionDetails.text)) : resolve(d.result.result.value);
      ws.close();
    };
  });
}

function uiFor() {
  return (familyByVersion(VERSION) ?? CATALOG.families[0]).ui;
}

function probeExpr() {
  const ui = uiFor();
  return `(() => {
    const q = (s) => document.querySelectorAll(s).length;
    const editor = document.querySelector(${JSON.stringify(ui.editor)});
    return { composer: q(${JSON.stringify(ui.composer)}), editor: !!editor,
      editorText: editor ? (editor.innerText || "").trim().length : -1,
      transcriptRows: q(${JSON.stringify(ui.transcriptRow)}),
      conversation: q(${JSON.stringify(ui.conversation)}),
      loggedOut: q(${JSON.stringify(ui.loggedOut)}) > 0 };
  })()`;
}

function pageFilter(url) {
  const ui = uiFor();
  return new RegExp(ui.windowUrl).test(url);
}

async function verify(port, { waitMs = 0 } = {}) {
  const results = [];
  const check = (name, ok, detail = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`); };
  let version = null;
  const until = Date.now() + waitMs;
  do {
    try { version = await getJson(port, "/json/version"); break; } catch { if (Date.now() < until) await new Promise((r) => setTimeout(r, 1500)); }
  } while (Date.now() < until);
  if (!version) {
    check("CDP endpoint answers", false, `127.0.0.1:${port} is not answering. Patched? App fully restarted after patching?`);
  } else {
    check("CDP endpoint answers", true, `127.0.0.1:${port}  ${version["User-Agent"].match(/(Cursor|Grok)[^ ]*\/[\d.]+/)?.[0] ?? ""}`);
    const targets = await getJson(port, "/json/list");
    const pages = targets.filter((t) => t.type === "page" && pageFilter(t.url));
    check("app window target listed", pages.length > 0, pages.map((p) => p.title).join(", "));
    let best = null;
    const uiUntil = Date.now() + 45000;
    for (;;) {
      best = null;
      for (const p of await getJson(port, "/json/list").then((l) => l.filter((t) => t.type === "page" && pageFilter(t.url)))) {
        try { const r = await evaluate(p.webSocketDebuggerUrl, probeExpr()); if (!best || r.composer + r.transcriptRows > best.composer + best.transcriptRows) best = r; }
        catch (e) { console.log(`note: ${p.title}: ${e.message}`); }
      }
      if ((best && (best.composer > 0 || best.loggedOut)) || Date.now() > uiUntil) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
    if (best?.loggedOut) check("agent screen readable over CDP", false, "the window shows the Log In screen; sign in, then run verify again");
    else if (!best) check("agent screen readable over CDP", false, pages.length ? "Runtime.evaluate failed on every window" : "no window");
    else {
      check("agent composer present", best.composer > 0, `count=${best.composer}`);
      check("prompt editor reachable", best.editor, best.editor ? `draft length=${best.editorText}` : "no contenteditable prompt editor");
      check("agent transcript readable", best.transcriptRows > 0 || best.conversation > 0, `rows=${best.transcriptRows} conversation=${best.conversation}`);
    }
  }
  const failed = results.filter((x) => !x).length;
  console.log(failed ? `\nRESULT: FAIL (${failed} of ${results.length})` : `\nRESULT: PASS (${results.length}/${results.length})`);
  return failed === 0;
}

async function drill() {
  patch();
  if (argv.includes("--no-launch")) return verify(PORT, { waitMs: 5000 });
  try { await getJson(PORT, "/json/version"); console.log(`note: port ${PORT} already answers (a patched app is running); verifying that instance`); return verify(PORT); } catch {}
  if (!EXE) throw new Error("app executable not found");
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "grok-build-cdp-drill-"));
  console.log(`launching ${EXE} with throwaway profile ${profile}`);
  const sandbox = path.join(APP, "chrome-sandbox");
  const noSandbox = process.platform === "linux" && fs.existsSync(sandbox) && !((fs.statSync(sandbox).uid === 0) && (fs.statSync(sandbox).mode & 0o4000));
  if (noSandbox) console.log("note: chrome-sandbox is not root:4755 (extracted archive), launching the throwaway instance with --no-sandbox");
  const child = spawn(EXE, [`--user-data-dir=${profile}`, ...(noSandbox ? ["--no-sandbox"] : [])], { detached: true, stdio: "ignore" });
  child.unref();
  let ok = false;
  try { ok = await verify(PORT, { waitMs: 60000 }); }
  finally {
    if (process.platform === "win32") {
      execFileSync("powershell", ["-NoProfile", "-Command",
        `Get-CimInstance Win32_Process -Filter "Name='Cursor.exe'" | ? { $_.CommandLine -like '*${profile.replace(/\\/g, "\\\\")}*' } | % { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`], { stdio: "ignore" });
    } else {
      try { execFileSync("pkill", ["-f", path.basename(profile)]); } catch {}
    }
    await new Promise((r) => setTimeout(r, 2000));
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    console.log("throwaway instance stopped");
  }
  return ok;
}

async function latest() {
  const info = await publishedLatest();
  console.log(`published=${info.version} commit=${info.commitSha}`);
  console.log(`download=${info.downloadUrl}`);
  console.log(`installed=${VERSION} ${VERSION === info.version ? "current" : "behind"}`);
  const known = (CATALOG.versions ?? []).some((v) => v.version === info.version);
  console.log(`catalog=${known ? "lists published version" : "published version not listed yet; family match will be used if the gates still match"}`);
  return true;
}

function inspect() {
  const text = fs.readFileSync(MAIN, "utf8");
  const { family, how } = resolveFamily(text);
  console.log(`install=${APP}\nversion=${VERSION}\nfamily=${family?.id ?? "unknown"} via=${how}\npatched=${text.includes(MARK)}`);
  if (!family) { console.log("RESULT: FAIL no family"); return false; }
  const report = matchFamily(text, family);
  let ok = true;
  for (const g of report) {
    const pass = text.includes(MARK) ? true : g.ok;
    if (!pass) ok = false;
    console.log(`${pass ? "PASS" : "FAIL"}  ${g.name}  count=${g.count} present=${g.present}`);
  }
  console.log(ok ? "\nRESULT: PASS" : "\nRESULT: FAIL");
  return ok;
}

async function status() {
  const text = fs.readFileSync(MAIN, "utf8");
  const { family, how } = resolveFamily(text);
  console.log(`install=${APP}\nversion=${VERSION}\ncommit=${COMMIT}\nfamily=${family?.id ?? "unknown"} via=${how}\nmain.js=${MAIN}\npatched=${text.includes(MARK)} markers=${(text.match(/\/\*CDP-LAB[^*]*\*\//g) ?? []).join(" ")}`);
  try { const v = await getJson(PORT, "/json/version"); console.log(`cdp=up ${v["User-Agent"].match(/Cursor\/[\d.]+/)?.[0] ?? ""}`); }
  catch { console.log(`cdp=down (port ${PORT})`); }
  try {
    const info = await publishedLatest();
    console.log(`published=${info.version} ${VERSION === info.version ? "current" : "newer available"}`);
  } catch (e) { console.log(`published=unknown (${e.message})`); }
  return true;
}

const run = { status, latest, inspect: async () => inspect(), patch: async () => patch(), restore: async () => restore(), verify: () => verify(PORT, { waitMs: 3000 }), drill };
if (!run[cmd]) { console.error(`unknown command ${cmd}; use status | latest | inspect | patch | verify | drill | restore`); process.exit(2); }
try { const ok = await run[cmd](); process.exitCode = ok === false ? 1 : 0; }
catch (e) { console.error(`ERROR ${e.message}`); process.exitCode = 1; }
