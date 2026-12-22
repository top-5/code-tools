---
name: code-inventory
description: Inventory a live VS Code or Grok Build CDP endpoint. Lists /json/version, /json/list, protocol domains, the page schema, and whether Extensions and browser-target Network are implemented. Read-only.
---

# Code workbench: CDP inventory

```
scripts/code-inventory.mjs [--port n] [--window id|title]
scripts/code-inventory.mjs drill [--port n] [--window id|title]
```

If `--port` is omitted, the script uses 9334 or 9333 when only one is up.

## Upstream

- Protocol: https://chromedevtools.github.io/devtools-protocol/
- Schema.getDomains: https://chromedevtools.github.io/devtools-protocol/tot/Schema/#method-getDomains

## Verified

- Grok Build 3.35.11 on 9334: two page targets.
- VS Code 1.151.1 on 9333: workbench pages plus webview iframes and workers.
- Both page schemas included Runtime, Input, Network, Page. `Extensions.getExtensions` and browser-target `Network.enable` were missing.

## Drill

```bash
node <skill>/scripts/code-inventory.mjs drill --port 9333 --window "Visual Studio Code"
```
