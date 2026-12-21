#!/usr/bin/env node
// grok-build-terminal: open the in-app Grok Build terminal over CDP, type into it,
// and screenshot just the xterm surface. Needs CDP on 127.0.0.1:9334. Node >= 22.
//
//   node grok-build-terminal.mjs state [--window id|title] [--port 9334]
//   node grok-build-terminal.mjs open [--window id|title]
//   node grok-build-terminal.mjs screenshot --out path [--panel]
//   node grok-build-terminal.mjs type "text" [--enter]
//   node grok-build-terminal.mjs run "command"
//   node grok-build-terminal.mjs drill --out path
//
// screenshot clips `.xterm` by default. --panel clips the whole editor panel.
// type/run click the xterm first so keys go to the shell, not the chat composer.

import fs from "node:fs";
import path from "node:path";

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port", "--window", "--out"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "state";
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const PORT = Number(opt("--port", 9334));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const UI = {
  windowUrl: "^(cursor|vscode)-file://renderer/|workbench\\.html",
  terminalButton: "Terminal",
  terminalTab: '[data-component="terminal-tab-content"]',
  editorPanel: '[data-component="editor-panel"]',
  xterm: ".xterm",
  xtermScreen: ".xterm-screen",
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
      close: () => new Promise((r) => { ws.onclose = r; ws.close(); }),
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

async function clickElement(cdp, finderExpr) {
  const box = await evaluate(cdp, `(() => { const e = ${finderExpr}; if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!box) throw new Error("element not found for click");
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
    await cdp.call("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
}

const STATE = `(() => {
  const vis = (e) => e && e.offsetParent !== null;
  const box = (e) => {
    if (!e || !vis(e)) return null;
    const r = e.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  };
  const buttons = [...document.querySelectorAll("button, [role=button]")].filter(vis).map((e) => ({
    text: (e.innerText || "").trim(),
    aria: e.getAttribute("aria-label") || "",
  }));
  const tab = document.querySelector(${JSON.stringify(UI.terminalTab)});
  const panel = document.querySelector(${JSON.stringify(UI.editorPanel)});
  const xterm = [...document.querySelectorAll(${JSON.stringify(UI.xterm)})].find(vis);
  const screen = [...document.querySelectorAll(${JSON.stringify(UI.xtermScreen)})].find(vis);
  return {
    title: document.title,
    terminalButton: buttons.some((b) => b.text === ${JSON.stringify(UI.terminalButton)} || b.aria === ${JSON.stringify(UI.terminalButton)}),
    showTerminalList: buttons.some((b) => b.aria === "Show terminal list"),
    tab: box(tab),
    tabText: tab ? (tab.innerText || "").trim().slice(0, 80) : null,
    panel: box(panel),
    xterm: box(xterm),
    screen: box(screen),
    open: !!(xterm && vis(xterm)),
  };
})()`;

async function state(cdp) { return evaluate(cdp, STATE); }

async function waitOpen(cdp, ms = 15000) {
  const until = Date.now() + ms;
  let s = await state(cdp);
  while (!s.open && Date.now() < until) {
    await sleep(250);
    s = await state(cdp);
  }
  if (!s.open) throw new Error("terminal xterm did not appear");
  return s;
}

async function open(cdp) {
  let s = await state(cdp);
  if (s.open) {
    console.log("terminal already open");
    console.log(JSON.stringify(s, null, 2));
    return s;
  }
  if (s.terminalButton) {
    await clickElement(cdp, `[...document.querySelectorAll("button, [role=button]")].find((e) => e.offsetParent !== null && ((e.innerText || "").trim() === ${JSON.stringify(UI.terminalButton)} || e.getAttribute("aria-label") === ${JSON.stringify(UI.terminalButton)}))`);
  } else if (s.showTerminalList) {
    await clickElement(cdp, `[...document.querySelectorAll("button, [role=button]")].find((e) => e.offsetParent !== null && e.getAttribute("aria-label") === "Show terminal list")`);
  } else {
    throw new Error("no Terminal button on this window");
  }
  s = await waitOpen(cdp);
  console.log("terminal open");
  console.log(JSON.stringify(s, null, 2));
  return s;
}

async function focusTerminal(cdp) {
  const s = await open(cdp);
  await clickElement(cdp, `[...document.querySelectorAll(${JSON.stringify(UI.xterm)})].find((e) => e.offsetParent !== null)`);
  await sleep(150);
  return s;
}

async function typeText(cdp, text, enter) {
  if (!text) throw new Error('usage: type "text" [--enter]');
  await focusTerminal(cdp);
  await cdp.call("Input.insertText", { text });
  if (enter) {
    await cdp.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await cdp.call("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  }
  console.log(`typed ${text.length} chars${enter ? " + Enter" : ""}`);
}

async function screenshot(cdp) {
  const out = opt("--out");
  if (!out) throw new Error("usage: screenshot --out path [--panel]");
  const s = await open(cdp);
  const region = argv.includes("--panel") ? (s.panel || s.tab || s.xterm) : (s.screen || s.xterm);
  if (!region) throw new Error("no terminal region to clip");
  const clip = {
    x: Math.max(0, region.x),
    y: Math.max(0, region.y),
    width: Math.max(1, region.w),
    height: Math.max(1, region.h),
    scale: 1,
  };
  const shot = await cdp.call("Page.captureScreenshot", { format: "png", fromSurface: true, clip });
  const abs = path.resolve(out);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, Buffer.from(shot.data, "base64"));
  console.log(`SHOT ${abs} clip=${JSON.stringify(clip)}`);
  return abs;
}

async function drill(cdp) {
  const out = opt("--out");
  if (!out) throw new Error("usage: drill --out path");
  await open(cdp);
  await screenshot(cdp);
}

const target = await pageTarget();
const cdp = await connect(target.webSocketDebuggerUrl);
let ok = false;
try {
  await cdp.call("Runtime.enable");
  await cdp.call("Page.enable");
  if (cmd === "state") { console.log(JSON.stringify(await state(cdp), null, 2)); ok = true; }
  else if (cmd === "open") { await open(cdp); ok = true; }
  else if (cmd === "screenshot") { await screenshot(cdp); ok = true; }
  else if (cmd === "type") { await typeText(cdp, positional[1], argv.includes("--enter")); ok = true; }
  else if (cmd === "run") { await typeText(cdp, positional[1], true); ok = true; }
  else if (cmd === "drill") { await drill(cdp); ok = true; }
  else throw new Error(`unknown command ${cmd}; use state | open | screenshot | type | run | drill`);
} catch (e) {
  console.error("ERROR " + e.message);
} finally {
  await cdp.close();
}
process.exit(ok ? 0 : 1);
