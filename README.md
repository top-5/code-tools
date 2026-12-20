# grok-build-cdp

Re-enable Chrome DevTools Protocol (CDP) in the Grok Build desktop app on Windows and Linux, and verify that
the agent screen is reachable through it.

Grok Build (the Cursor app) ships Chromium's CDP, but the release build refuses `--remote-debugging-port`:
the Electron fuse `EnableNodeCliInspectArguments` is off, so the app exits with "Release builds don't allow
debugger switches", and even with the port open the app hides it from its own windows unless it is a
`cursor-dev` build. This repo patches `resources/app/out/main.js` so every plain launch listens on
`127.0.0.1:9334`, then runs a read-only drill over CDP.

## Install the skill

```bash
npx skills add top-5/grok-build-cdp
```

The skill lands in your agent's skills folder as `grok-build-cdp`. Ask the agent to "enable CDP in Grok Build
and verify the agent screen", or run the script yourself.

## Send a message

With CDP on, the second skill grok-build-send types into the visible chat and presses Send:

```bash
node skills/grok-build-send/scripts/grok-build-send.mjs send "your message" --new-chat
```

## Use without an agent

Node >= 22, no dependencies.

```bash
node skills/grok-build-cdp/scripts/grok-build-cdp.mjs patch    # backup kept; idempotent
# quit Grok Build completely and start it again
node skills/grok-build-cdp/scripts/grok-build-cdp.mjs verify   # the drill
node skills/grok-build-cdp/scripts/grok-build-cdp.mjs drill    # patch + throwaway-profile launch + verify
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

Re-run `patch` after every app update: the installer overwrites `main.js`.

Full explanation, exact before/after code, the update drill and restore steps:
[`skills/grok-build-cdp/SKILL.md`](skills/grok-build-cdp/SKILL.md).

## Notes

- Verified on Windows 11 with 3.35.4 and on Ubuntu 24.04 with 3.35.11. The patch matches minified code by
  regex and stops, naming the gate, when a build changes shape.
- The app executable is not modified.
- CDP on localhost lets any local process read and drive the window. Patch only machines where that is fine.
- Not affiliated with or endorsed by the makers of Grok Build or Cursor.

## License

MIT
