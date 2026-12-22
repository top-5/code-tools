// Shared CDP helpers for Code-family editors: VS Code, Grok Build / Cursor, and other Electron workbenches.
// Copied into each generic skill so `npx skills add` stays self-contained.

export const WINDOW_URL = /workbench\.html|^(cursor|vscode)-file:\/\/renderer\//;

export function arg(argv, name, fallback) {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : fallback;
}

export async function probePort(port) {
  try {
    const version = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(1500) })).json();
    return { port, version };
  } catch {
    return null;
  }
}

export async function resolvePort(explicit) {
  if (explicit !== undefined && explicit !== null && explicit !== "") return Number(explicit);
  const hits = (await Promise.all([9334, 9333].map(probePort))).filter(Boolean);
  if (hits.length === 1) return hits[0].port;
  if (hits.length > 1) {
    throw new Error("CDP is up on both 9334 and 9333; pass --port 9334 for Grok Build or --port 9333 for VS Code");
  }
  throw new Error("no CDP endpoint on 127.0.0.1:9334 or :9333");
}

export async function listWorkbenchPages(port) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(4000) })).json();
  return list.filter((t) => t.type === "page" && WINDOW_URL.test(t.url || ""));
}

export async function pageTarget(port, want) {
  const pages = await listWorkbenchPages(port);
  if (!pages.length) throw new Error(`no workbench window on CDP port ${port}`);
  if (want) {
    const hit = pages.find((p) => p.id === want || (p.title || "").includes(want) || (p.url || "").includes(want));
    if (!hit) throw new Error(`no CDP window matching ${want}`);
    return hit;
  }
  const grok = pages.filter((p) => /Grok Build/i.test(p.title || ""));
  if (grok.length === 1) return grok[0];
  if (pages.length === 1) return pages[0];
  const titles = pages.map((p) => p.title || p.id).join(" | ");
  throw new Error(`several workbench windows on port ${port}; pass --window with one of: ${titles}`);
}

export function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let id = 0;
    const pending = new Map();
    const events = [];
    ws.onopen = () => resolve({
      events,
      call(method, params = {}) {
        return new Promise((res, rej) => {
          const i = ++id;
          pending.set(i, { res, rej });
          ws.send(JSON.stringify({ id: i, method, params }));
          setTimeout(() => { if (pending.delete(i)) rej(new Error(`${method} timed out`)); }, 15000);
        });
      },
      close: () => new Promise((r) => {
        if (ws.readyState === WebSocket.CLOSED) return r();
        ws.addEventListener("close", () => r(), { once: true });
        if (ws.readyState === WebSocket.CLOSING) return;
        try { ws.close(); } catch { r(); }
      }),
    });
    ws.onerror = () => reject(new Error("CDP WebSocket error"));
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.method) events.push(d);
      const p = d.id && pending.get(d.id);
      if (!p) return;
      pending.delete(d.id);
      d.error ? p.rej(new Error(d.error.message)) : p.res(d.result);
    };
  });
}

export async function evaluate(cdp, expression) {
  const r = await cdp.call("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + " " + (r.exceptionDetails.exception?.description ?? ""));
  return r.result.value;
}

export async function tryCall(cdp, method, params) {
  try { return { ok: true, result: await cdp.call(method, params) }; }
  catch (e) { return { ok: false, error: e.message }; }
}
