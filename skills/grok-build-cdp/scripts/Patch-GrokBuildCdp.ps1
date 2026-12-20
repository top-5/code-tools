<#
.SYNOPSIS
  Re-enable Chrome DevTools Protocol (CDP) in the installed Grok Build / Cursor desktop app on Windows,
  so every plain launch listens on 127.0.0.1:<Port>. Idempotent; re-run after every app update.

.DESCRIPTION
  Grok Build (the Cursor app, installed under %LOCALAPPDATA%\Programs\cursor) ships Chromium's CDP, but
  resources\app\out\main.js refuses it in release builds. This script patches that one file:
    1. exit gate      startup exits when --remote-debugging-port is set and the Electron fuse
                      EnableNodeCliInspectArguments is off          -> condition forced false
    2. cdpPort gate   the app only reports the CDP port to its own windows for "cursor-dev" builds
                      -> always report the port
    3. default-on     the app appends --remote-debugging-port=<Port> itself before Electron starts,
                      unless the switch is already present (CURSOR_CDP_PORT=<n> overrides, =0 disables)
    4. developmentTooling:!1 -> !0   (3.35.x: only Sentry DSN / sample rates; kept for older builds
                      where it was the only gate)
  Minified identifiers change between builds, so every edit is matched by regex. If a gate is not found the
  script throws and names it; nothing is half-patched silently (the file is written once, after all edits).

  The original main.js is backed up next to the app data folder:
    %LOCALAPPDATA%\grok-build-cdp\backup-<version>-<stamp>\main.js
  Cursor.exe itself (the fuse) is never modified.

.PARAMETER Port
  CDP port, default 9334. Bound to 127.0.0.1 by Chromium.

.PARAMETER NoShortcuts
  Skip adding the flags to Start Menu / Desktop shortcuts and the cursor:// URL handler. The default-on
  edit (3) makes these unnecessary; they are a belt-and-braces extra.

.PARAMETER Restore
  Copy the newest backup of main.js for the installed version back into place.
#>
param([int]$Port = 9334, [switch]$NoShortcuts, [switch]$Restore)
$ErrorActionPreference = 'Stop'

$root = Join-Path $env:LOCALAPPDATA 'Programs\cursor'
$app  = Join-Path $root 'resources\app'
$main = Join-Path $app 'out\main.js'
if (-not (Test-Path $main)) { throw "Grok Build / Cursor not found at $root (expected resources\app\out\main.js)" }
$ver  = (Get-Content (Join-Path $app 'package.json') -Raw | ConvertFrom-Json).version
$stateDir = Join-Path $env:LOCALAPPDATA 'grok-build-cdp'

if ($Restore) {
  $bak = Get-ChildItem $stateDir -Directory -Filter "backup-$ver-*" -ErrorAction SilentlyContinue | Sort-Object Name | Select-Object -Last 1
  if (-not $bak) { throw "no backup for version $ver under $stateDir; reinstall the app to restore main.js" }
  Copy-Item (Join-Path $bak.FullName 'main.js') $main -Force
  "restored $main from $($bak.FullName)"
  return
}

$bakDir = Join-Path $stateDir ("backup-$ver-" + (Get-Date -Format 'yyyyMMddHHmmss'))
New-Item -ItemType Directory -Force $bakDir | Out-Null
Copy-Item $main (Join-Path $bakDir 'main.js')
"version=$ver backup=$bakDir"

