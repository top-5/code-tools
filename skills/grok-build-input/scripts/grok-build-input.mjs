#!/usr/bin/env node
// grok-build-input: mouse and keyboard on the Grok Build window over CDP.
// Needs CDP on 127.0.0.1:9334. Node >= 22, no dependencies.
// Drill is read-only. click / type / key / insert change the live UI.
//
//   node grok-build-input.mjs drill [--window id|title] [--port 9334]
//   node grok-build-input.mjs click --selector css
//   node grok-build-input.mjs move --x n --y n
//   node grok-build-input.mjs insert "text"
//   node grok-build-input.mjs key Enter
//   node grok-build-input.mjs type "text"

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port", "--window", "--selector", "--x", "--y"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "drill";
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const PORT = Number(opt("--port", 9334));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const UI = {
  windowUrl: "^(cursor|vscode)-file://renderer/|workbench\\.html",
};

const KEYS = {
  Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 },
  Escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
  Tab: { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
  Backspace: { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 },
  ArrowLeft: { key: "ArrowLeft", code: "ArrowLeft", windowsVirtualKeyCode: 37 },
  ArrowRight: { key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 },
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

async function mouse(cdp, type, x, y, extra = {}) {
  await cdp.call("Input.dispatchMouseEvent", {
    type, x, y,
    button: type === "mouseMoved" ? "none" : "left",
    clickCount: type === "mouseMoved" ? 0 : 1,
    ...extra,
  });
}

async function clickSelector(cdp, selector) {
  const box = await evaluate(cdp, `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return null; e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  if (!box) throw new Error(`selector not found: ${selector}`);
  await mouse(cdp, "mouseMoved", box.x, box.y);
  await mouse(cdp, "mousePressed", box.x, box.y);
  await mouse(cdp, "mouseReleased", box.x, box.y);
  console.log(`CLICK ${selector} @ ${box.x.toFixed(1)},${box.y.toFixed(1)}`);
}

async function pressKey(cdp, name) {
  const spec = KEYS[name] || { key: name, code: name, windowsVirtualKeyCode: 0 };
  await cdp.call("Input.dispatchKeyEvent", { type: "keyDown", ...spec });
  await cdp.call("Input.dispatchKeyEvent", { type: "keyUp", ...spec });
  console.log(`KEY ${name}`);
}

const target = await pageTarget();
const cdp = await connect(target.webSocketDebuggerUrl);
let ok = false;
try {
  await cdp.call("Runtime.enable");
  if (cmd === "drill") {
    const domains = await cdp.call("Schema.getDomains");
    const names = (domains.domains || []).map((d) => d.name);
    const hasInput = names.includes("Input");
    console.log(JSON.stringify({ target: { id: target.id, title: target.title }, hasInput, pageDomains: names }, null, 2));
    if (!hasInput) throw new Error("Input domain missing on this page target");
    console.log("RESULT: PASS (read-only; no mouse or key events sent)");
    ok = true;
  } else if (cmd === "click") {
    const selector = opt("--selector");
    if (!selector) throw new Error("usage: click --selector css");
    await clickSelector(cdp, selector);
    ok = true;
  } else if (cmd === "move") {
    const x = Number(opt("--x")); const y = Number(opt("--y"));
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("usage: move --x n --y n");
    await mouse(cdp, "mouseMoved", x, y);
    console.log(`MOVE ${x},${y}`);
    ok = true;
  } else if (cmd === "insert" || cmd === "type") {
    if (!positional[1]) throw new Error(`usage: ${cmd} "text"`);
    await cdp.call("Input.insertText", { text: positional[1] });
    console.log(`INSERT ${positional[1].length} chars`);
    ok = true;
  } else if (cmd === "key") {
    if (!positional[1]) throw new Error("usage: key Enter");
    await pressKey(cdp, positional[1]);
    await sleep(50);
    ok = true;
  } else throw new Error(`unknown command ${cmd}; use drill | click | move | insert | type | key`);
} catch (e) {
  console.error("ERROR " + e.message);
} finally {
  await cdp.close();
}
process.exit(ok ? 0 : 1);
