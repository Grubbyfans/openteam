$ErrorActionPreference = 'Stop'
$node = (Get-Command node -CommandType Application -ErrorAction Stop).Source
$candidate = Join-Path $env:ProgramFiles 'nodejs\node.exe'
if (Test-Path -LiteralPath $candidate) { $node = $candidate }
& $node (Join-Path $PSScriptRoot 'openteam-deploy.mjs') start
exit $LASTEXITCODE