$text = [IO.File]::ReadAllText($main)
$done = @()
if ($text.Contains('/*CDP-LAB')) {
  'main.js already patched'
} else {
  # 1. exit gate
  $exitRe = [regex]'(\w+)=(\w+)\(process\.argv,(\w+)=>(\w+)\.commandLine\.hasSwitch\(\3\)\);if\(\1!==void 0&&!(\w+)\(\)\)\{'
  if ($exitRe.IsMatch($text)) {
    $text = $exitRe.Replace($text, '$1=$2(process.argv,$3=>$4.commandLine.hasSwitch($3));if($1!==void 0&&!$5()&&0 /*CDP-LAB exit*/){', 1)
    $done += 'exit-gate'
  } elseif ($text.Contains("Release builds don't allow debugger switches") -or $text.Contains('Debugger switches work only')) {
    throw 'exit gate present but pattern not found - see SKILL.md "When the script throws"'
  } else { 'note: no exit gate in this build' }

  # 2. cdpPort gate
  $cdpRe = [regex]'function (\w+)\(\{rawRemoteDebuggingPortSwitch:(\w+),applicationName:(\w+)\}\)\{if\(!\(!(\w+)\.developmentTooling\|\|\3!=="cursor-dev"\)\)return (\w+)\(\2\)\}'
  if ($cdpRe.IsMatch($text)) {
    $text = $cdpRe.Replace($text, 'function $1({rawRemoteDebuggingPortSwitch:$2,applicationName:$3}){return $5($2) /*CDP-LAB cdpPort*/}', 1)
    $done += 'cdpPort-gate'
  } elseif ($text.Contains('rawRemoteDebuggingPortSwitch')) {
    throw 'cdpPort gate present but pattern not found - see SKILL.md "When the script throws"'
  } else { 'note: no cdpPort gate in this build' }

  # 3. default-on: inject right after the exit-gate block, before Electron is ready
  $injRe = [regex]'\}(\w+)\((\w+)\.commandLine,(\w+),(\w+)=>process\.stderr\.write\(`Ignoring'
  if ($injRe.IsMatch($text)) {
    $inj = '}/*CDP-LAB default-on*/(()=>{const c=$2.commandLine,p=process.env.CURSOR_CDP_PORT||"' + $Port + '";p!=="0"&&!c.hasSwitch("remote-debugging-port")&&(c.appendSwitch("remote-debugging-port",p),c.hasSwitch("remote-allow-origins")||c.appendSwitch("remote-allow-origins","http://127.0.0.1:"+p))})();$1($2.commandLine,$3,$4=>process.stderr.write(`Ignoring'
    $text = $injRe.Replace($text, $inj, 1)
    $done += 'default-on'
  } else { throw 'default-on anchor not found (the "Ignoring ... development builds" call) - see SKILL.md' }

  # 4. developmentTooling
  if ($text.Contains('developmentTooling:!1')) {
    $text = $text.Replace('developmentTooling:!1', 'developmentTooling:!0 /*CDP-LAB flip*/')
    $done += 'developmentTooling'
  }

  [IO.File]::WriteAllText($main, $text)
  "patched: $($done -join ', ')"
}
"sha256 $((Get-FileHash $main -Algorithm SHA256).Hash)"

if (-not $NoShortcuts) {
  $exe = Join-Path $root 'Cursor.exe'
  $flags = "--remote-debugging-port=$Port --remote-allow-origins=http://127.0.0.1:$Port"
  $sh = New-Object -ComObject WScript.Shell
  $dirs = @("$env:APPDATA\Microsoft\Windows\Start Menu\Programs", "$env:USERPROFILE\Desktop", "$env:APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar")
  foreach ($f in @(Get-ChildItem $dirs -Recurse -Filter *.lnk -ErrorAction SilentlyContinue)) {
    $l = $sh.CreateShortcut($f.FullName)
    if ($l.TargetPath -ieq $exe -and $l.Arguments -notmatch 'remote-debugging-port') {
      $l.Arguments = (($l.Arguments + ' ' + $flags).Trim()); $l.Save(); "shortcut: $($f.FullName)"
    }
  }
  $k = 'HKCU:\Software\Classes\cursor\shell\open\command'
  if (Test-Path $k) {
    $cur = (Get-ItemProperty $k).'(default)'
    if ($cur -notmatch 'remote-debugging-port') {
      Set-ItemProperty $k '(default)' ('"' + $exe + '" ' + $flags + ' --open-url -- "%1"'); 'protocol handler updated'
    }
  }
}
'Next: quit Grok Build completely (all Cursor.exe processes) and start it again, then run scripts\verify-cdp.mjs'
