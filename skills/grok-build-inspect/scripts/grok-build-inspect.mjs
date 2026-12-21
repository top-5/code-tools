#!/usr/bin/env node
// grok-build-inspect: read the live Grok Build window over CDP. Never clicks, types, or sends.
// Needs CDP on 127.0.0.1:9334. Node >= 22, no dependencies.
//
//   node grok-build-inspect.mjs state [--window id|title] [--port 9334]
//   node grok-build-inspect.mjs eval "document.title"
//   node grok-build-inspect.mjs drill

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port", "--window"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "state";
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const PORT = Number(opt("--port", 9334));

const UI = {
  windowUrl: "^(cursor|vscode)-file://renderer/|workbench\\.html",
  editor: '.ui-prompt-input-editor__input[contenteditable="true"]',
  toolbar: '[data-component="prompt-input-toolbar-right"]',
  sendButton: '[data-component="prompt-input-toolbar-right"] button[aria-label="Send message"]',
  stopButton: '[data-component="prompt-input-toolbar-right"] button[aria-label="Stop generation"]',
  chatTab: '[id^="tab-chat-title-"]',
  sidebarRow: 'a[data-perf-id="glass-sidebar-agent-row"]',
  transcriptRow: '[data-react-transcript-row-kind], [data-message-id]',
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
          setTimeout(() => { if (pending.delete(i)) rej(new Error(`${method} timed out`)); }, 10000);
        });
      },
      close: () => new Promise((r) => {
        if (ws.readyState === WebSocket.CLOSED) return r();
        ws.addEventListener("close", () => r(), { once: true });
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

async function evaluate(cdp, expression) {
  const r = await cdp.call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception?.description ?? ""));
  return r.result.value;
}

const STATE = `(() => {
  const vis = (e) => e && e.offsetParent !== null;
  const editor = [...document.querySelectorAll(${JSON.stringify(UI.editor)})].find(vis);
  const toolbar = [...document.querySelectorAll(${JSON.stringify(UI.toolbar)})].find(vis);
  const send = [...document.querySelectorAll(${JSON.stringify(UI.sendButton)})].find(vis);
  const stop = [...document.querySelectorAll(${JSON.stringify(UI.stopButton)})].find(vis);
  const tab = document.querySelector(${JSON.stringify(UI.chatTab)});
  const rows = [...document.querySelectorAll(${JSON.stringify(UI.sidebarRow)})].map((a) => ({
    title: (a.innerText || "").trim().split("\\n")[0],
    href: a.getAttribute("href") || "",
  }));
  return {
    title: document.title,
    href: location.href,
    composer: Boolean(editor),
    draftLength: editor ? (editor.innerText || "").length : 0,
    toolbar: Boolean(toolbar),
    send: Boolean(send),
    generating: Boolean(stop),
    chatTab: tab ? (tab.innerText || "").trim() : null,
    transcriptRows: document.querySelectorAll(${JSON.stringify(UI.transcriptRow)}).length,
    sidebar: rows,
  };
})()`;

const target = await pageTarget();
const cdp = await connect(target.webSocketDebuggerUrl);
let ok = false;
try {
  await cdp.call("Runtime.enable");
  if (cmd === "state" || cmd === "drill") {
    const state = await evaluate(cdp, STATE);
    console.log(JSON.stringify({ target: { id: target.id, title: target.title }, ...state }, null, 2));
    if (cmd === "drill") {
      if (!state.composer) throw new Error("composer missing");
      console.log("RESULT: PASS");
    }
    ok = true;
  } else if (cmd === "eval") {
    if (!positional[1]) throw new Error('usage: eval "expression"');
    console.log(JSON.stringify(await evaluate(cdp, positional[1]), null, 2));
    ok = true;
  } else throw new Error(`unknown command ${cmd}; use state | eval | drill`);
} catch (e) {
  console.error("ERROR " + e.message);
} finally {
  await cdp.close();
}
process.exit(ok ? 0 : 1);
