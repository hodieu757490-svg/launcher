$root = "C:\Users\Phuc Hung\.gemini\antigravity\scratch\gta-rp-platform"
$env:TXHOST_TXA_PORT = "40120"
$env:TXHOST_DATA_PATH = "$root\server\txData"
Set-Location "$root\server\fxserver"
.\FXServer.exe
