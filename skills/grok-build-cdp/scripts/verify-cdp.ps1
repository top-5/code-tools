<#
.SYNOPSIS
  Drill: prove that Grok Build's CDP endpoint is up and that the agent screen is reachable through it.
  Read-only: evaluates DOM queries, never clicks or types. Windows PowerShell 5.1 or PowerShell 7, no Node needed.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File verify-cdp.ps1 [-Port 9334]

  Exit 0 = PASS, 1 = at least one check failed.
#>
param([int]$Port = $(if ($env:CURSOR_CDP_PORT -and $env:CURSOR_CDP_PORT -ne '0') { [int]$env:CURSOR_CDP_PORT } else { 9334 }))
$ErrorActionPreference = 'Stop'
$base = "http://127.0.0.1:$Port"
$script:failed = 0; $script:total = 0
function Check([string]$name, [bool]$ok, [string]$detail = '') {
  $script:total++
  if (-not $ok) { $script:failed++ }
  Write-Output ("{0}  {1}{2}" -f $(if ($ok) { 'PASS' } else { 'FAIL' }), $name, $(if ($detail) { "  $detail" } else { '' }))
}

# Evaluate one expression in a page target over its CDP WebSocket and return the JSON value.
function Invoke-CdpEvaluate([string]$wsUrl, [string]$expression) {
  $ws = New-Object System.Net.WebSockets.ClientWebSocket
  $ct = [Threading.CancellationToken]::None
  $ws.ConnectAsync([Uri]$wsUrl, $ct).Wait(5000) | Out-Null
  $msg = @{ id = 1; method = 'Runtime.evaluate'; params = @{ expression = $expression; returnByValue = $true } } | ConvertTo-Json -Compress -Depth 5
  $bytes = [Text.Encoding]::UTF8.GetBytes($msg)
  $ws.SendAsync([ArraySegment[byte]]$bytes, 'Text', $true, $ct).Wait(5000) | Out-Null
  $buf = New-Object byte[] 65536
  $sb = New-Object Text.StringBuilder
  do {
    $r = $ws.ReceiveAsync([ArraySegment[byte]]$buf, $ct)
    if (-not $r.Wait(8000)) { throw 'CDP evaluate timed out' }
    [void]$sb.Append([Text.Encoding]::UTF8.GetString($buf, 0, $r.Result.Count))
  } while (-not $r.Result.EndOfMessage)
  $ws.CloseAsync('NormalClosure', '', $ct).Wait(2000) | Out-Null
  $d = $sb.ToString() | ConvertFrom-Json
  if ($d.error) { throw $d.error.message }
  if ($d.result.exceptionDetails) { throw $d.result.exceptionDetails.text }
  return $d.result.result.value
}

# What the agent screen looks like in Grok Build 3.35.x (the "glass" UI). Older Cursor builds used
# [data-composer-id] / [data-lexical-editor]; both are accepted so the drill works across builds.
$probe = @'
(() => {
  const q = (s) => document.querySelectorAll(s).length;
  const editor = document.querySelector('.ui-prompt-input-editor__input[contenteditable="true"], [data-lexical-editor="true"], .aislash-editor-input');
  return JSON.stringify({
    composer: q('[data-component="agent-composer"], [data-composer-id]'),
    editor: !!editor,
    editorText: editor ? (editor.innerText || "").trim().length : -1,
    transcriptRows: q('[data-react-transcript-row-kind], [data-message-id]'),
    conversation: q('[data-component="agent-conversation-tiling"], .conversations')
  });
})()
'@

# 1. endpoint
try {
  $v = Invoke-RestMethod "$base/json/version" -TimeoutSec 4
  $ua = [regex]::Match($v.'User-Agent', '(Cursor|Grok)[^ ]*/[\d.]+').Value
  Check 'CDP endpoint answers' $true "$base  $ua"
} catch {
  Check 'CDP endpoint answers' $false "$base is not answering. Patch applied? App fully restarted after patching?"
  Write-Output "`nRESULT: FAIL (1 of 1)"; exit 1
}

# 2. window target. 3.35.x loads the window from cursor-file://renderer/index.html; older builds used workbench.html.
# Windows PowerShell 5.1 hands a JSON array down the pipeline as one object; assign first, then filter.
$list = Invoke-RestMethod "$base/json/list" -TimeoutSec 4
$pages = @(@($list) | Where-Object { $_.type -eq 'page' -and $_.url -match '^(cursor|vscode)-file://renderer/|workbench\.html' })
Check 'app window target listed' ($pages.Count -gt 0) (($pages | ForEach-Object title) -join ', ')
if ($pages.Count -eq 0) { Write-Output "`nRESULT: FAIL ($script:failed of $script:total)"; exit 1 }

# 3-5. agent screen, best window wins (several windows may be open)
$best = $null
foreach ($p in $pages) {
  try { $r = (Invoke-CdpEvaluate $p.webSocketDebuggerUrl $probe) | ConvertFrom-Json } catch { Write-Output "note: $($p.title): $($_.Exception.Message)"; continue }
  if (-not $best -or ($r.composer + $r.transcriptRows) -gt ($best.composer + $best.transcriptRows)) { $best = $r }
}
if (-not $best) {
  Check 'agent screen readable over CDP' $false 'Runtime.evaluate failed on every window'
} else {
  Check 'agent composer present' ($best.composer -gt 0) "count=$($best.composer)"
  Check 'prompt editor reachable' ([bool]$best.editor) $(if ($best.editor) { "draft length=$($best.editorText)" } else { 'no contenteditable prompt editor' })
  Check 'agent transcript readable' ($best.transcriptRows -gt 0 -or $best.conversation -gt 0) "rows=$($best.transcriptRows) conversation=$($best.conversation)"
}

if ($script:failed) { Write-Output "`nRESULT: FAIL ($script:failed of $script:total)"; exit 1 }
Write-Output "`nRESULT: PASS ($script:total/$script:total)"; exit 0
