# Shared by the operator scripts: reads operator.env (KEY=VALUE lines, # comments) next to the calling script.
function Read-OperatorEnv([string]$Dir) {
  $path = Join-Path $Dir 'operator.env'
  if (-not (Test-Path $path)) { throw "operator.env not found in $Dir (run setup-workdir.ps1 first)" }
  $c = @{}
  foreach ($line in Get-Content $path) {
    $t = $line.Trim()
    if (-not $t -or $t.StartsWith('#')) { continue }
    $k, $v = $t -split '=', 2
    $c[$k.Trim()] = "$v".Trim()
  }
  foreach ($k in 'REPO', 'PROJECT', 'OPERATOR_SECRET', 'REVIEW_ORIGIN') {
    if (-not $c[$k]) { throw "operator.env: $k is empty" }
  }
  if ($c.OPERATOR_SECRET.Length -lt 24) { throw 'operator.env: OPERATOR_SECRET must be 24+ characters' }
  if (-not $c.MODEL) { $c.MODEL = 'haiku' }
  return $c
}
