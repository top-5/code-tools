---
name: code-network
description: Record VS Code or Grok Build renderer HTTP over CDP Network. Lists method, host, path, type, and status. Never prints headers, cookies, query strings, or bodies.
---

# Code workbench: renderer Network capture

```
scripts/code-network.mjs listen [--seconds 3] [--window id|title] [--port n]
scripts/code-network.mjs resources
scripts/code-network.mjs drill
```

## Upstream

- Network: https://chromedevtools.github.io/devtools-protocol/tot/Network/
- Network.requestWillBeSent: https://chromedevtools.github.io/devtools-protocol/tot/Network/#event-requestWillBeSent

## Limits

- Page Network sees renderer HTTP only.
- `Network.getResponseBody` can return tokens. This skill never calls it.
- Keep CDP on localhost. See `SECURITY.md`.
