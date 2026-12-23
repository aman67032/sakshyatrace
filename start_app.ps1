<#
.SYNOPSIS
  SakshyaTrace One-Click Local Launcher (Windows PowerShell)
  Checks Node.js, prepares frontend/.env.local from .env.example if missing,
  installs npm dependencies, opens http://localhost:3000, and starts Next.js.
#>
$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Frontend = Join-Path $Root "frontend"

Write-Host "=== SakshyaTrace Local Setup & Launcher ===" -ForegroundColor Cyan

# 1. Verify Node.js & npm
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] Node.js 20+ is required. Install from https://nodejs.org/" -ForegroundColor Red
    exit 1
}
$nodeVer = node -v
Write-Host "[OK] Detected Node.js $nodeVer" -ForegroundColor Green

# 2. Ensure frontend/.env.local exists (without overwriting existing config)
$envExample = Join-Path $Frontend ".env.example"
$envLocal = Join-Path $Frontend ".env.local"
if (-not (Test-Path $envLocal)) {
    if (Test-Path $envExample) {
        Copy-Item $envExample $envLocal
        Write-Host "[INFO] Created frontend/.env.local from .env.example." -ForegroundColor Yellow
        Write-Host "       Note: /verify, /enf-lab, /enf-archive & Pre-Loaded Demo work immediately." -ForegroundColor Yellow
        Write-Host "       Add DATABASE_URL + SAKSHYA_SESSION_SECRET in frontend/.env.local for persistent Neon vaults." -ForegroundColor Yellow
    }
} else {
    Write-Host "[OK] Using existing frontend/.env.local" -ForegroundColor Green
}

# 3. Install frontend dependencies if needed
Push-Location $Frontend
try {
    if (-not (Test-Path "node_modules")) {
        Write-Host "[INFO] Installing frontend dependencies (npm install)..." -ForegroundColor Cyan
        npm install
        if ($LASTEXITCODE -ne 0) { throw "npm install failed." }
    } else {
        Write-Host "[OK] node_modules already present." -ForegroundColor Green
    }

    # 4. Open browser after short background delay, then run Next.js dev server
    Write-Host "[OK] Launching SakshyaTrace at http://localhost:3000 ..." -ForegroundColor Green
    Start-Job -ScriptBlock {
        Start-Sleep -Seconds 4
        Start-Process "http://localhost:3000"
    } | Out-Null

    npm run dev
}
finally {
    Pop-Location
}
