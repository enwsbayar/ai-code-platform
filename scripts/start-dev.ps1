# Docker HARIC gelistirme ortamini ayaga kaldirir: rag-platform/api_server.py
# (bare-host, :8100) ve frontend dev server (:5173) - her ikisini de ayri
# pencerelerde acar, loglar orada gorunur. Docker Desktop + `docker compose
# up -d` bu scriptin KAPSAMI DISINDA - kullanici elle baslatir (bkz.
# MAKINE-KURULUM.md 2. adim).

$root = Split-Path -Parent $PSScriptRoot

Write-Host "== On kontroller ==" -ForegroundColor Cyan

try {
    Invoke-RestMethod -Uri "http://localhost:11434/api/version" -TimeoutSec 2 | Out-Null
    Write-Host "[OK] Ollama calisiyor (11434)" -ForegroundColor Green
} catch {
    Write-Host "[UYARI] Ollama'ya ulasilamadi (11434) - gerekiyorsa elle baslat." -ForegroundColor Yellow
}

try {
    Invoke-RestMethod -Uri "http://localhost:8000/health" -TimeoutSec 2 | Out-Null
    Write-Host "[OK] Backend (Docker) calisiyor (8000)" -ForegroundColor Green
} catch {
    Write-Host "[UYARI] Backend'e ulasilamadi (8000) - Docker Desktop'i ac, sonra 'docker compose up -d' calistir." -ForegroundColor Yellow
}

Write-Host ""
Write-Host "== Servisler baslatiliyor ==" -ForegroundColor Cyan

Write-Host "rag-platform api_server.py (8100)..."
Start-Process powershell -ArgumentList @(
    "-NoExit", "-Command",
    "Set-Location '$root\rag-platform'; .\.venv\Scripts\python.exe api_server.py"
)

Write-Host "frontend dev server (5173)..."
Start-Process powershell -ArgumentList @(
    "-NoExit", "-Command",
    "Set-Location '$root\frontend'; npm run dev"
)

Write-Host ""
Write-Host "Baslatildi - her biri kendi penceresinde acildi, kapatma onlari." -ForegroundColor Cyan
Write-Host "Birkac saniye sonra dogrula:"
Write-Host "  curl http://localhost:8100/health"
Write-Host "  curl http://localhost:5173"
