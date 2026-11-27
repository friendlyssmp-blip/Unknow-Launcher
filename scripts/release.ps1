param(
  [ValidateSet('patch', 'minor', 'major')]
  [string]$Bump = 'patch'
)

$ErrorActionPreference = 'Stop'
Write-Host "Releasing Unknow Launcher ($Bump bump)..." -ForegroundColor Cyan
node scripts/release.mjs $Bump
if ($LASTEXITCODE -ne 0) {
  Write-Error "Release failed with exit code $LASTEXITCODE"
  exit $LASTEXITCODE
}
Write-Host "Release complete." -ForegroundColor Green
