#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(root, "skills", "grok-build-cdp-inventory", "scripts", "grok-build-cdp-inventory.mjs");
const r = spawnSync(process.execPath, [script, "drill"], { stdio: "inherit" });
process.exit(r.status ?? 1);
