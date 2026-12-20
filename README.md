# grok-build-cdp

Re-enable Chrome DevTools Protocol (CDP) in the Grok Build desktop app on Windows, and verify that the agent
screen is reachable through it.

Grok Build (the Cursor app) ships Chromium's CDP, but the release build refuses `--remote-debugging-port`:
the Electron fuse `EnableNodeCliInspectArguments` is off, so the app exits with "Release builds don't allow
debugger switches", and even with the port open the app hides it from its own windows unless it is a
`cursor-dev` build. This repo patches `resources\app\out\main.js` so every plain launch listens on
`127.0.0.1:9334`, then runs a read-only drill over CDP.

## Install the skill

```bash
npx skills add top-5/grok-build-cdp
```

The skill lands in your agent's skills folder as `grok-build-cdp`. Ask the agent to "enable CDP in Grok Build
and verify the agent screen", or run the scripts yourself.

## Use without an agent

```powershell
# 1. patch (backup goes to %LOCALAPPDATA%\grok-build-cdp\)
powershell -NoProfile -ExecutionPolicy Bypass -File skills\grok-build-cdp\scripts\Patch-GrokBuildCdp.ps1

# 2. quit Grok Build completely and start it again

# 3. drill
powershell -NoProfile -ExecutionPolicy Bypass -File skills\grok-build-cdp\scripts\verify-cdp.ps1
```

Expected drill output on 3.35.4:

```
PASS  CDP endpoint answers  http://127.0.0.1:9334  Cursor/3.35.4
PASS  app window target listed  Grok Build
PASS  agent composer present  count=1
PASS  prompt editor reachable  draft length=0
PASS  agent transcript readable  rows=22 conversation=1

RESULT: PASS (5/5)
```

Re-run the patch after every app update: the installer overwrites `main.js`.

Full explanation, exact before/after code, the update drill and restore steps:
[`skills/grok-build-cdp/SKILL.md`](skills/grok-build-cdp/SKILL.md).

## Notes

- Verified on Grok Build / Cursor 3.35.4, Windows 11. The patch matches minified code by regex and stops with
  the name of the gate it cannot find when a build changes shape.
- `Cursor.exe` is not modified.
- CDP on localhost lets any local process read and drive the window. Patch only machines where that is fine.
- Not affiliated with or endorsed by the makers of Grok Build or Cursor.

## License

MIT
