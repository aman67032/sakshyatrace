# One-command air-gapped Police / FSL workstation launcher (127.0.0.1 only, 0 internet required).
# Usage: .\scripts\run_offline_fsl.ps1

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

Write-Host "Starting SakshyaTrace Air-Gapped FSL Mode..." -ForegroundColor Cyan
Write-Host "  Backend:  http://127.0.0.1:8000 (FastAPI + SQLite + Local Vault)"
Write-Host "  Frontend: http://127.0.0.1:3000 (Next.js proxying /api -> 127.0.0.1:8000)"

$env:USE_LOCAL_PYTHON_API = "true"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$Root'; python -m uvicorn backend.api:app --host 127.0.0.1 --port 8000"
Start-Sleep -Seconds 2
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$Root\frontend'; `$env:USE_LOCAL_PYTHON_API='true'; npm run dev"
