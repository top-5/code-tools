#!/usr/bin/env node
// code-runtime: Runtime / Debugger hooks on a Code-family workbench renderer.
// Works on VS Code and Grok Build / Cursor. Node >= 22, no dependencies.
// Drill installs a temporary binding, calls it, then removes it. It does not click or type.
//
//   node code-runtime.mjs drill [--window id|title] [--port n]
//   node code-runtime.mjs eval "document.title" [--port n] [--window id|title]

import { arg, connect, evaluate, pageTarget, resolvePort } from "./cdp.mjs";

const argv = process.argv.slice(2);
const VALUE_OPTS = new Set(["--port", "--window"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE_OPTS.has(argv[i - 1]));
const cmd = positional[0] ?? "drill";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const port = await resolvePort(arg(argv, "--port"));
const target = await pageTarget(port, arg(argv, "--window"));
const cdp = await connect(target.webSocketDebuggerUrl);
let ok = false;
const BINDING = "codeRuntimeSkillProbe";
try {
  await cdp.call("Runtime.enable");
  if (cmd === "eval") {
    if (!positional[1]) throw new Error('usage: eval "expression"');
    console.log(JSON.stringify(await evaluate(cdp, positional[1]), null, 2));
    ok = true;
  } else if (cmd === "drill") {
    const title = await evaluate(cdp, "document.title");
    const dbg = await cdp.call("Debugger.enable");
    await cdp.call("Page.enable");
    const added = await cdp.call("Page.addScriptToEvaluateOnNewDocument", { source: "window.__codeRuntimeSkill = 1;" });
    await cdp.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: added.identifier });
    await cdp.call("Runtime.addBinding", { name: BINDING });
    await evaluate(cdp, `window.${BINDING} && window.${BINDING}("hook-ok")`);
    await sleep(200);
    const calls = cdp.events.filter((e) => e.method === "Runtime.bindingCalled" && e.params?.name === BINDING);
    await cdp.call("Runtime.removeBinding", { name: BINDING });
    const compiled = await cdp.call("Runtime.compileScript", { expression: "1+1", sourceURL: "code-runtime-skill.js", persistScript: false });
    console.log(JSON.stringify({
      port,
      title,
      debuggerId: dbg.debuggerId ?? null,
      newDocumentScript: added.identifier,
      bindingCalls: calls.map((e) => e.params?.payload),
      compileScript: Boolean(compiled),
    }, null, 2));
    if (!calls.length) throw new Error("Runtime.bindingCalled did not fire");
    console.log("RESULT: PASS");
    ok = true;
  } else throw new Error(`unknown command ${cmd}; use drill | eval`);
} catch (e) {
  try { await cdp.call("Runtime.removeBinding", { name: BINDING }); } catch { /* already gone */ }
  console.error("ERROR " + e.message);
} finally {
  await cdp.close();
}
process.exit(ok ? 0 : 1);
