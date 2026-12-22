#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(root, "skills", "code-screenshot", "scripts", "code-screenshot.mjs");
const argv = process.argv.slice(2);
const out = argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : path.join(os.tmpdir(), "code-window.png");
const extra = argv.filter((a) => a !== "--out" && a !== out);
const r = spawnSync(process.execPath, [script, "drill", "--out", out, ...extra], { stdio: "inherit" });
process.exit(r.status ?? 1);
