$ErrorActionPreference = 'Stop'
$trialRoot = (Resolve-Path '.skywork/paseo-orchestration/2026-11-25-agent-ui/m1-trial').Path
$package = (Resolve-Path 'paseo-plugins/agent-ui').Path
$destination = Join-Path $trialRoot 'race-plugin'
if (Test-Path -LiteralPath $destination) { throw 'The trial copy must use a new directory.' }
[IO.Directory]::CreateDirectory($destination) | Out-Null
foreach ($file in 'index.client.tsx','package.json','tsconfig.json','client','server','shared') {
  Copy-Item -LiteralPath (Join-Path $package $file) -Destination $destination -Recurse
}
Copy-Item -LiteralPath (Join-Path $package 'tests/fixtures/race-entry.ts') -Destination (Join-Path $destination 'index.server.ts')
$manifest = Get-Content -LiteralPath (Join-Path $package 'paseo-plugin.json') -Raw | ConvertFrom-Json
$manifest.id = 'agent-ui-race-trial'
$manifest | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $destination 'paseo-plugin.json') -Encoding utf8
$env:npm_config_cache = Join-Path (Split-Path -Parent $trialRoot) 'm1-npm-cache'
Push-Location $destination
try {
  npm.cmd install --omit=dev --no-package-lock --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org/
  if ($LASTEXITCODE -ne 0) { throw "Trial dependency install exited $LASTEXITCODE" }
} finally {
  Pop-Location
}
