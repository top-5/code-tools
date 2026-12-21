---
name: grok-build-cdp
description: Patch the installed Grok Build (Cursor) desktop app on Windows or Linux so every plain launch exposes Chrome DevTools Protocol on 127.0.0.1:9334, then run a read-only drill that proves the agent screen (composer, prompt editor, transcript) is reachable over CDP. Version-aware JSON catalog covers recent 3.30, 3.32 and 3.35 builds and follows the latest published release. Use when CDP is refused or down, after a Grok Build / Cursor update, or when an automation needs to read or drive the agent window.
---

# Grok Build CDP: re-enable and verify

Grok Build is the Cursor desktop app. Chromium inside it still has CDP, but the release build refuses
`--remote-debugging-port`. This skill patches one file, `resources/app/out/main.js`, so a plain launch listens
on `127.0.0.1:9334`, and then verifies that the agent screen is readable through that port.

Upstream protocol: https://chromedevtools.github.io/devtools-protocol/
Live catalog after the patch: `http://127.0.0.1:9334/json/protocol`
Discovery: `http://127.0.0.1:9334/json/version` and `/json/list`

Patches live in a structured JSON catalog, `patches/catalog.json` (also copied at the repo root). Each family
holds the gate regexes, UI selectors, and agent-host schema for that line of builds. A new published version
is supported as soon as its `main.js` still matches a family; add a version row, or a new family if the gates
changed.

One script, Node >= 22, no dependencies, Windows and Linux:

```
scripts/grok-build-cdp.mjs status | latest | inspect | patch | verify | drill | restore     [--port 9334] [--app <install dir>]
```

Verified:

| OS | Build | Install | Result |
|---|---|---|---|
| Windows 11 | 3.35.4 (`212f328b`) | `%LOCALAPPDATA%\Programs\cursor` | `verify` PASS 5/5 on the signed-in daily window |
| Windows 11 | 3.35.11 (`5f33098f`) | `%LOCALAPPDATA%\Programs\cursor` | `inspect` PASS, `patch` applied on the daily install |
| Linux extract | 3.35.11 (`5f33098f`) | extracted deb `usr/share/cursor` | `inspect` PASS, `patch` PASS on the extracted tree |
| Linux (Ubuntu 24.04, Xvfb) | 3.35.11 (`5f33098f`) | extracted AppImage | `drill` PASS for CDP and window; agent checks need a signed-in profile |
| Lab copies | 3.32.10, 3.30.14 | unpatched `main.js` backups | catalog gates match uniquely |

## Why the stock app refuses CDP

1. **Electron fuse.** The executable carries the fuse `EnableNodeCliInspectArguments = off` (fuse string
   `111000001`). At startup `main.js` looks for `--remote-debugging-port`, `--remote-debugging-pipe` or
   `--inspect*` and, when the fuse is off, reports "Release builds don't allow debugger switches" and exits.
   (3.32 builds printed "Debugger switches work only in development builds".)
2. **cdpPort gate.** Even with the port open, the app only tells its own windows about it when
   `developmentTooling` is on **and** `applicationName === "cursor-dev"`. Release builds fail both.
3. **`argv.json` is too late.** `"remote-debugging-port"` in `~/.cursor/argv.json` does not open the port: the
   check in step 1 runs on the real command line, and Chromium reads the switch before that file is applied.

Read the fuse (Windows `Cursor.exe`, Linux the `cursor` binary); byte 3 is `EnableNodeCliInspectArguments`:

```bash
node -e "const b=require('fs').readFileSync(process.argv[1]);const i=b.indexOf('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX');const u=i+32;console.log([...b.subarray(u+2,u+2+b[u+1])].map(c=>String.fromCharCode(c)).join(''))" <path-to-cursor-binary>
```

## Catalog

`patches/catalog.json` is schema 1:

| Field | Meaning |
|---|---|
| `latest` | last published version checked, commit, download API |
| `families[]` | `id`, version `match` regex, `gates[]`, `ui` selectors, `agentHost` schema |
| `versions[]` | known builds, family id, what was inspected or verified |

`inspect` resolves the family by installed version, then by gate shape if the version is newer than the catalog.
`latest` asks `https://cursor.com/api/download?platform=win32-x64-user&releaseTrack=stable` (`linux-x64` on Linux)
and reports whether that published version is already listed.

When a new build ships:

1. `node <skill>/scripts/grok-build-cdp.mjs latest`
2. Extract or install it, then `inspect --app <dir>`
3. If every gate matches, add a `versions[]` row. If a gate is present but unmatched, add or edit a family.

## What the patch changes

Identifiers are minified and change per build; they may contain `$` (Linux 3.35.11 uses `$h`, `A_`). The script
matches by the catalog regex, requires exactly one match per gate, and writes nothing if a gate is present but unmatched.

| # | Change | Before (Windows 3.35.4) | After |
|---|---|---|---|
| 1 | exit gate off | `var fkt=Iyt(process.argv,e=>Xt.commandLine.hasSwitch(e));if(fkt!==void 0&&!b_()){…process.exit(1)}` | `…if(fkt!==void 0&&!b_()&&0 /*CDP-LAB exit*/){…}` |
| 2 | cdpPort gate off | `function pae({rawRemoteDebuggingPortSwitch:e,applicationName:t}){if(!(!Pt.developmentTooling\|\|t!=="cursor-dev"))return rMt(e)}` | `function pae({…}){return rMt(e) /*CDP-LAB cdpPort*/}` |
| 3 | default-on | `…}Cyt(Xt.commandLine,Fh,e=>process.stderr.write(\`Ignoring '${e}'…` | `…}/*CDP-LAB default-on*/(()=>{const c=Xt.commandLine,p=process.env.CURSOR_CDP_PORT\|\|"9334";p!=="0"&&!c.hasSwitch("remote-debugging-port")&&(c.appendSwitch("remote-debugging-port",p),c.hasSwitch("remote-allow-origins")\|\|c.appendSwitch("remote-allow-origins","http://127.0.0.1:"+p))})();Cyt(…` |
| 4 | flip | `developmentTooling:!1` | `developmentTooling:!0 /*CDP-LAB flip*/` (3.35.x: only Sentry DSN and sample rates) |

