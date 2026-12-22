---
name: code-diagnostics
description: Read VS Code or Grok Build CDP diagnostics: Performance metrics, DOM counters, JS heap, tracing category count, Chromium process types, GPU strings, and renderer extras. Does not take a heap snapshot or print command lines.
---

# Code workbench: CDP diagnostics

```
scripts/code-diagnostics.mjs [--port n] [--window id|title]
scripts/code-diagnostics.mjs drill [--port n] [--window id|title]
```

## Upstream

- Performance.getMetrics: https://chromedevtools.github.io/devtools-protocol/tot/Performance/#method-getMetrics
- SystemInfo.getProcessInfo: https://chromedevtools.github.io/devtools-protocol/tot/SystemInfo/#method-getProcessInfo

## Limits

- A heap snapshot or process command line can contain private paths and tokens. This skill does not collect those.
