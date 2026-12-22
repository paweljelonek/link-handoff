#Requires -Version 5.1
<#
.SYNOPSIS
  Installs the Link Handoff native host for the current user (no administrator needed).
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\install.ps1
#>
$ErrorActionPreference = 'Stop'

$binary = Join-Path $PSScriptRoot 'link-handoff-host-win32-x64.exe'
if (-not (Test-Path -LiteralPath $binary)) {
  throw "Link Handoff: $binary not found. Run this script from the extracted release folder."
}

# Removes the "downloaded from the internet" mark, which would otherwise
# make Windows ask for confirmation every time the browser starts the host.
Unblock-File -LiteralPath $binary

& $binary install @args
exit $LASTEXITCODE
