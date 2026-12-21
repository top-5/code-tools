#!/usr/bin/env node
// Read-only CDP status for the installed Grok Build app.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const script = path.join(root, "skills", "grok-build-cdp", "scripts", "grok-build-cdp.mjs");

for (const cmd of ["status", "latest", "inspect"]) {
  const r = spawnSync(process.execPath, [script, cmd], { stdio: "inherit" });
  if (r.status) process.exit(r.status ?? 1);
}
