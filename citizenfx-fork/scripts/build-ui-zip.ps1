param(
  [string]$GameUiDist = "C:\Users\Phuc Hung\.gemini\antigravity\scratch\gta-rp-platform\apps\game-ui\dist",
  [string]$TargetUiZip = "C:\WaveClient\citizen\ui.zip",
  [string]$PrebuiltCopy = "C:\Users\Phuc Hung\.gemini\antigravity\scratch\gta-rp-platform\citizenfx-fork\prebuilt\ui.zip"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $GameUiDist)) {
  throw "Game UI dist folder not found: $GameUiDist"
}

$origZip = "$TargetUiZip.orig"
if (-not (Test-Path $origZip)) {
  if (Test-Path $TargetUiZip) {
    Copy-Item $TargetUiZip $origZip -Force
    Write-Host "[WaveUI] Backed up original ui.zip -> $origZip" -ForegroundColor Cyan
  } else {
    throw "Neither $TargetUiZip nor $origZip exists!"
  }
}

$staging = Join-Path $env:TEMP ("wave-ui-zip-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $staging | Out-Null
$stagingFull = (Get-Item -LiteralPath $staging).FullName.TrimEnd('\')

try {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::ExtractToDirectory($origZip, $stagingFull)

  $appDir = Join-Path $stagingFull "app"
  if (Test-Path $appDir) {
    Remove-Item $appDir -Recurse -Force
  }
  New-Item -ItemType Directory -Force -Path $appDir | Out-Null
  Copy-Item (Join-Path $GameUiDist "*") $appDir -Recurse -Force

  $outTmp = "$TargetUiZip.tmp"
  if (Test-Path $outTmp) { Remove-Item $outTmp -Force }

  # Create zip with forward-slash relative paths (no leading slash) so CitizenFX VFS reads every entry cleanly
  $zip = [System.IO.Compression.ZipFile]::Open($outTmp, [System.IO.Compression.ZipArchiveMode]::Create)
  try {
    $files = Get-ChildItem -LiteralPath $stagingFull -Recurse -File
    foreach ($f in $files) {
      $rel = $f.FullName.Substring($stagingFull.Length).TrimStart('\', '/').Replace('\', '/')
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
        $zip,
        $f.FullName,
        $rel,
        [System.IO.Compression.CompressionLevel]::Optimal
      ) | Out-Null
    }
  } finally {
    $zip.Dispose()
  }

  Move-Item $outTmp $TargetUiZip -Force
  Write-Host "[WaveUI] Deployed custom WAVE ROLEPLAY ui.zip -> $TargetUiZip" -ForegroundColor Green

  if ($PrebuiltCopy) {
    $preDir = Split-Path $PrebuiltCopy -Parent
    New-Item -ItemType Directory -Force -Path $preDir | Out-Null
    Copy-Item $TargetUiZip $PrebuiltCopy -Force
    Write-Host "[WaveUI] Copied prebuilt ui.zip -> $PrebuiltCopy" -ForegroundColor Green
  }
} finally {
  if (Test-Path $staging) {
    Remove-Item $staging -Recurse -Force -ErrorAction SilentlyContinue
  }
}
