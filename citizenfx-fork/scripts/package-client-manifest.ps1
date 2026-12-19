<#
.SYNOPSIS
    Packages compiled WaveClient.exe + runtime DLLs into WaveClient-win64.zip
    and generates client-manifest.json (SHA-256 per file) for Wave Launcher Auto-Sync.
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$BinDir,
    [Parameter(Mandatory = $true)]
    [string]$OutDir,
    [string]$Version = "0.1.0",
    [string]$CdnBaseUrl = "https://cdn.waveroleplay.gg/client/0.1.0"
)

$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$stageDir = Join-Path $OutDir "WaveClient-stage"
if (Test-Path $stageDir) { Remove-Item $stageDir -Recurse -Force }
New-Item -ItemType Directory -Force -Path $stageDir | Out-Null

# Copy release binaries, excluding giant debug .pdb / .ilk / .exp / .lib files
$excludeExt = @(".pdb", ".ilk", ".iobj", ".ipdb", ".exp", ".lib")
Get-ChildItem -Path $BinDir -Recurse -File | Where-Object {
    $excludeExt -notcontains $_.Extension.ToLowerInvariant()
} | ForEach-Object {
    $rel = $_.FullName.Substring($BinDir.Length).TrimStart('\', '/')
    # Rename FiveM.exe -> WaveClient.exe if present
    if ($rel -ieq "FiveM.exe" -or $rel -ieq "CitizenFX.exe") {
        $rel = "WaveClient.exe"
    }
    $dest = Join-Path $stageDir $rel
    New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
    Copy-Item -LiteralPath $_.FullName -Destination $dest -Force
}

# Build SHA-256 manifest for Wave Launcher incremental sync API
$entries = @()
Get-ChildItem -Path $stageDir -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($stageDir.Length).TrimStart('\', '/') -replace '\\', '/'
    $hash = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    $entries += [ordered]@{
        path   = $rel
        sha256 = $hash
        size   = $_.Length
        url    = "$CdnBaseUrl/$rel"
    }
}

$manifest = [ordered]@{
    component    = "client"
    channel      = "stable"
    version      = $Version
    download_url = "$CdnBaseUrl/WaveClient-win64.zip"
    notes        = "WAVE ROLEPLAY Custom Client v$Version (WaveClient.exe)"
    files        = $entries
}

$manifestPath = Join-Path $OutDir "client-manifest.json"
$manifest | ConvertTo-Json -Depth 5 | Set-Content -Path $manifestPath -Encoding UTF8

$zipPath = Join-Path $OutDir "WaveClient-win64.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path "$stageDir\*" -DestinationPath $zipPath -CompressionLevel Optimal

Write-Host "Packaged $zipPath ($(([math]::Round((Get-Item $zipPath).Length/1MB, 2))) MB)" -ForegroundColor Green
Write-Host "Generated $manifestPath ($($entries.Count) files indexed with SHA-256)" -ForegroundColor Green
