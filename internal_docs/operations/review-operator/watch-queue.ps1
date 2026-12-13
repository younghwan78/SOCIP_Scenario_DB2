# Operator auto-worker: checks the review DB every few seconds and, when a question waits (or a lease expired),
# runs run-review-next.ps1 once. An idle queue costs no model usage. One instance per project. Stop with Ctrl+C.
#   .\watch-queue.ps1                       # check the DB every 10 s
#   .\watch-queue.ps1 -NoPeek -IntervalSec 120
#       no DB access from this PC: start a session every 2 minutes; an empty queue still costs one short turn
param([int]$IntervalSec = 10, [switch]$NoPeek, [int]$KeepLogDays = 14)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'operator-env.ps1')
$c = Read-OperatorEnv $PSScriptRoot
$python = Join-Path $c.REPO '.venv\Scripts\python.exe'
if (-not $NoPeek) {
  if (-not $c.REVIEW_DATABASE_URL) { throw 'operator.env: REVIEW_DATABASE_URL is empty (or use -NoPeek)' }
  $env:REVIEW_DATABASE_URL = $c.REVIEW_DATABASE_URL
}
$logs = Join-Path $PSScriptRoot 'logs'
New-Item -ItemType Directory -Force $logs | Out-Null
# Logs hold users' questions and answers: keep them only as long as needed.
Get-ChildItem $logs -Filter '*.jsonl' | Where-Object LastWriteTime -lt (Get-Date).AddDays(-$KeepLogDays) | Remove-Item
$mutex = New-Object System.Threading.Mutex($false, "Global\ScenarioDbReviewWatcher-$($c.PROJECT)")
if (-not $mutex.WaitOne(0)) { Write-Host "watch-queue.ps1 for $($c.PROJECT) is already running."; exit 0 }
# Windows PowerShell 5.1 turns native stderr into errors under Stop; the loop handles failures itself.
$ErrorActionPreference = 'Continue'
Write-Host "$(Get-Date -Format T) watching $($c.PROJECT) (model $($c.MODEL))"
try {
  while ($true) {
    $waiting = 1
    if (-not $NoPeek) {
      $n = & $python (Join-Path $PSScriptRoot 'peek_queue.py') $c.PROJECT 2>$null
      if ($LASTEXITCODE) { Write-Host "$(Get-Date -Format T) review DB check failed; retrying in 30 s"; Start-Sleep 30; continue }
      $waiting = [int]("0" + "$n".Trim())
    }
    if ($waiting -gt 0) {
      $log = Join-Path $logs ('review-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '.jsonl')
      Write-Host "$(Get-Date -Format T) waiting=$waiting -> claude, log $log"
      try {
        & (Join-Path $PSScriptRoot 'run-review-next.ps1') -Out $log | Out-Null
        Write-Host "$(Get-Date -Format T) done (exit $LASTEXITCODE)"
      } catch { Write-Host "$(Get-Date -Format T) run failed: $_"; Start-Sleep 30 }
    }
    if ($NoPeek -or $waiting -eq 0) { Start-Sleep -Seconds $IntervalSec }
  }
} finally { $mutex.ReleaseMutex() }
