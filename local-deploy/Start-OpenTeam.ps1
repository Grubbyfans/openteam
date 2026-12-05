$ErrorActionPreference = 'Stop'
$node = 'C:\Program Files\nodejs\node.exe'
$cli = Join-Path $env:APPDATA 'npm\node_modules\@afumu\openteamcli\openteamcli.mjs'
try {
  $status = Invoke-RestMethod 'http://127.0.0.1:19305/status' -TimeoutSec 2
  if ($status.daemonVersion) { $status | ConvertTo-Json -Depth 6; exit 0 }
  throw 'Port 19305 is occupied by another service'
} catch {
  if (Get-NetTCPConnection -LocalPort 19305 -State Listen -ErrorAction SilentlyContinue) { throw 'Port 19305 occupied; inspect before starting' }
}
Start-Process -FilePath $node -ArgumentList @(('"'+(Join-Path $PSScriptRoot 'start-daemon.mjs')+'"'), ('"'+$cli+'"')) -WindowStyle Hidden -WorkingDirectory $PSScriptRoot -RedirectStandardOutput (Join-Path $PSScriptRoot 'daemon.stdout.log') -RedirectStandardError (Join-Path $PSScriptRoot 'daemon.stderr.log')
for ($i=0; $i -lt 20; $i++) {
  Start-Sleep -Milliseconds 250
  try { Invoke-RestMethod 'http://127.0.0.1:19305/status' -TimeoutSec 1 | ConvertTo-Json -Depth 6; exit 0 } catch {}
}
throw 'Daemon did not start; inspect local-deploy/daemon.stderr.log'
