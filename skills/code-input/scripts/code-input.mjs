#!/usr/bin/env node
// code-input: mouse and keyboard on a Code-family workbench over CDP.
// Works on VS Code and Grok Build / Cursor. Node >= 22, no dependencies.
// Drill is read-only. click / type / key / insert change the live UI.
//
//   node code-input.mjs drill [--window id|title] [--port n]
//   node code-input.mjs click --selector css
//   node code-input.mjs move --x n --y n
//   node code-input.mjs insert "text"
//   node code-input.mjs key Enter
//   node code-input.mjs type "text"

import { arg, connect, evaluate, pageTarget, resolvePort } from "./cdp.mjs";

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port", "--window", "--selector", "--x", "--y"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "drill";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

const port = await resolvePort(arg(argv, "--port"));
const target = await pageTarget(port, arg(argv, "--window"));
const cdp = await connect(target.webSocketDebuggerUrl);
let ok = false;
try {
  await cdp.call("Runtime.enable");
  if (cmd === "drill") {
    const domains = await cdp.call("Schema.getDomains");
    const names = (domains.domains || []).map((d) => d.name);
    const hasInput = names.includes("Input");
    console.log(JSON.stringify({ port, target: { id: target.id, title: target.title }, hasInput, pageDomains: names }, null, 2));
    if (!hasInput) throw new Error("Input domain missing on this page target");
    console.log("RESULT: PASS (read-only; no mouse or key events sent)");
    ok = true;
  } else if (cmd === "click") {
    const selector = arg(argv, "--selector");
    if (!selector) throw new Error("usage: click --selector css");
    await clickSelector(cdp, selector);
    ok = true;
  } else if (cmd === "move") {
    const x = Number(arg(argv, "--x")); const y = Number(arg(argv, "--y"));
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
