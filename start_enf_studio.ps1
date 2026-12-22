$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Write-Host "Starting SakshyaTrace Local ENF Live & Forensic Studio on http://127.0.0.1:8765 ..."
Start-Process "http://127.0.0.1:8765"
python "$Root\prototype\live_enf_dashboard.py"