Linux 3.35.11 has the same four shapes with different names (`Nyt`, `A_`, `Tae`, `uMt`, `Dyt`, `$h`).
3.32 uses a comma-expression exit gate. 3.30.14 only needed the `developmentTooling` flip.

Change 3 makes a plain launch work: the app appends the switch to its own command line before Electron starts,
so shortcuts, menu launchers, `.desktop` files and `cursor://` links all get CDP. `CURSOR_CDP_PORT=<n>` picks
another port for one launch, `CURSOR_CDP_PORT=0` turns it off. The executable is not modified.

Backups: `%LOCALAPPDATA%\grok-build-cdp\backup-<version>-<stamp>\main.js` on Windows,
`~/.local/share/grok-build-cdp/…` on Linux.

## Procedure

1. **Check.** `status` prints installed version, catalog family, patch state, CDP, and published latest.
   `inspect` dry-runs the gates.

   ```bash
   node <skill>/scripts/grok-build-cdp.mjs status
   node <skill>/scripts/grok-build-cdp.mjs inspect
   ```

2. **Patch.** The app may stay open; the patch takes effect on the next cold start.

   ```bash
   node <skill>/scripts/grok-build-cdp.mjs patch
   ```

   Default install dirs: Windows `%LOCALAPPDATA%\Programs\cursor`; Linux `/usr/share/cursor`, `/opt/cursor`,
   `/opt/Cursor`, `~/.local/share/cursor`. Otherwise pass `--app <dir>`. An AppImage must be extracted first
   (`./Cursor.AppImage --appimage-extract`); the app dir is `squashfs-root/usr/share/cursor`.

3. **Restart fully.** Quit every app process, then start Grok Build normally.

4. **Verify** (read-only, never clicks or types):

   ```bash
   node <skill>/scripts/grok-build-cdp.mjs verify
   ```

   | Check | What it proves |
   |---|---|
   | CDP endpoint answers | `GET /json/version`; prints the `Cursor/<version>` user agent |
   | app window target listed | `GET /json/list` has the window page (`cursor-file://renderer/index.html` on Windows 3.35.x, `workbench.html` on Linux 3.35.x and older builds); the title shows `· CDP <port>` once the app sees its own port |
   | agent composer present | `[data-component="agent-composer"]` (older builds: `[data-composer-id]`) |
   | prompt editor reachable | `.ui-prompt-input-editor__input[contenteditable="true"]` (older: `[data-lexical-editor]`) |
   | agent transcript readable | `[data-react-transcript-row-kind]` / `[data-message-id]` rows or the conversation container |

   The drill polls up to 45 s for the UI to mount. A profile that is not signed in shows the Log In screen
   (`[data-component="logged-out-glass-screen"]`); the drill says so and fails the agent checks.

## Drill on a throwaway profile

`drill` patches, launches the app with a fresh `--user-data-dir` and no other flags (proving default-on),
runs `verify`, then stops only that instance. Your daily window stays untouched. On Linux it needs a display
(`DISPLAY=:0`, or Xvfb: `Xvfb :99 & DISPLAY=:99 node … drill`); an extracted archive whose `chrome-sandbox`
is not root:4755 is launched with `--no-sandbox`. A fresh profile is logged out, so the full 5/5 needs
`verify` against a signed-in window.

Windows result, signed-in daily window:

```
PASS  CDP endpoint answers  127.0.0.1:9334  Cursor/3.35.4
PASS  app window target listed  Grok Build
PASS  agent composer present  count=1
PASS  prompt editor reachable  draft length=0
PASS  agent transcript readable  rows=20 conversation=1
RESULT: PASS (5/5)
```

Linux result, fresh profile on 3.35.11:

```
PASS  CDP endpoint answers  127.0.0.1:9334  Cursor/3.35.11
PASS  app window target listed  …/workbench/workbench.html
FAIL  agent screen readable over CDP  the window shows the Log In screen; sign in, then run verify again
```

## Update drill (after every Grok Build / Cursor update)

An update overwrites `main.js`, so CDP goes away. Update, run `latest` and `inspect`, run `patch`, restart fully, run `verify`.

## When `patch` throws

It names the gate and writes nothing. Search `main.js` (one long line) as text:

| Gate | Search string |
|---|---|
| exit gate | `Release builds don't allow debugger switches` or `Debugger switches work only` |
| cdpPort gate | `rawRemoteDebuggingPortSwitch` |
| default-on anchor | `it works only in development builds` (the call right after the exit-gate block) |

Compare with the catalog family, adjust the regex in `patches/catalog.json`, re-run `inspect`, `patch` and `verify`.

## Restore

`node <skill>/scripts/grok-build-cdp.mjs restore` copies back the newest backup for the installed version.
Reinstalling the same version also restores `main.js`.

## Scope

- CDP on `127.0.0.1` lets any local process read and drive the window, including the agent. Patch only
  machines where that is acceptable.
- macOS is not covered.
