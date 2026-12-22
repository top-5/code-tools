---
name: vscode-cdp
description: Check that stock VS Code has Chrome DevTools Protocol on localhost, usually 9333. Enable it with --remote-debugging-port or the argv.json key remote-debugging-port; no main.js patch. Use before code-inventory, code-screenshot, or other generic CDP skills against a VS Code window.
---

# VS Code: CDP status

Stock VS Code is an Electron app. Launch it with `--remote-debugging-port` and CDP answers on localhost. This skill does not patch files.

```
scripts/vscode-cdp.mjs status [--port 9333]
scripts/vscode-cdp.mjs drill [--port 9333]
```

## Enable

Two ways. Both need a full VS Code quit and start. Reload Window is not enough.

### Persistent: `argv.json`

VS Code reads runtime arguments from `argv.json` on every launch. `remote-debugging-port` is one of the supported keys.

| OS | File |
|---|---|
| Windows | `%USERPROFILE%\.vscode\argv.json` |
| Linux / macOS | `~/.vscode/argv.json` |
| Insiders | `~/.vscode-insiders/argv.json` |
| Portable | `$VSCODE_PORTABLE/argv.json` |

Command Palette: **Preferences: Configure Runtime Arguments**.

Set the port as a **string**:

```json
{
  "remote-debugging-port": "9333"
}
```

A JSON number (`9333` without quotes) is ignored. VS Code 1.151.1 applies the key only when the value is a non-empty string, or boolean `true`.

Keep the other keys already in the file (`crash-reporter-id`, and so on). Restart VS Code, then run `status`.

Verified on Windows 11, VS Code 1.151.1, 2026-12-21: after a process restart, CDP was still on `127.0.0.1:9333` because `%USERPROFILE%\.vscode\argv.json` contained `"remote-debugging-port": "9333"`.

`remote-allow-origins` is not an `argv.json` key. Use it on the command line when a client needs that origin.

### One launch: command line

```bash
code --remote-debugging-port=9333 --remote-allow-origins=http://127.0.0.1:9333
```

If VS Code is already running, a second `code ...` usually hands off to the existing process and does not open the port. Quit first, or rely on `argv.json`.

If VS Code is already running with the flag or the `argv.json` key, `status` confirms the port.

Grok Build / Cursor refuse `--remote-debugging-port` until the `grok-build-cdp` patch. `"remote-debugging-port"` in `~/.cursor/argv.json` does not open that port. That app uses 9334.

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
- VS Code CLI and runtime arguments: https://code.visualstudio.com/docs/configure/command-line
- Discovery: `http://127.0.0.1:9333/json/version` and `/json/list`

## Drill

```bash
node <skill>/scripts/vscode-cdp.mjs drill --port 9333
```

## Limits

- Keep CDP on localhost. See `SECURITY.md`.
- Several VS Code windows share one CDP port. Pass `--window`.
- Do not apply the Grok Build `main.js` patch to VS Code.
- `argv.json` `"remote-debugging-port"` must be the string `"9333"`. A number is ignored.
