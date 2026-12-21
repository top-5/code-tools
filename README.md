# grok-build-cdp

Skills for scripting the Grok Build desktop app: open Chrome DevTools Protocol (CDP), pick a window and chat,
send a message through the window, and talk to the agent host daemon from another process.

## Skills

| Skill | What it does | Needs |
|---|---|---|
| [`grok-build-cdp`](skills/grok-build-cdp/SKILL.md) | Version-aware JSON catalog of CDP patches for recent 3.30 / 3.32 / 3.35 builds. Patches the installed app so every plain launch listens for CDP on `127.0.0.1:9334`, then runs a read-only drill proving the agent screen is reachable. Follows the latest published release when the gates still match. Windows and Linux. | nothing |
| [`grok-build-send`](skills/grok-build-send/SKILL.md) | Lists CDP windows and sidebar chats, switches to a named session, types a message, and presses Send. Refuses to overwrite a draft or click while generating, and confirms the new user row. Optional `--no-switch`, `--queue`, and `--force`. | CDP |
| [`grok-build-agent-host`](skills/grok-build-agent-host/SKILL.md) | Talks to the agent host daemon over its local socket: list sessions, watch turns, send to a session id, and retrieve the assistant reply out of process. Full protocol in [`PROTOCOL.md`](skills/grok-build-agent-host/PROTOCOL.md). | the app running |
| [`grok-build-terminal`](skills/grok-build-terminal/SKILL.md) | Opens the in-app terminal, types into the xterm, and screenshots just that terminal surface. | CDP |
| [`grok-build-inspect`](skills/grok-build-inspect/SKILL.md) | Reads composer, generating state, transcript rows, and sidebar chats. Does not click or type. | CDP |
| [`grok-build-screenshot`](skills/grok-build-screenshot/SKILL.md) | Writes a PNG of the window, or clips one CSS selector. | CDP |
| [`grok-build-input`](skills/grok-build-input/SKILL.md) | Mouse and keyboard over CDP `Input`. Drill is read-only. | CDP |
| [`grok-build-cdp-inventory`](skills/grok-build-cdp-inventory/SKILL.md) | Lists version, targets, protocol domains, and the page schema. | CDP |
| [`grok-build-runtime`](skills/grok-build-runtime/SKILL.md) | Runtime bindings, Debugger, and document-start scripts. | CDP |
| [`grok-build-network`](skills/grok-build-network/SKILL.md) | Renderer HTTP as host/path only. No headers or bodies. | CDP |
| [`grok-build-screencast`](skills/grok-build-screencast/SKILL.md) | JPEG frames from `Page.startScreencast`, with a screenshot heartbeat. | CDP |
| [`grok-build-record`](skills/grok-build-record/SKILL.md) | Periodic screenshots and optional ffmpeg MP4. | CDP |
| [`grok-build-diagnostics`](skills/grok-build-diagnostics/SKILL.md) | Performance, memory, process types, renderer extras. | CDP |

Patch catalog: [`patches/catalog.json`](patches/catalog.json). Examples: [`examples/`](examples/README.md). CDP surfaces: [`docs/CDP-SURFACES.md`](docs/CDP-SURFACES.md). Screencast and diagnostics: [`docs/SCREENCAST.md`](docs/SCREENCAST.md). Security: [`SECURITY.md`](SECURITY.md). Upstream protocol: https://chromedevtools.github.io/devtools-protocol/

## Install

```bash
npx skills add top-5/grok-build-cdp
```

All skills in `skills/` are installed. Ask the agent, for example, to "enable CDP in Grok Build and verify the agent
screen", "send this message to the Grok Build chat", "ask that Grok Build session and bring the reply back",
"open the Grok Build terminal and screenshot just that pane", or "inventory the Grok Build CDP domains".

## Use without an agent

Node >= 22, no dependencies.

```bash
# 1. CDP, version-aware
node skills/grok-build-cdp/scripts/grok-build-cdp.mjs latest
node skills/grok-build-cdp/scripts/grok-build-cdp.mjs inspect
node skills/grok-build-cdp/scripts/grok-build-cdp.mjs patch    # backup kept; idempotent
# quit Grok Build completely and start it again
node skills/grok-build-cdp/scripts/grok-build-cdp.mjs verify   # the drill

# 2. CDP target + send through the window
node skills/grok-build-send/scripts/grok-build-send.mjs targets
node skills/grok-build-send/scripts/grok-build-send.mjs send "your message" --session <sessionId> --wait-reply 120

# 3. agent host daemon, no window switch
node skills/grok-build-agent-host/scripts/grok-build-agent-host.mjs drill
node skills/grok-build-agent-host/scripts/grok-build-agent-host.mjs sessions --all
node skills/grok-build-agent-host/scripts/grok-build-agent-host.mjs create --workspace .
node skills/grok-build-agent-host/scripts/grok-build-agent-host.mjs ask <sessionId> "your message"
node skills/grok-build-agent-host/scripts/grok-build-agent-host.mjs reply <sessionId>

node examples/cdp/run.mjs
node examples/send/run.mjs
node examples/agent-host/run.mjs
node examples/terminal/run.mjs
node examples/inspect/run.mjs
node examples/screenshot/run.mjs
node examples/input/run.mjs
node examples/inventory/run.mjs
node examples/runtime/run.mjs
node examples/network/run.mjs
node examples/screencast/run.mjs
node examples/record/run.mjs
node examples/diagnostics/run.mjs
```

`verify` on a signed-in Windows 3.35.4 window:

```
PASS  CDP endpoint answers  127.0.0.1:9334  Cursor/3.35.4
PASS  app window target listed  Grok Build
PASS  agent composer present  count=1
PASS  prompt editor reachable  draft length=0
PASS  agent transcript readable  rows=20 conversation=1

RESULT: PASS (5/5)
```

On Linux 3.35.11 the same patch opens CDP; a fresh profile stops at the Log In screen, and the drill says so.

## Why the CDP patch is needed

Grok Build (the Cursor app) ships Chromium's CDP, but the release build refuses `--remote-debugging-port`:
the Electron fuse `EnableNodeCliInspectArguments` is off, so the app exits with "Release builds don't allow
debugger switches", and even with the port open the app hides it from its own windows unless it is a
`cursor-dev` build. The patch edits `resources/app/out/main.js` only. Re-run `inspect` and `patch` after every
app update, because the installer overwrites that file.

## Notes

- Verified on Windows 11 with 3.35.4 (CDP, window send, agent-host ask/reply). Windows 3.35.11 daily install: catalog inspect PASS and patch applied. Extracted Linux 3.35.11: catalog inspect and patch. The agent host drill ran on Windows.
- The app executable is not modified.
- CDP on localhost, and the daemon socket for your user, let local processes read and drive the agent. Use
  these skills only on machines where that is acceptable. Details: [`SECURITY.md`](SECURITY.md).
- Not affiliated with or endorsed by the makers of Grok Build or Cursor.

## License

MIT
