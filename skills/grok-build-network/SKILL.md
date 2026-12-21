---
name: grok-build-network
description: Record Grok Build renderer HTTP over CDP Network. Lists method, host, path, type, and status. Never prints headers, cookies, query strings, or bodies. Also dumps performance resource hosts. Use to see which requests the window itself makes. LLM API calls are outside this page target.
---

# Grok Build: renderer Network capture

Prerequisite: CDP is on (`grok-build-cdp` skill; `verify` passes). Node >= 22, no dependencies.

```
scripts/grok-build-network.mjs listen [--seconds 3] [--window id|title] [--port 9334]
scripts/grok-build-network.mjs resources
scripts/grok-build-network.mjs drill
```

Output is method, host, path, type, and status only. Query strings, headers, cookies, and bodies are omitted on purpose.

## Upstream

- Protocol overview: https://chromedevtools.github.io/devtools-protocol/
- Network: https://chromedevtools.github.io/devtools-protocol/tot/Network/
- Network.requestWillBeSent: https://chromedevtools.github.io/devtools-protocol/tot/Network/#event-requestWillBeSent
- Network.getResponseBody: https://chromedevtools.github.io/devtools-protocol/tot/Network/#method-getResponseBody
- Fetch (intercept, not used by this skill): https://chromedevtools.github.io/devtools-protocol/tot/Fetch/

## Verified on Windows 3.35.11 (2026-12-21)

- Page `Network.enable` works.
- A renderer image load to `marketplace.cursor-cdn.com` produced `Network.requestWillBeSent` and `Network.responseReceived` (GET, 200, `image/png`). `Network.getResponseBody` returned the PNG bytes. This skill does not print those bytes.
- Idle listen on the Grok Build page captured 0 requests.
- `performance.getEntriesByType("resource")` held 250 entries, all `img`, hosts `marketplace.cursor-cdn.com` and `cursor-cdn.com`. No LLM API host appeared in that renderer timeline.
- Browser-target `Network.enable` is not implemented.
- `/json/list` and `Target.getTargets` showed only the two page targets. No worker, service worker, or Node inspect target.
- `Fetch.enable` succeeds on the page. It pauses matching requests until the client continues them. This skill does not enable Fetch.

## What this means for LLM trajectories

Page Network can record **renderer** HTTP, including bodies, if a request actually happens in that page. On this build the agent window's resource timeline is marketplace images. Model calls are not in that page.

The LLM caller is the agent host daemon (`daemon.cjs`), using Node `undici` to `https://api2.cursor.sh`. Chromium `NetworkService` may also hold TLS to those API hosts, but it is not a CDP target, and page Network does not see those sockets. Trajectory text is already available from `grok-build-agent-host` (`reply`, session jsonl, `GetSessionBlobs`). Process map: [`docs/CDP-SURFACES.md`](../../docs/CDP-SURFACES.md).

## Drill

```bash
node <skill>/scripts/grok-build-network.mjs drill
```

## Limits

- `Network.getResponseBody` can return tokens and prompts if a sensitive request ever hits the renderer. This skill never calls it.
- Do not enable `Fetch` unless you will continue every paused request. A stuck pause stalls the window.
- Keep CDP on localhost. See `SECURITY.md`.
