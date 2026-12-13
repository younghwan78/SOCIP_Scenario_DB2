# Creates (or refreshes) the operator work folder for one project:
#   .\setup-workdir.ps1 -Dir D:\scenario-review-operator
# Copies the session files from examples/whatif-session and the scripts of this kit. An existing operator.env is
# kept; a new one is made from operator.env.example with REPO filled in and a generated OPERATOR_SECRET.
param([Parameter(Mandatory)][string]$Dir)
$ErrorActionPreference = 'Stop'
$kit = $PSScriptRoot
$repo = (Resolve-Path (Join-Path $kit '..\..\..')).Path
$examples = Join-Path $repo 'examples\whatif-session'
New-Item -ItemType Directory -Force (Join-Path $Dir '.claude\agents'), (Join-Path $Dir '.claude\commands'), (Join-Path $Dir 'logs') | Out-Null
Copy-Item (Join-Path $examples 'mcp.json') (Join-Path $Dir '.mcp.json') -Force
Copy-Item (Join-Path $examples 'scenario-reviewer.md') (Join-Path $Dir '.claude\agents\scenario-reviewer.md') -Force
Copy-Item (Join-Path $examples 'review-next.md') (Join-Path $Dir '.claude\commands\review-next.md') -Force
foreach ($f in 'start-api.ps1', 'run-review-next.ps1', 'watch-queue.ps1', 'peek_queue.py', 'operator-env.ps1',
           'check-notes.ps1', 'check_value_notes.py') {
  Copy-Item (Join-Path $kit $f) (Join-Path $Dir $f) -Force
}
$envFile = Join-Path $Dir 'operator.env'
if (Test-Path $envFile) { Write-Host "Kept existing $envFile"; return }
$bytes = New-Object byte[] 32
[System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
$secret = -join ($bytes | ForEach-Object { $_.ToString('x2') })
(Get-Content (Join-Path $kit 'operator.env.example')) | ForEach-Object {
  if ($_ -like 'REPO=*') { "REPO=$repo" } elseif ($_ -like 'OPERATOR_SECRET=*') { "OPERATOR_SECRET=$secret" } else { $_ }
} | Set-Content -Encoding UTF8 $envFile
Write-Host "Created $envFile - fill in PROJECT, REVIEW_ORIGIN and the DB URLs, then give the API the same OPERATOR_SECRET."
