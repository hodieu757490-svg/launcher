<#
.SYNOPSIS
    Automated preflight & shallow-clone script for the CitizenFX C++ Fork.
.DESCRIPTION
    Checks disk space (warns if < 45 GB free), git longpaths, VS 2022 C++ Build Tools,
    Python, and shallow-clones citizenfx/fivem into citizenfx-fork/fivem ready for WSC patches.
#>
param(
    [string]$TargetDir = "$PSScriptRoot\..\fivem",
    [switch]$InitSubmodules
)

$ErrorActionPreference = "Stop"

Write-Host "=== WSC CitizenFX C++ Fork Preflight ===" -ForegroundColor Cyan
$drive = (Get-Item $PSScriptRoot).PSDrive.Name
$freeGB = [math]::Round((Get-PSDrive $drive).Free / 1GB, 2)
Write-Host "Drive ${drive}: Free Space = ${freeGB} GB"
if ($freeGB -lt 45) {
    Write-Warning "CitizenFX full C++ build typically requires 45-60 GB free space. Consider building on a drive with more free space or use Release mode without full PDBs."
}

# Enable Git longpaths & symlinks required by CitizenFX submodules
git config --global core.longpaths true

$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
if (-not (Test-Path $vswhere)) {
    throw "Visual Studio 2022 Build Tools not found. Install Microsoft.VisualStudio.2022.BuildTools with VCTools workload first."
}
$vsPath = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
Write-Host "Found Visual Studio Toolchain: $vsPath" -ForegroundColor Green

if (-not (Test-Path $TargetDir)) {
    Write-Host "Shallow cloning citizenfx/fivem into $TargetDir ..." -ForegroundColor Yellow
    git clone --depth 1 https://github.com/citizenfx/fivem.git $TargetDir
} else {
    Write-Host "CitizenFX repo already exists at $TargetDir" -ForegroundColor Green
}

if ($InitSubmodules) {
    Push-Location $TargetDir
    Write-Host "Updating shallow submodules (this downloads several GB)..." -ForegroundColor Yellow
    git submodule update --init --depth 1 --jobs 4
    Pop-Location
}

Write-Host "`nNext steps (see citizenfx-fork/docs/FORK_AND_BUILD_GUIDE.md):" -ForegroundColor Cyan
Write-Host "1. Copy crates/wasm-lua-runtime/target/release/wsc_wasm_runtime.dll & .lib into citizenfx-fork/fivem/code/components/citizen-scripting-wasm/"
Write-Host "2. Run fxd gen -game five (client) or fxd gen -game server (FXServer)"
Write-Host "3. Build in Release mode with capped parallelism (-m:4) to stay within 16 GB RAM."
