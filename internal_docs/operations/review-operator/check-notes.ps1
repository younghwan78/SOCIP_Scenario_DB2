# Checks that the definitions attached to review values (review_surface.STAGE_NOTES) still match the engine:
#   .\check-notes.ps1                                   # every variant of PROJECT
#   .\check-notes.ps1 uc-cam-recording-e2600/cam-rec-r1-uhd120
# Needs DATABASE_URL (main ScenarioDB DB) in operator.env. Exit code 1 when a note is out of date.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'operator-env.ps1')
$c = Read-OperatorEnv $PSScriptRoot
if (-not $c.DATABASE_URL) { throw 'operator.env: DATABASE_URL is empty' }
$env:SCENARIO_DB_DATABASE_URL = $c.DATABASE_URL
$ErrorActionPreference = 'Continue'
& (Join-Path $c.REPO '.venv\Scripts\python.exe') (Join-Path $PSScriptRoot 'check_value_notes.py') --project $c.PROJECT @args
exit $LASTEXITCODE
