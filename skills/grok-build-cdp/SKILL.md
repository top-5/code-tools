---
name: grok-build-cdp
description: Patch the installed Grok Build (Cursor) desktop app on Windows so every plain launch exposes Chrome DevTools Protocol on 127.0.0.1:9334, then run a read-only drill that proves the agent screen (composer, prompt editor, transcript) is reachable over CDP. Use when CDP is refused or down, after a Grok Build / Cursor update, or when an automation needs to read or drive the agent window. Windows only.
---

# Grok Build CDP: re-enable and verify

Grok Build is the Cursor desktop app (Windows install: `%LOCALAPPDATA%\Programs\cursor`, executable `Cursor.exe`).
Chromium inside it still has CDP, but the release build refuses `--remote-debugging-port`. This skill patches
one file, `resources\app\out\main.js`, so a plain launch listens on `127.0.0.1:9334`, and then verifies that the
agent screen is actually readable through that port.

Verified on Grok Build / Cursor **3.35.4** (commit `212f328b`, Electron 43.8.9), Windows 11, 2026-12.

Files:

- `scripts/Patch-GrokBuildCdp.ps1`: the patch, idempotent, with backup and `-Restore`
- `scripts/verify-cdp.ps1`: the drill (Windows PowerShell 5.1 or PowerShell 7, no Node needed)

## Why the stock app refuses CDP

1. **Electron fuse.** `Cursor.exe` carries the fuse `EnableNodeCliInspectArguments = off` (fuse string `111000001`
   in 3.35.4). At startup `main.js` looks for `--remote-debugging-port`, `--remote-debugging-pipe` or `--inspect*`
   and, when the fuse is off, shows "Can't Start … Release builds don't allow debugger switches" and exits.
   (3.32 builds printed "Debugger switches work only in development builds".)
2. **cdpPort gate.** Even with the port open, the app only tells its own windows about it when
   `developmentTooling` is on **and** `applicationName === "cursor-dev"`. Release builds fail both.
3. **`argv.json` is too late.** Putting `"remote-debugging-port": "9334"` in `%USERPROFILE%\.cursor\argv.json`
   does not open the port: the check in step 1 runs on the real command line, and Chromium reads the switch
   before that file is applied.

Read the fuse yourself (byte 3 of the fuse blob, `0` = off):

```powershell
node -e "const b=require('fs').readFileSync(process.env.LOCALAPPDATA+'/Programs/cursor/Cursor.exe');const i=b.indexOf('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX');const u=i+32;console.log([...b.subarray(u+2,u+2+b[u+1])].map(c=>String.fromCharCode(c)).join(''))"
```

## What the patch changes (exact, 3.35.4 names)

Identifiers are minified and change per build; the script matches by regex.

| # | Change | Before | After |
|---|---|---|---|
| 1 | exit gate off | `var fkt=Iyt(process.argv,e=>Xt.commandLine.hasSwitch(e));if(fkt!==void 0&&!b_()){…process.exit(1)}` | `…if(fkt!==void 0&&!b_()&&0 /*CDP-LAB exit*/){…}` |
| 2 | cdpPort gate off | `function pae({rawRemoteDebuggingPortSwitch:e,applicationName:t}){if(!(!Pt.developmentTooling\|\|t!=="cursor-dev"))return rMt(e)}` | `function pae({…}){return rMt(e) /*CDP-LAB cdpPort*/}` |
| 3 | default-on | `…}Cyt(Xt.commandLine,Fh,e=>process.stderr.write(\`Ignoring '${e}'…` | `…}/*CDP-LAB default-on*/(()=>{const c=Xt.commandLine,p=process.env.CURSOR_CDP_PORT\|\|"9334";p!=="0"&&!c.hasSwitch("remote-debugging-port")&&(c.appendSwitch("remote-debugging-port",p),c.hasSwitch("remote-allow-origins")\|\|c.appendSwitch("remote-allow-origins","http://127.0.0.1:"+p))})();Cyt(…` |
| 4 | flip | `developmentTooling:!1` | `developmentTooling:!0 /*CDP-LAB flip*/` (3.35.x: only Sentry DSN and sample rates) |

Change 3 is what makes a plain launch work: the app appends the switch to its own command line before Electron
starts, so Start menu, desktop shortcut, taskbar pin and `cursor://` links all get CDP. `CURSOR_CDP_PORT=<n>`
picks another port for one launch, `CURSOR_CDP_PORT=0` turns it off for that launch.
`Cursor.exe` is not modified; editing the fuse would break the executable's signature and is not needed.

The script also adds the two flags to shortcuts that point at `Cursor.exe` and to the `cursor://` URL handler.
The app rewrites that handler itself, so treat those as extras; change 3 is the real default.

## Procedure

1. **Patch.** The app may stay open; the patch only takes effect on the next cold start.

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File <skill>/scripts/Patch-GrokBuildCdp.ps1
   # options: -Port 9334   -NoShortcuts   -Restore
   ```

   It prints the version, the backup folder (`%LOCALAPPDATA%\grok-build-cdp\backup-<version>-<stamp>`),
   the edits made and the new SHA-256. "already patched" means nothing to do.

2. **Restart fully.** Quit every `Cursor.exe` process (check the tray), then start Grok Build normally.
   A running instance ignores the new file.

3. **Drill.**

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File <skill>/scripts/verify-cdp.ps1
   ```

   Five checks, each printed PASS or FAIL, exit code 0 only when all pass:

   | Check | What it proves |
   |---|---|
   | CDP endpoint answers | `GET /json/version` on the port; prints the `Cursor/<version>` user agent |
   | app window target listed | `GET /json/list` has the window page (`cursor-file://renderer/index.html` in 3.35.x, `workbench.html` in older builds) |
   | agent composer present | `[data-component="agent-composer"]` (older builds: `[data-composer-id]`) |
   | prompt editor reachable | the contenteditable prompt editor `.ui-prompt-input-editor__input` (older: `[data-lexical-editor]`) |
   | agent transcript readable | transcript rows `[data-react-transcript-row-kind]` / `[data-message-id]` or the conversation container |

   The drill only evaluates DOM queries. It never clicks, types or sends a prompt.
   Result on 3.35.4 with one agent chat open: `RESULT: PASS (5/5)`, 22 transcript rows.

## Update drill (after every Grok Build / Cursor update)

An update overwrites `main.js` and the shortcuts, so CDP goes away.

1. Update the app (from inside the app, or the installer from
   `https://www.cursor.com/api/download?platform=win32-x64-user&releaseTrack=latest`; the installer refuses to
   run while the app is open).
2. Run `Patch-GrokBuildCdp.ps1` again.
3. Restart fully, run `verify-cdp.ps1`. Done when it prints `RESULT: PASS`.

## When the script throws

It names the gate it could not find and writes nothing. Open `main.js` as text (one long line) and search:

| Gate | Search string |
|---|---|
| exit gate | `Release builds don't allow debugger switches` or `Debugger switches work only` |
| cdpPort gate | `rawRemoteDebuggingPortSwitch` |
| default-on anchor | `it works only in development builds` |

Adjust the matching regex in `Patch-GrokBuildCdp.ps1`, re-run, re-run the drill, and update the table above.

## Restore

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File <skill>/scripts/Patch-GrokBuildCdp.ps1 -Restore
```

copies the newest backup of `main.js` for the installed version back. Reinstalling the same version also
restores it. Remove the two flags from shortcut targets if you added them.

## Scope

- Windows user install only. macOS and Linux builds are not covered.
- CDP on `127.0.0.1` lets any local process read and drive the window, including the agent. Only patch machines
  where that is acceptable.
