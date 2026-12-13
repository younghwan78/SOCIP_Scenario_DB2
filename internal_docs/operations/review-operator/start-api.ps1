# Runs the ScenarioDB API on this PC in the in-house review configuration: authentication off (recorder ID),
# What-if review conversations on for PROJECT, answered by one operator session. Use it only when this PC hosts
# the API; an API deployed elsewhere gets the same four SCENARIO_DB_* variables instead.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'operator-env.ps1')
$c = Read-OperatorEnv $PSScriptRoot
foreach ($k in 'DATABASE_URL', 'REVIEW_DATABASE_URL') { if (-not $c[$k]) { throw "operator.env: $k is empty" } }
$env:SCENARIO_DB_DATABASE_URL = $c.DATABASE_URL
$env:SCENARIO_DB_MUTATION_AUTH_DISABLED = 'true'
$env:SCENARIO_DB_REVIEW_DATABASE_URL = $c.REVIEW_DATABASE_URL
$env:SCENARIO_DB_REVIEW_DECLARED_IDS = 'true'
$env:SCENARIO_DB_REVIEW_OPERATOR = (@{ $c.PROJECT = $c.OPERATOR_SECRET } | ConvertTo-Json -Compress)
$apiHost = if ($c.API_HOST) { $c.API_HOST } else { '127.0.0.1' }
$apiPort = if ($c.API_PORT) { $c.API_PORT } else { '18000' }
Set-Location $c.REPO
# Creates review_threads / review_turns or adds columns from newer versions; never changes existing rows.
& .\.venv\Scripts\python.exe -m scenario_db.api.services.conversation_store
if ($LASTEXITCODE) { throw "review DB provisioning failed (exit $LASTEXITCODE)" }
& .\.venv\Scripts\uvicorn.exe scenario_db.api.app:app --host $apiHost --port $apiPort
