#!/usr/bin/env node
// grok-build-send: type a message into a Grok Build agent chat and press Send, over CDP.
// Needs the CDP port from the grok-build-cdp skill (default 127.0.0.1:9334). Node >= 22, no dependencies.
//
//   node grok-build-send.mjs targets                   list CDP windows and sidebar chats with session ids
//   node grok-build-send.mjs state [--session id]      what the target chat shows: draft, button, generating
//   node grok-build-send.mjs read [--session id]       transcript rows of the target chat
//   node grok-build-send.mjs new-chat                  open a new chat and wait for its empty composer
//   node grok-build-send.mjs send "text" [--session id] [--chat title] [--window id|title]
//        [--new-chat] [--wait-idle 600] [--wait-reply 120] [--dry-run]
//        [--no-switch] [--queue] [--force]
//
// send refuses when the composer already holds a draft, waits while the chat is generating (the button
// reads "Stop generation"), inserts the text as real input, presses Send, and confirms the text shows up
// as a new user row in the transcript. --wait-reply then waits for the assistant row. Exit 0 on success.
// --no-switch sends through the agent host when the target chat is not on screen.
// --queue does the same while the target is generating, because the window then shows Stop, not Send.
// --force interrupts a running turn first. Defaults stay the guarded CDP path.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--wait-idle", "--wait-reply", "--port", "--session", "--chat", "--window"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "state";
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const PORT = Number(opt("--port", 9334));
const TEXT = cmd === "send" ? positional[1] : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));

function loadCatalog() {
  const candidates = [
    path.join(SCRIPT_DIR, "..", "..", "grok-build-cdp", "patches", "catalog.json"),
    path.join(SCRIPT_DIR, "..", "..", "..", "patches", "catalog.json"),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  return found ? JSON.parse(fs.readFileSync(found, "utf8")) : null;
}
const CATALOG = loadCatalog();
const UI = CATALOG?.families?.[0]?.ui ?? {
  windowUrl: "^(cursor|vscode)-file://renderer/|workbench\\.html",
  editor: ".ui-prompt-input-editor__input[contenteditable=\"true\"]",
  toolbar: "[data-component=\"prompt-input-toolbar-right\"]",
  sendButton: "[data-component=\"prompt-input-toolbar-right\"] button[aria-label=\"Send message\"]",
  stopButton: "[data-component=\"prompt-input-toolbar-right\"] button[aria-label=\"Stop generation\"]",
  chatTab: "[id^=\"tab-chat-title-\"]",
  sidebarRow: "a[data-perf-id=\"glass-sidebar-agent-row\"]",
  newChat: "New Agent",
};

async function listPages() {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(4000) })).json();
  return list.filter((t) => t.type === "page" && new RegExp(UI.windowUrl).test(t.url));
}

