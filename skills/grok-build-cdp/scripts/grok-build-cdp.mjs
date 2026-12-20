#!/usr/bin/env node
// grok-build-cdp: re-enable Chrome DevTools Protocol in the installed Grok Build / Cursor desktop app,
// then prove the agent screen is reachable over it. Windows and Linux. Node >= 22, no dependencies.
//
//   node grok-build-cdp.mjs status            installed version, patch state, whether the port answers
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

const argv = process.argv.slice(2);
const cmd = argv.find((a) => !a.startsWith("--")) ?? "status";
const opt = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : dflt; };
const PORT = Number(opt("--port", process.env.CURSOR_CDP_PORT && process.env.CURSOR_CDP_PORT !== "0" ? process.env.CURSOR_CDP_PORT : 9334));
const MARK = "/*CDP-LAB";

// ---------- locate the install ----------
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
const STATE = path.join(process.platform === "win32" ? process.env.LOCALAPPDATA : path.join(os.homedir(), ".local", "share"), "grok-build-cdp");
const sha = (f) => crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");

// ---------- patch ----------
// Identifiers are minified and may contain "$" (3.35.11 Linux uses $h, A_). Match by shape.
const ID = "[\\w$]+";
const GATES = [
  { name: "exit-gate", present: (t) => t.includes("Release builds don't allow debugger switches") || t.includes("Debugger switches work only"),
    re: new RegExp(`(${ID})=(${ID})\\(process\\.argv,(${ID})=>(${ID})\\.commandLine\\.hasSwitch\\(\\3\\)\\);if\\(\\1!==void 0&&!(${ID})\\(\\)\\)\\{`),
    to: "$1=$2(process.argv,$3=>$4.commandLine.hasSwitch($3));if($1!==void 0&&!$5()&&0 /*CDP-LAB exit*/){" },
  { name: "cdpPort-gate", present: (t) => t.includes("rawRemoteDebuggingPortSwitch"),
    re: new RegExp("function (" + ID + ")\\(\\{rawRemoteDebuggingPortSwitch:(" + ID + "),applicationName:(" + ID + ")\\}\\)\\{if\\(!\\(!" + ID + "\\.developmentTooling\\|\\|\\3!==\"cursor-dev\"\\)\\)return (" + ID + ")\\(\\2\\)\\}"),
    to: 'function $1({rawRemoteDebuggingPortSwitch:$2,applicationName:$3}){return $4($2) /*CDP-LAB cdpPort*/}' },
  { name: "default-on", present: () => true,
    re: new RegExp(`\\}(${ID})\\((${ID})\\.commandLine,(${ID}),(${ID})=>process\\.stderr\\.write\\(\`Ignoring`),
    to: (port) => `}/*CDP-LAB default-on*/(()=>{const c=$2.commandLine,p=process.env.CURSOR_CDP_PORT||"${port}";p!=="0"&&!c.hasSwitch("remote-debugging-port")&&(c.appendSwitch("remote-debugging-port",p),c.hasSwitch("remote-allow-origins")||c.appendSwitch("remote-allow-origins","http://127.0.0.1:"+p))})();$1($2.commandLine,$3,$4=>process.stderr.write(\`Ignoring` },
];

function patch() {
  let text = fs.readFileSync(MAIN, "utf8");
  console.log(`install=${APP} version=${VERSION}`);
  if (text.includes(MARK)) { console.log("main.js already patched"); return true; }
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  const bak = path.join(STATE, `backup-${VERSION}-${stamp}`);
  fs.mkdirSync(bak, { recursive: true });
  fs.copyFileSync(MAIN, path.join(bak, "main.js"));
  console.log(`backup=${bak}`);
  const done = [];
  for (const g of GATES) {
    const m = text.match(g.re);
    if (m) {
      if (text.match(new RegExp(g.re.source, "g")).length !== 1) throw new Error(`${g.name}: pattern matches more than once, refusing to patch`);
      text = text.replace(g.re, typeof g.to === "function" ? g.to(PORT) : g.to);
      done.push(g.name);
    } else if (g.present(text)) {
      throw new Error(`${g.name}: present but pattern not found. The build changed; see SKILL.md "When the script throws". Nothing written.`);
    } else console.log(`note: no ${g.name} in this build`);
  }
  if (text.includes("developmentTooling:!1")) { text = text.replace("developmentTooling:!1", "developmentTooling:!0 /*CDP-LAB flip*/"); done.push("developmentTooling"); }
  fs.writeFileSync(MAIN, text);
  console.log(`patched: ${done.join(", ")}\nsha256 ${sha(MAIN)}`);
  return true;
}

function restore() {
  const dirs = fs.existsSync(STATE) ? fs.readdirSync(STATE).filter((d) => d.startsWith(`backup-${VERSION}-`)).sort() : [];
  if (!dirs.length) throw new Error(`no backup for ${VERSION} under ${STATE}; reinstall the app to restore main.js`);
  const bak = path.join(STATE, dirs.at(-1), "main.js");
  fs.copyFileSync(bak, MAIN);
  console.log(`restored ${MAIN} from ${bak}`);
}

