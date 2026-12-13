# Answers one queued question with a fresh headless Claude Code session (the Claude Code login of this PC; no
# model API key). The session may only use the four review MCP tools and the scenario-reviewer subagent.
#   .\run-review-next.ps1                  # parent model from operator.env (haiku)
#   .\run-review-next.ps1 -Model sonnet    # parent on Sonnet; the subagent stays on haiku
param([string]$Model = '', [string]$Out = '')
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'operator-env.ps1')
$c = Read-OperatorEnv $PSScriptRoot
if (-not $Model) { $Model = $c.MODEL }
$env:REVIEW_BRIDGE_PATH = (Resolve-Path (Join-Path $c.REPO 'scripts\review_mcp.py')).Path
$env:REVIEW_ORIGIN = $c.REVIEW_ORIGIN
$env:REVIEW_PROJECT = $c.PROJECT
$env:REVIEW_SUBJECT = '_operator'
$env:REVIEW_SESSION_SECRET = $c.OPERATOR_SECRET
Set-Location $PSScriptRoot
$tools = 'mcp__scenario-review__claim_review,mcp__scenario-review__read_review,mcp__scenario-review__calculate_review,mcp__scenario-review__submit_review,Task,Agent'
$cli = @('-p', '/review-next', '--model', $Model, '--strict-mcp-config', '--mcp-config', '.mcp.json',
  '--allowedTools', $tools,
  '--disallowedTools', 'Bash,PowerShell,Edit,Write,Read,Glob,Grep,WebFetch,WebSearch,NotebookEdit',
  '--output-format', 'stream-json', '--verbose')
$ErrorActionPreference = 'Continue'  # claude may write progress to stderr
if ($Out) {
  New-Item -ItemType Directory -Force (Split-Path $Out) | Out-Null
  claude @cli | Tee-Object -FilePath $Out
} else {
  claude @cli
}
