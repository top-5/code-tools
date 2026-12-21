#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(root, "skills", "grok-build-terminal", "scripts", "grok-build-terminal.mjs");
const argv = process.argv.slice(2);
const out = argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : "";

const args = out ? ["drill", "--out", out] : ["state"];
const r = spawnSync(process.execPath, [script, ...args], { stdio: "inherit" });
process.exit(r.status ?? 1);
