#!/usr/bin/env node
// code-timeline-recovery: read Code-family local file History (Timeline).
// Node >= 22, no dependencies. Windows and Linux.
//
//   node code-timeline-recovery.mjs roots
//   node code-timeline-recovery.mjs find --path fragment [--history dir] [--app name]
//   node code-timeline-recovery.mjs list --path file [--history dir] [--app name]
//   node code-timeline-recovery.mjs show --path file [--index n] [--history dir] [--app name]
//   node code-timeline-recovery.mjs restore --path file --out dest [--index n] [--history dir] [--app name]
//   node code-timeline-recovery.mjs drill

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const argv = process.argv.slice(2);
const VALUE = new Set(["--path", "--history", "--app", "--index", "--out"]);
const positional = argv.filter((a, i) => !a.startsWith("--") && !VALUE.has(argv[i - 1]));
const cmd = positional[0] ?? "roots";
const opt = (n, d) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };

const home = os.homedir();
const appData = process.env.APPDATA || path.join(home, "AppData", "Roaming");

function candidateRoots() {
  if (process.platform === "win32") {
    return [
      { app: "code", dir: path.join(appData, "Code", "User", "History") },
      { app: "insiders", dir: path.join(appData, "Code - Insiders", "User", "History") },
      { app: "cursor", dir: path.join(appData, "Cursor", "User", "History") },
      { app: "codium", dir: path.join(appData, "VSCodium", "User", "History") },
      { app: "server", dir: path.join(home, ".vscode-server", "data", "User", "History") },
    ];
  }
  return [
    { app: "code", dir: path.join(home, ".config", "Code", "User", "History") },
    { app: "insiders", dir: path.join(home, ".config", "Code - Insiders", "User", "History") },
    { app: "cursor", dir: path.join(home, ".config", "Cursor", "User", "History") },
    { app: "codium", dir: path.join(home, ".config", "VSCodium", "User", "History") },
    { app: "server", dir: path.join(home, ".vscode-server", "data", "User", "History") },
  ];
}

function existingRoots() {
  const history = opt("--history");
  if (history) return [{ app: "custom", dir: path.resolve(history) }];
  const app = opt("--app");
  return candidateRoots().filter((r) => (!app || r.app === app) && fs.existsSync(r.dir));
}

function decodeResource(resource) {
  try {
    const u = new URL(resource);
    let p = decodeURIComponent(u.pathname);
    if (/^\/[A-Za-z]:\//.test(p)) p = p.slice(1);
    return p.replace(/\//g, path.sep);
  } catch {
    return decodeURIComponent(String(resource));
  }
}

function norm(p) {
  return path.resolve(p).replace(/\\/g, "/").toLowerCase();
}

function readEntries(dir) {
  const file = path.join(dir, "entries.json");
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  return { dir, file, resource: data.resource, path: decodeResource(data.resource), entries: data.entries ?? [] };
}

function scan(fragment) {
  const needle = String(fragment).replace(/\\/g, "/").toLowerCase();
  const hits = [];
  for (const root of existingRoots()) {
    for (const name of fs.readdirSync(root.dir)) {
      const dir = path.join(root.dir, name);
      const entriesFile = path.join(dir, "entries.json");
      if (!fs.existsSync(entriesFile)) continue;
      let rec;
      try { rec = readEntries(dir); } catch { continue; }
      const hay = `${rec.path} ${rec.resource}`.replace(/\\/g, "/").toLowerCase();
      if (hay.includes(needle)) hits.push({ app: root.app, history: root.dir, ...rec });
    }
  }
  return hits;
}

function pickHit(filePath) {
  const hits = scan(filePath);
  const exact = hits.filter((h) => norm(h.path) === norm(filePath));
  const chosen = exact.length ? exact : hits;
  if (!chosen.length) throw new Error(`no history for ${filePath}`);
  if (chosen.length > 1 && !exact.length) {
    throw new Error(`several history folders match ${filePath}; pass a fuller --path`);
  }
  return chosen[0];
}

function entryAt(entries, index) {
  if (!entries.length) throw new Error("history folder has no entries");
  const i = index < 0 ? entries.length + index : index;
  if (i < 0 || i >= entries.length) throw new Error(`index ${index} out of range 0..${entries.length - 1}`);
  return { i, entry: entries[i] };
}

let ok = false;
try {
  if (cmd === "roots") {
    const roots = existingRoots().map((r) => ({
      ...r,
      folders: fs.readdirSync(r.dir).filter((n) => fs.existsSync(path.join(r.dir, n, "entries.json"))).length,
    }));
    console.log(JSON.stringify({ roots }, null, 2));
  } else if (cmd === "find") {
    const fragment = opt("--path");
    if (!fragment) throw new Error("usage: find --path fragment");
    const hits = scan(fragment).map((h) => ({
      app: h.app, dir: h.dir, path: h.path, resource: h.resource, entries: h.entries.length,
      latest: h.entries.at(-1) ?? null,
    }));
    console.log(JSON.stringify({ fragment, hits }, null, 2));
  } else if (cmd === "list" || cmd === "show" || cmd === "restore") {
    const filePath = opt("--path");
    if (!filePath) throw new Error(`usage: ${cmd} --path file`);
    const hit = pickHit(filePath);
    if (cmd === "list") {
      console.log(JSON.stringify({
        app: hit.app, dir: hit.dir, path: hit.path,
        entries: hit.entries.map((e, i) => ({ i, id: e.id, source: e.source, timestamp: e.timestamp })),
      }, null, 2));
    } else {
      const { i, entry } = entryAt(hit.entries, Number(opt("--index", -1)));
      const src = path.join(hit.dir, entry.id);
      if (!fs.existsSync(src)) throw new Error(`snapshot missing: ${src}`);
      if (cmd === "show") {
        process.stdout.write(fs.readFileSync(src));
      } else {
        const dest = opt("--out");
        if (!dest) throw new Error("usage: restore --path file --out dest");
        fs.mkdirSync(path.dirname(path.resolve(dest)), { recursive: true });
        fs.copyFileSync(src, dest);
        console.log(JSON.stringify({ restored: path.resolve(dest), from: src, index: i, timestamp: entry.timestamp }, null, 2));
      }
    }
  } else if (cmd === "drill") {
    const roots = existingRoots();
    if (!roots.length) throw new Error("no local History directory found");
    let parsed = 0;
    for (const root of roots) {
      for (const name of fs.readdirSync(root.dir)) {
        const entriesFile = path.join(root.dir, name, "entries.json");
        if (!fs.existsSync(entriesFile)) continue;
        readEntries(path.dirname(entriesFile));
        parsed += 1;
        break;
      }
    }
    if (!parsed) throw new Error("History directories exist but no entries.json parsed");
    console.log(JSON.stringify({ roots: roots.map((r) => r.dir), parsed }, null, 2));
    console.log("RESULT: PASS");
  } else {
    throw new Error(`unknown command ${cmd}; use roots | find | list | show | restore | drill`);
  }
  ok = true;
} catch (e) {
  console.error("ERROR " + e.message);
}
process.exit(ok ? 0 : 1);
