#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(root, "skills", "grok-build-record", "scripts", "grok-build-record.mjs");
const out = process.argv[2] || path.join(os.tmpdir(), "gb-record");
const r = spawnSync(process.execPath, [script, "drill", "--out", out], { stdio: "inherit" });
process.exit(r.status ?? 1);
