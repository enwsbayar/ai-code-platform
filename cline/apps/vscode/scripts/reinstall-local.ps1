# Degistirilmis Cline kaynagini derleyip normal (Development Host DEGIL) VS Code'a
# kurulu olan surumun uzerine yazar. Her kod degisikliginden sonra bunu calistirip
# VS Code'da "Developer: Reload Window" yapmak yeterli.
#
# Kullanim (apps/vscode altinda):
#   ./scripts/reinstall-local.ps1

$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $PSScriptRoot
$repoRoot = Split-Path -Parent (Split-Path -Parent $here)
Set-Location $here

# @cline/core (ve digeri SDK paketleri) node_modules'a SOURCE olarak symlink'li
# ama package.json "main"/"exports" derlenmis ./dist/index.js'i gosteriyor - yani
# apps/vscode'un kendi build'i bu paketleri YENIDEN DERLEMIYOR, olduklari gibi
# (mevcut dist/) bundle ediyor. sdk/ altinda src degisikligi yapip burayi atlarsak
# eski derlenmis kod sessizce calismaya devam eder (canli testte hook'larin hic
# tetiklenmemesiyle yakalandi - kok neden buydu, kod dogruydu ama derlenmemisti).
Write-Host "== SDK paketlerini yeniden derle (@cline/core dahil) ==" -ForegroundColor Cyan
Push-Location $repoRoot
bun --production -F './sdk/packages/*' build
if ($LASTEXITCODE -ne 0) { Pop-Location; throw "SDK build basarisiz" }
Pop-Location

Write-Host "== build ==" -ForegroundColor Cyan
bun run package
if ($LASTEXITCODE -ne 0) { throw "build basarisiz" }

Write-Host "== package (vsix) ==" -ForegroundColor Cyan
bunx vsce package --no-dependencies --allow-package-secrets sendgrid --out cline-enterprise.vsix
if ($LASTEXITCODE -ne 0) { throw "vsce package basarisiz" }

Write-Host "== install ==" -ForegroundColor Cyan
code --install-extension cline-enterprise.vsix --force
if ($LASTEXITCODE -ne 0) { throw "install basarisiz" }

Write-Host ""
Write-Host "Tamamlandi. VS Code'da Ctrl+Shift+P -> 'Developer: Reload Window'." -ForegroundColor Green
