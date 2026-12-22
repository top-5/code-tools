---
name: vscode-cdp
description: Check that stock VS Code has Chrome DevTools Protocol on localhost, usually 9333. VS Code accepts --remote-debugging-port; no main.js patch. Use before code-inventory, code-screenshot, or other generic CDP skills against a VS Code window.
---

# VS Code: CDP status

Stock VS Code is an Electron app. Launch it with `--remote-debugging-port` and CDP answers on localhost. This skill does not patch files.

```
scripts/vscode-cdp.mjs status [--port 9333]
scripts/vscode-cdp.mjs drill [--port 9333]
```

## Enable

Quit VS Code, then start it with a localhost debugging port:

```bash
code --remote-debugging-port=9333 --remote-allow-origins=http://127.0.0.1:9333
```

If VS Code is already running with that flag, `status` confirms the port.

Grok Build / Cursor refuse that flag until the `grok-build-cdp` patch. That app uses port 9334.

## After CDP is up

Use the generic skills with `--port 9333 --window <title>`:

- [`code-inventory`](../code-inventory/SKILL.md)
- [`code-screenshot`](../code-screenshot/SKILL.md)
- [`code-input`](../code-input/SKILL.md)
- [`code-runtime`](../code-runtime/SKILL.md)
- [`code-network`](../code-network/SKILL.md)
- [`code-screencast`](../code-screencast/SKILL.md)
- [`code-record`](../code-record/SKILL.md)
- [`code-diagnostics`](../code-diagnostics/SKILL.md)

VS Code `/json/list` includes workbench pages plus webview iframes and workers. Agent panels live in those webviews, not in a Grok-style workbench composer.

## Upstream

- Protocol: https://chromedevtools.github.io/devtools-protocol/
- Discovery: `http://127.0.0.1:9333/json/version` and `/json/list`

## Drill

```bash
node <skill>/scripts/vscode-cdp.mjs drill --port 9333
```

## Limits

- Keep CDP on localhost. See `SECURITY.md`.
- Several VS Code windows share one CDP port. Pass `--window`.
- Do not apply the Grok Build `main.js` patch to VS Code.
