---
name: grok-build-cdp-inventory
description: Inventory the live Grok Build CDP endpoint. Lists /json/version, /json/list, /json/protocol domains, the page Schema.getDomains set, and whether Extensions and browser-target Network are implemented. Read-only. Use after an app update or before writing a new CDP skill.
---

# Grok Build: CDP inventory

Prerequisite: CDP is on (`grok-build-cdp` skill). Node >= 22, no dependencies.

```
scripts/grok-build-cdp-inventory.mjs [--port 9334]
scripts/grok-build-cdp-inventory.mjs drill
```

Read-only. Does not click, type, or send.

## Upstream

- Protocol overview: https://chromedevtools.github.io/devtools-protocol/
- Schema.getDomains: https://chromedevtools.github.io/devtools-protocol/tot/Schema/#method-getDomains
- Extensions: https://chromedevtools.github.io/devtools-protocol/tot/Extensions/
- HTTP discovery endpoints used by Chromium: `/json/version`, `/json/list`, `/json/protocol`

`/json/protocol` is the catalog Chromium advertises. `Schema.getDomains` on the page target is the set that target actually implements. Those two lists differ on Grok Build.

## Verified on Windows 3.35.11 (2026-12-21)

- `/json/version`: Chrome 150, protocol 1.3
- `/json/list`: two `page` targets (`Grok Build`, `Notifications`)
- `/json/protocol`: 57 domains, including `Extensions`, `Network`, `Fetch`, `Input`, `Runtime`
- Page `Schema.getDomains`: 35 domains, including `Runtime`, `Debugger`, `Network`, `Input`, `Page`
- `Extensions.getExtensions` and `Extensions.loadUnpacked`: not implemented on the page or browser target
- Browser-target `Network.enable`: not implemented

## Drill

```bash
node <skill>/scripts/grok-build-cdp-inventory.mjs drill
```

## Limits

- Inventory does not load extensions, intercept traffic, or close targets.
- `Browser.close` and `Target.closeTarget` can kill windows. This skill does not call them.
