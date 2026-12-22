# code-tools

Skills for scripting Code-family desktop editors over Chrome DevTools Protocol (CDP): VS Code, Grok Build / Cursor, and other Electron workbenches.

Generic `code-*` skills take `--port` and `--window`. If only one of 9333 or 9334 is up, they pick that port. Grok Build skills stay product-specific: the CDP patch, composer send, and agent host daemon.

## Skills

| Skill | What it does | Needs |
|---|---|---|
| [`vscode-cdp`](skills/vscode-cdp/SKILL.md) | Check stock VS Code CDP, usually `127.0.0.1:9333`. No patch. | VS Code launched with `--remote-debugging-port` |
| [`grok-build-cdp`](skills/grok-build-cdp/SKILL.md) | Version-aware CDP patch so Grok Build listens on `127.0.0.1:9334`, then verify the agent screen. | nothing |
| [`code-inventory`](skills/code-inventory/SKILL.md) | Version, targets, protocol domains, page schema. | CDP |
| [`code-screenshot`](skills/code-screenshot/SKILL.md) | PNG of a workbench window, or a clipped selector. | CDP |
| [`code-input`](skills/code-input/SKILL.md) | Mouse and keyboard over CDP `Input`. Drill is read-only. | CDP |
| [`code-runtime`](skills/code-runtime/SKILL.md) | Runtime bindings, Debugger, document-start scripts. | CDP |
| [`code-network`](skills/code-network/SKILL.md) | Renderer HTTP as host/path only. | CDP |
| [`code-screencast`](skills/code-screencast/SKILL.md) | JPEG frames from `Page.startScreencast`. | CDP |
| [`code-record`](skills/code-record/SKILL.md) | Periodic screenshots and optional ffmpeg MP4. | CDP |
| [`code-diagnostics`](skills/code-diagnostics/SKILL.md) | Performance, memory, process types, renderer extras. | CDP |
| [`grok-build-send`](skills/grok-build-send/SKILL.md) | Type a message into a Grok Build chat and press Send. | Grok CDP |
| [`grok-build-agent-host`](skills/grok-build-agent-host/SKILL.md) | List, watch, ask, and read Grok Build sessions over the daemon socket. | the app running |
| [`grok-build-inspect`](skills/grok-build-inspect/SKILL.md) | Read the Grok Build composer and transcript. | Grok CDP |
| [`grok-build-terminal`](skills/grok-build-terminal/SKILL.md) | Open, type into, and clip-screenshot the Grok Build terminal. | Grok CDP |

This repo was previously `top-5/grok-build-cdp`. GitHub redirects the old URL.

## Install

```bash
npx skills add top-5/code-tools
```

## Use without an agent

```bash
node skills/vscode-cdp/scripts/vscode-cdp.mjs drill --port 9333
node skills/code-inventory/scripts/code-inventory.mjs drill --port 9333 --window "Visual Studio Code"
node skills/code-screenshot/scripts/code-screenshot.mjs drill --out %TEMP%\code-window.png --port 9334

node skills/grok-build-cdp/scripts/grok-build-cdp.mjs verify
node skills/grok-build-send/scripts/grok-build-send.mjs targets
node skills/grok-build-agent-host/scripts/grok-build-agent-host.mjs drill
```

Patch catalog: [`patches/catalog.json`](patches/catalog.json). Examples: [`examples/`](examples/README.md). CDP surfaces: [`docs/CDP-SURFACES.md`](docs/CDP-SURFACES.md). Security: [`SECURITY.md`](SECURITY.md). Upstream protocol: https://chromedevtools.github.io/devtools-protocol/

## Notes

- Keep CDP and the Grok Build daemon socket on localhost.
- Not affiliated with Microsoft, Cursor, or Grok Build.

## License

MIT
