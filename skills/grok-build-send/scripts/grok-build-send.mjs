#!/usr/bin/env node
// grok-build-send: type a message into a Grok Build agent chat and press Send, over CDP.
// Needs the CDP port from the grok-build-cdp skill (default 127.0.0.1:9334). Node >= 22, no dependencies.
//
//   node grok-build-send.mjs state                     what the visible chat shows: draft, button, generating
//   node grok-build-send.mjs new-chat                  open a new chat and wait for its empty composer
//   node grok-build-send.mjs send "text" [--new-chat] [--wait-idle 600] [--dry-run]
//
// send refuses when the composer already holds a draft, waits while the chat is generating (the button
// reads "Stop generation"), inserts the text as real input, presses Send, and confirms the text shows up
// as a new user row in the transcript. Exit 0 on success.

const argv = process.argv.slice(2);
const cmd = argv.find((a) => !a.startsWith("--") && argv[argv.indexOf(a) - 1] !== "--wait-idle" && argv[argv.indexOf(a) - 1] !== "--port") ?? "state";
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const PORT = Number(opt("--port", 9334));
const TEXT = cmd === "send" ? argv[argv.indexOf("send") + 1] : null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pageTarget() {
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`, { signal: AbortSignal.timeout(4000) })).json();
  const pages = list.filter((t) => t.type === "page" && /^(cursor|vscode)-file:\/\/renderer\/|workbench\.html/.test(t.url));
  if (!pages.length) throw new Error(`no Grok Build window on CDP port ${PORT}; run the grok-build-cdp skill first`);
  return pages[0];
}

// One CDP connection with send(method, params) -> result.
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

// Everything below runs in the page. Only the visible chat pane counts.
const PAGE_STATE = `(() => {
  const vis = (e) => e && e.offsetParent !== null;
  const editor = [...document.querySelectorAll('.ui-prompt-input-editor__input[contenteditable="true"]')].find(vis);
  const toolbar = [...document.querySelectorAll('[data-component="prompt-input-toolbar-right"]')].find(vis);
  const buttons = toolbar ? [...toolbar.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") || "") : [];
  const rows = [...document.querySelectorAll('[data-react-transcript-row-kind="human"]')].filter(vis);
  const tab = [...document.querySelectorAll('[id^="tab-chat-title-"]')].find((t) => t.getAttribute("aria-selected") === "true");
  return { editor: !!editor, draft: editor ? editor.innerText.trim() : null, buttons,
    generating: buttons.includes("Stop generation"), humanRows: rows.length,
    lastHuman: rows.length ? rows[rows.length - 1].innerText.trim() : null, chat: tab ? tab.innerText.trim() : null };
})()`;

async function clickElement(cdp, finderExpr) {
  const box = await evaluate(cdp, `(() => { const e = ${finderExpr}; if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!box) throw new Error("element not found for click");
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
    await cdp.call("Input.dispatchMouseEvent", { type, x: box.x, y: box.y, button: type === "mouseMoved" ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
}

async function state(cdp) { return evaluate(cdp, PAGE_STATE); }

async function newChat(cdp) {
  await clickElement(cdp, `[...document.querySelectorAll('button,[role="button"]')].find((b) => b.getAttribute("aria-label") === "New Agent" && b.offsetParent !== null)`);
  for (let i = 0; i < 30; i++) {
    await sleep(500);
    const s = await state(cdp);
    if (s.editor && !s.draft && s.humanRows === 0) return s;
  }
  throw new Error("new chat did not show an empty composer");
}

async function send(cdp) {
  if (!TEXT) throw new Error('usage: send "text"');
  if (argv.includes("--new-chat")) await newChat(cdp);
  let s = await state(cdp);
  if (!s.editor) throw new Error("no visible prompt editor (is a chat open and signed in?)");
  if (s.draft) throw new Error(`composer already holds a draft (${s.draft.length} chars); not overwriting it`);
  const waitIdle = Number(opt("--wait-idle", 600)) * 1000;
  const until = Date.now() + waitIdle;
  while (s.generating && Date.now() < until) { await sleep(2000); s = await state(cdp); }
  if (s.generating) throw new Error("chat is still generating (button reads Stop generation); not sending");
  console.log(`chat="${s.chat}" buttons=[${s.buttons.join(" | ")}] rows=${s.humanRows}`);
  if (argv.includes("--dry-run")) { console.log("dry run: would insert text and press Send"); return true; }

  const before = s.humanRows;
  await clickElement(cdp, `[...document.querySelectorAll('.ui-prompt-input-editor__input[contenteditable="true"]')].find((e) => e.offsetParent !== null)`);
  await cdp.call("Input.insertText", { text: TEXT });
  await sleep(400);
  s = await state(cdp);
  if ((s.draft || "").replace(/\s+/g, " ") !== TEXT.trim().replace(/\s+/g, " ")) throw new Error(`editor shows ${JSON.stringify(s.draft)} after insert, expected the message; not pressing Send`);

  // With text in the composer the right toolbar button reads "Send message" (empty: "Start voice chat", generating: "Stop generation").
  const sendFinder = `[...document.querySelectorAll('[data-component="prompt-input-toolbar-right"] button[aria-label="Send message"]')].find((b) => b.offsetParent !== null && !b.disabled)`;
  if (!(await evaluate(cdp, `!!(${sendFinder})`))) throw new Error('no enabled "Send message" button after inserting the text; not clicking');
  console.log("send button: Send message");
  await clickElement(cdp, sendFinder);

  for (let i = 0; i < 40; i++) {
    await sleep(500);
    s = await state(cdp);
    if (s.humanRows > before && (s.lastHuman || "").includes(TEXT.trim().slice(0, 60))) {
      console.log(`SENT: new user row in "${s.chat}" (rows ${before} -> ${s.humanRows}); generating=${s.generating}`);
      return true;
    }
  }
  throw new Error("Send was pressed but no new user row appeared in the transcript");
}

const target = await pageTarget();
const cdp = await connect(target.webSocketDebuggerUrl);
let ok = false;
try {
  if (cmd === "state") { console.log(JSON.stringify(await state(cdp), null, 1)); ok = true; }
  else if (cmd === "new-chat") { console.log(JSON.stringify(await newChat(cdp), null, 1)); ok = true; }
  else if (cmd === "send") ok = await send(cdp);
  else throw new Error(`unknown command ${cmd}; use state | new-chat | send`);
} catch (e) { console.error("ERROR " + e.message); }
await cdp.close();
process.exitCode = ok ? 0 : 1;