// ---------- CDP ----------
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

// Agent screen in 3.35.x ("glass" UI); older Cursor builds used [data-composer-id] / [data-lexical-editor].
const PROBE = `(() => {
  const q = (s) => document.querySelectorAll(s).length;
  const editor = document.querySelector('.ui-prompt-input-editor__input[contenteditable="true"], [data-lexical-editor="true"], .aislash-editor-input');
  return { composer: q('[data-component="agent-composer"], [data-composer-id]'), editor: !!editor,
    editorText: editor ? (editor.innerText || "").trim().length : -1,
    transcriptRows: q('[data-react-transcript-row-kind], [data-message-id]'),
    conversation: q('[data-component="agent-conversation-tiling"], .conversations'),
    loggedOut: q('[data-component="logged-out-glass-screen"]') > 0 };
})()`;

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
    // 3.35.x Windows loads cursor-file://renderer/index.html; Linux 3.35.x and older builds use workbench.html.
    const pages = targets.filter((t) => t.type === "page" && /^(cursor|vscode)-file:\/\/renderer\/|workbench\.html/.test(t.url));
    check("app window target listed", pages.length > 0, pages.map((p) => p.title).join(", "));
    // The window is listed before its UI mounts; poll until the composer or the login screen shows (up to 45 s).
    let best = null;
    const uiUntil = Date.now() + 45000;
    for (;;) {
      best = null;
      for (const p of await getJson(port, "/json/list").then((l) => l.filter((t) => t.type === "page" && /^(cursor|vscode)-file:\/\/renderer\/|workbench\.html/.test(t.url)))) {
        try { const r = await evaluate(p.webSocketDebuggerUrl, PROBE); if (!best || r.composer + r.transcriptRows > best.composer + best.transcriptRows) best = r; }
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

// ---------- drill in a throwaway profile ----------
async function drill() {
  patch();
  if (argv.includes("--no-launch")) return verify(PORT, { waitMs: 5000 });
  try { await getJson(PORT, "/json/version"); console.log(`note: port ${PORT} already answers (a patched app is running); verifying that instance`); return verify(PORT); } catch {}
  if (!EXE) throw new Error("app executable not found");
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "grok-build-cdp-drill-"));
  console.log(`launching ${EXE} with throwaway profile ${profile}`);
  // An extracted AppImage / tarball has chrome-sandbox owned by the user, and Electron aborts unless it is root:4755.
  const sandbox = path.join(APP, "chrome-sandbox");
  const noSandbox = process.platform === "linux" && fs.existsSync(sandbox) && !((fs.statSync(sandbox).uid === 0) && (fs.statSync(sandbox).mode & 0o4000));
  if (noSandbox) console.log("note: chrome-sandbox is not root:4755 (extracted archive), launching the throwaway instance with --no-sandbox");
  const child = spawn(EXE, [`--user-data-dir=${profile}`, ...(noSandbox ? ["--no-sandbox"] : [])], { detached: true, stdio: "ignore" });
  child.unref();
  let ok = false;
  try { ok = await verify(PORT, { waitMs: 60000 }); }
  finally {
    // stop only processes of this throwaway profile
    if (process.platform === "win32") {
      execFileSync("powershell", ["-NoProfile", "-Command",
        `Get-CimInstance Win32_Process -Filter "Name='Cursor.exe'" | ? { $_.CommandLine -like '*${profile.replace(/\\/g, "\\\\")}*' } | % { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`], { stdio: "ignore" });
    } else {
      // match on the unique profile dir name only: a pattern starting with "-" would be parsed as a pkill option
      try { execFileSync("pkill", ["-f", path.basename(profile)]); } catch {}
    }
    await new Promise((r) => setTimeout(r, 2000));
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    console.log("throwaway instance stopped");
  }
  return ok;
}

async function status() {
  const text = fs.readFileSync(MAIN, "utf8");
  console.log(`install=${APP}\nversion=${VERSION}\nmain.js=${MAIN}\npatched=${text.includes(MARK)} markers=${(text.match(/\/\*CDP-LAB[^*]*\*\//g) ?? []).join(" ")}`);
  try { const v = await getJson(PORT, "/json/version"); console.log(`cdp=up ${v["User-Agent"].match(/Cursor\/[\d.]+/)?.[0] ?? ""}`); }
  catch { console.log(`cdp=down (port ${PORT})`); }
  return true;
}

const run = { status, patch: async () => patch(), restore: async () => restore(), verify: () => verify(PORT, { waitMs: 3000 }), drill };
if (!run[cmd]) { console.error(`unknown command ${cmd}; use status | patch | verify | drill | restore`); process.exit(2); }
try { const ok = await run[cmd](); process.exitCode = ok === false ? 1 : 0; }
catch (e) { console.error(`ERROR ${e.message}`); process.exitCode = 1; }
