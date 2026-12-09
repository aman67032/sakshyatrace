$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "Starting SakshyaTrace FastAPI backend on http://127.0.0.1:8000 ..."
$backend = Start-Process -FilePath "python" -ArgumentList "-m", "uvicorn", "backend.api:app", "--host", "127.0.0.1", "--port", "8000" -WorkingDirectory $Root -PassThru

Write-Host "Starting SakshyaTrace Next.js workbench on http://localhost:3000 ..."
$frontend = Start-Process -FilePath "npm.cmd" -ArgumentList "--prefix", "$Root\frontend", "run", "start" -WorkingDirectory $Root -PassThru

Write-Host "SakshyaTrace running! Open http://localhost:3000 (Backend PID: $($backend.Id), Frontend PID: $($frontend.Id))"