async function pageTarget() {
  const pages = await listPages();
  if (!pages.length) throw new Error(`no Grok Build window on CDP port ${PORT}; run the grok-build-cdp skill first`);
  const want = opt("--window");
  if (!want) return pages[0];
  const hit = pages.find((p) => p.id === want || (p.title || "").includes(want) || (p.url || "").includes(want));
  if (!hit) throw new Error(`no CDP window matching ${want}; run targets`);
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
          setTimeout(() => { if (pending.delete(i)) rej(new Error(`${method} timed out`)); }, 10000);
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

const PAGE_STATE = `(() => {
  const vis = (e) => e && e.offsetParent !== null;
  const editor = [...document.querySelectorAll(${JSON.stringify(UI.editor)})].find(vis);
  const toolbar = [...document.querySelectorAll(${JSON.stringify(UI.toolbar)})].find(vis);
  const buttons = toolbar ? [...toolbar.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") || "") : [];
  const rows = [...document.querySelectorAll('[data-react-transcript-row-kind="human"]')].filter(vis);
  const assistant = [...document.querySelectorAll('[data-react-transcript-row-kind="assistantMarkdown"]')].filter(vis);
  const tab = [...document.querySelectorAll(${JSON.stringify(UI.chatTab)})].find((t) => t.getAttribute("aria-selected") === "true");
  const session = tab && (tab.id.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) || [])[0];
  return { editor: !!editor, draft: editor ? editor.innerText.trim() : null, buttons,
    generating: buttons.includes("Stop generation"), humanRows: rows.length,
    lastHuman: rows.length ? rows[rows.length - 1].innerText.trim() : null,
    lastAssistant: assistant.length ? assistant[assistant.length - 1].innerText.trim() : null,
    chat: tab ? tab.innerText.trim() : null, sessionId: session || null };
})()`;

const LIST_CHATS = `(() => {
  return [...document.querySelectorAll(${JSON.stringify(UI.sidebarRow)})].map((e) => {
    const href = e.getAttribute("href") || "";
    const m = href.match(/"sessionId":"([^"]+)"/);
    return { title: (e.getAttribute("aria-label") || e.innerText || "").trim(), sessionId: m ? m[1] : null,
      active: e.getAttribute("data-active") === "true" || e.getAttribute("aria-current") === "page" };
  });
})()`;

const READ_TRANSCRIPT = `(() => {
  return [...document.querySelectorAll("[data-react-transcript-row-kind]")].filter((e) => e.offsetParent !== null).map((e) => ({
    kind: e.getAttribute("data-react-transcript-row-kind"),
    text: (e.innerText || "").trim(),
  }));
})()`;

async function clickElement(cdp, finderExpr) {
  const box = await evaluate(cdp, `(() => { const e = ${finderExpr}; if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!box) throw new Error("element not found for click");
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
    await cdp.call("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
}

async function state(cdp) { return evaluate(cdp, PAGE_STATE); }

async function resolveSession(cdp) {
  const session = opt("--session");
  const chat = opt("--chat");
  if (!session && !chat) return null;
  const rows = await evaluate(cdp, LIST_CHATS);
  const hit = rows.find((r) => (session && r.sessionId === session) || (chat && r.title === chat));
  if (!hit) throw new Error(`no sidebar chat matching ${session || chat}; run targets`);
  return hit;
}

async function focusTarget(cdp) {
  const hit = await resolveSession(cdp);
  if (!hit) return state(cdp);
  const current = await state(cdp);
  if (current.sessionId === hit.sessionId) return current;
  await clickElement(cdp, `[...document.querySelectorAll(${JSON.stringify(UI.sidebarRow)})].find((e) => (e.getAttribute("href") || "").includes(${JSON.stringify(hit.sessionId)}))`);
  for (let i = 0; i < 30; i++) {
    await sleep(300);
    const s = await state(cdp);
    if (s.sessionId === hit.sessionId) return s;
  }
  throw new Error(`clicked ${hit.title} but the visible chat did not become ${hit.sessionId}`);
}

async function newChat(cdp) {
  await clickElement(cdp, `[...document.querySelectorAll('button,[role="button"]')].find((b) => b.getAttribute("aria-label") === ${JSON.stringify(UI.newChat)} && b.offsetParent !== null)`);
  for (let i = 0; i < 30; i++) {
    await sleep(500);
    const s = await state(cdp);
    if (s.editor && !s.draft && s.humanRows === 0) return s;
  }
  throw new Error("new chat did not show an empty composer");
}

async function waitReply(cdp, beforeAssistant) {
  const waitMs = Number(opt("--wait-reply", 0)) * 1000;
  if (!waitMs) return null;
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    const s = await state(cdp);
    if (!s.generating && s.lastAssistant && s.lastAssistant !== beforeAssistant) return s;
    await sleep(1000);
  }
  throw new Error("timed out waiting for the assistant reply");
}

function hostScript() {
  const candidates = [
    path.join(SCRIPT_DIR, "..", "..", "grok-build-agent-host", "scripts", "grok-build-agent-host.mjs"),
    path.join(SCRIPT_DIR, "..", "..", "..", "skills", "grok-build-agent-host", "scripts", "grok-build-agent-host.mjs"),
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error("grok-build-agent-host script not found");
  return found;
}

function runHost(args) {
  const r = spawnSync(process.execPath, [hostScript(), ...args], { encoding: "utf8" });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  if (r.status) throw new Error(`agent-host ${args[0]} failed`);
}

async function resolveTargetSession(cdp) {
  const session = opt("--session");
  if (session) return session;
  const hit = await resolveSession(cdp);
  if (hit?.sessionId) return hit.sessionId;
  return (await state(cdp)).sessionId;
}

async function sendThroughHost(sessionId, reason) {
  if (!sessionId) throw new Error("no session id for agent-host send");
  const wait = Number(opt("--wait-reply", 0));
  console.log(`host ${reason} session=${sessionId}`);
  if (argv.includes("--dry-run")) {
    console.log(`dry run: would ${wait ? "ask" : "send"} through the agent host`);
    return true;
  }
  const args = [wait ? "ask" : "send", sessionId, TEXT];
  if (wait) args.push("--seconds", String(wait));
  if (argv.includes("--force")) args.push("--force");
  runHost(args);
  return true;
}

async function stopGenerating(cdp) {
  const stopFinder = `[...document.querySelectorAll(${JSON.stringify(UI.stopButton || '[aria-label="Stop generation"]')})].find((b) => b.offsetParent !== null && !b.disabled)`;
  if (!(await evaluate(cdp, `!!(${stopFinder})`))) throw new Error('chat is generating but no "Stop generation" button is visible');
  console.log("force: Stop generation");
  await clickElement(cdp, stopFinder);
  const until = Date.now() + Number(opt("--wait-idle", 600)) * 1000;
  let s = await state(cdp);
  while (s.generating && Date.now() < until) { await sleep(500); s = await state(cdp); }
  if (s.generating) throw new Error("chat is still generating after Stop generation");
  return s;
}

async function send(cdp) {
  if (!TEXT) throw new Error('usage: send "text"');
  if (argv.includes("--queue") && argv.includes("--force")) throw new Error("--queue and --force cannot be combined");
  if (argv.includes("--new-chat") && (argv.includes("--no-switch") || argv.includes("--queue"))) {
    throw new Error("--new-chat cannot be combined with --no-switch or --queue");
  }

  const noSwitch = argv.includes("--no-switch");
  const queue = argv.includes("--queue");
  const force = argv.includes("--force");
  if (argv.includes("--new-chat")) await newChat(cdp);

  const targetSession = argv.includes("--new-chat") ? (await state(cdp)).sessionId : await resolveTargetSession(cdp);
  let s = await state(cdp);
  const targetVisible = !targetSession || s.sessionId === targetSession;

  if (!argv.includes("--new-chat") && ((noSwitch && !targetVisible) || (queue && (!targetVisible || s.generating)))) {
    return sendThroughHost(targetSession, queue && s.generating ? "queue" : "send");
  }

  if (!argv.includes("--new-chat") && !noSwitch) await focusTarget(cdp);
  s = await state(cdp);
  if (!s.editor) throw new Error("no visible prompt editor (is a chat open and signed in?)");
  if (s.draft) throw new Error(`composer already holds a draft (${s.draft.length} chars); not overwriting it`);
  if (argv.includes("--dry-run")) {
    if (s.generating && force) console.log("dry run: would click Stop generation, then insert text and press Send");
    else if (s.generating && queue) console.log("dry run: would queue through the agent host");
    else if (s.generating) console.log("dry run: chat is generating; default send would wait, then refuse");
    else console.log("dry run: would insert text and press Send");
    return true;
  }
  if (s.generating && force) s = await stopGenerating(cdp);
  const waitIdle = Number(opt("--wait-idle", 600)) * 1000;
  const until = Date.now() + waitIdle;
  while (s.generating && Date.now() < until) { await sleep(2000); s = await state(cdp); }
  if (s.generating && queue) return sendThroughHost(s.sessionId || targetSession, "queue");
  if (s.generating) throw new Error("chat is still generating (button reads Stop generation); not sending");
  console.log(`chat="${s.chat}" session=${s.sessionId ?? ""} buttons=[${s.buttons.join(" | ")}] rows=${s.humanRows}`);

  const before = s.humanRows;
  const beforeAssistant = s.lastAssistant;
  await clickElement(cdp, `[...document.querySelectorAll(${JSON.stringify(UI.editor)})].find((e) => e.offsetParent !== null)`);
  await cdp.call("Input.insertText", { text: TEXT });
  await sleep(400);
  s = await state(cdp);
  if ((s.draft || "").replace(/\s+/g, " ") !== TEXT.trim().replace(/\s+/g, " ")) throw new Error(`editor shows ${JSON.stringify(s.draft)} after insert, expected the message; not pressing Send`);

  const sendFinder = `[...document.querySelectorAll(${JSON.stringify(UI.sendButton)})].find((b) => b.offsetParent !== null && !b.disabled)`;
  if (!(await evaluate(cdp, `!!(${sendFinder})`))) throw new Error('no enabled "Send message" button after inserting the text; not clicking');
  console.log("send button: Send message");
  await clickElement(cdp, sendFinder);

  for (let i = 0; i < 40; i++) {
    await sleep(500);
    s = await state(cdp);
    if (s.humanRows > before && (s.lastHuman || "").includes(TEXT.trim().slice(0, 60))) {
      console.log(`SENT: new user row in "${s.chat}" (rows ${before} -> ${s.humanRows}); generating=${s.generating}`);
      const replied = await waitReply(cdp, beforeAssistant);
      if (replied) console.log(`REPLY: ${replied.lastAssistant}`);
      return true;
    }
  }
  throw new Error("Send was pressed but no new user row appeared in the transcript");
}

async function targets() {
  const pages = await listPages();
  const out = [];
  for (const p of pages) {
    const cdp = await connect(p.webSocketDebuggerUrl);
    try {
      const chats = await evaluate(cdp, LIST_CHATS);
      const s = await state(cdp);
      out.push({ id: p.id, title: p.title, url: p.url, visible: { chat: s.chat, sessionId: s.sessionId, generating: s.generating }, chats });
    } finally { await cdp.close(); }
  }
  console.log(JSON.stringify(out, null, 2));
  return pages.length > 0;
}

const target = cmd === "targets" ? null : await pageTarget();
const cdp = target ? await connect(target.webSocketDebuggerUrl) : null;
let ok = false;
try {
  if (cmd === "targets") ok = await targets();
  else if (cmd === "state") { await focusTarget(cdp); console.log(JSON.stringify(await state(cdp), null, 1)); ok = true; }
  else if (cmd === "read") { await focusTarget(cdp); console.log(JSON.stringify({ state: await state(cdp), rows: await evaluate(cdp, READ_TRANSCRIPT) }, null, 2)); ok = true; }
  else if (cmd === "new-chat") { console.log(JSON.stringify(await newChat(cdp), null, 1)); ok = true; }
  else if (cmd === "send") ok = await send(cdp);
  else throw new Error(`unknown command ${cmd}; use targets | state | read | new-chat | send`);
} catch (e) { console.error("ERROR " + e.message); }
if (cdp) await cdp.close();
process.exitCode = ok ? 0 : 1;
