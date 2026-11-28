# Compiles the standalone updater with the .NET Framework compiler that ships
# with Windows, so CI needs no extra SDK and the artifact stays tiny.
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$output = Join-Path $root 'dist'
New-Item -ItemType Directory -Force -Path $output | Out-Null

$compiler = @(
  "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe",
  "$env:WINDIR\Microsoft.NET\Framework\v4.0.30319\csc.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $compiler) {
  throw 'The .NET Framework compiler (csc.exe) was not found on this machine.'
}

$arguments = @(
  '/nologo',
  '/target:winexe',
  '/platform:anycpu',
  '/optimize+',
  "/out:$output\UnknowLauncher-Updater.exe",
  '/r:System.dll',
  '/r:System.Core.dll',
  '/r:System.Drawing.dll',
  '/r:System.Windows.Forms.dll',
  '/r:System.Net.Http.dll',
  (Join-Path $root 'UnknowUpdater.cs')
)

& $compiler $arguments
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Built $output\UnknowLauncher-Updater.exe"
