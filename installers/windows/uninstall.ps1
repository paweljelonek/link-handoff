#Requires -Version 5.1
<#
.SYNOPSIS
  Removes the Link Handoff native host of the current user. Logs are kept.
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\uninstall.ps1
#>
$ErrorActionPreference = 'Stop'

$binary = Join-Path $PSScriptRoot 'link-handoff-host-win32-x64.exe'
if (-not (Test-Path -LiteralPath $binary)) {
  throw "Link Handoff: $binary not found. Run this script from the extracted release folder."
}

Unblock-File -LiteralPath $binary

& $binary uninstall @args
exit $LASTEXITCODE
