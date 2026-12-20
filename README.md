# grok-build-cdp

Skills for scripting the Grok Build desktop app: open Chrome DevTools Protocol (CDP), check the agent screen,
send a message through the window, and talk to the agent host daemon directly.

## Skills

| Skill | What it does | Needs |
|---|---|---|
| [`grok-build-cdp`](skills/grok-build-cdp/SKILL.md) | Patches the installed app so every plain launch listens for CDP on `127.0.0.1:9334`, then runs a read-only drill proving the agent screen (composer, prompt editor, transcript) is reachable. Windows and Linux. | nothing |
| [`grok-build-send`](skills/grok-build-send/SKILL.md) | Types a message into the chat on screen and presses Send over CDP, even when the window is unfocused. Refuses to overwrite a draft or click while generating, and confirms the new user row. | CDP |
| [`grok-build-agent-host`](skills/grok-build-agent-host/SKILL.md) | Talks to the agent host daemon over its local socket: list sessions, watch turns, attach to a session. Full protocol in [`PROTOCOL.md`](skills/grok-build-agent-host/PROTOCOL.md). `SendMessage` is accepted; on 3.35.4 the outside turn did not complete. | the app running |

## Install

```bash
npx skills add top-5/grok-build-cdp
```

All three skills are installed. Ask the agent, for example, to "enable CDP in Grok Build and verify the agent
screen", "send this message to the Grok Build chat", or "list Grok Build sessions and watch their turns".

## Use without an agent

Node >= 22, no dependencies.

```bash
# 1. CDP
node skills/grok-build-cdp/scripts/grok-build-cdp.mjs patch    # backup kept; idempotent
# quit Grok Build completely and start it again
node skills/grok-build-cdp/scripts/grok-build-cdp.mjs verify   # the drill

# 2. send through the window
node skills/grok-build-send/scripts/grok-build-send.mjs send "your message" --new-chat

# 3. agent host daemon
node skills/grok-build-agent-host/scripts/grok-build-agent-host.mjs drill
node skills/grok-build-agent-host/scripts/grok-build-agent-host.mjs sessions --all
node skills/grok-build-agent-host/scripts/grok-build-agent-host.mjs attach <sessionId>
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
`cursor-dev` build. The patch edits `resources/app/out/main.js` only. Re-run `patch` after every app update,
because the installer overwrites that file.

## Notes

- Verified on Windows 11 with 3.35.4 and on Ubuntu 24.04 with 3.35.11 (CDP). The agent host drill ran on Windows.
- The app executable is not modified.
- CDP on localhost, and the daemon socket for your user, let local processes read and drive the agent. Use
  these skills only on machines where that is acceptable.
- Not affiliated with or endorsed by the makers of Grok Build or Cursor.

## License

MIT
