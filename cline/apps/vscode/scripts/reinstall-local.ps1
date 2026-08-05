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

# Surum numarasi HER ZAMAN artirilmali. Ayni surum numarasiyla ayni publisher+name
# uzerine "code --install-extension --force" atmak bazen (VS Code'un kendi ic
# guncelleme/onbellek mantigina bagli olarak) sessizce no-op oluyor - dosyalar
# gorunurde "basariyla kuruldu" diyor ama kurulu extension.js aslinda hic
# degismiyor (canli testte, kurulu dosyanin degisim tarihinin bir onceki
# rebuild'den GUNLER once kaldigi fark edildi - hicbir kod degisikligi hicbir
# zaman gercekten yuklenmiyordu). Surumu her calistirmada patch olarak artirmak
# bu riski tamamen ortadan kaldirir: VS Code her zaman "farkli/daha yeni bir
# surum" gorur.
$packageJsonPath = Join-Path $here "package.json"
$packageJsonText = Get-Content -Raw $packageJsonPath
if ($packageJsonText -notmatch '"version":\s*"(\d+)\.(\d+)\.(\d+)"') {
	throw "package.json'da surum alani bulunamadi"
}
$newPatch = [int]$Matches[3] + 1
$newVersion = "$($Matches[1]).$($Matches[2]).$newPatch"
# PowerShell'in -replace operatoru bir "kac esleme" sayisi parametresi almiyor
# (bu, canli calistirmada "The -ireplace operator allows only two elements..."
# hatasiyla yakalandi - $ErrorActionPreference="Stop" bu hatayi terminating
# saymadigi icin script sessizce devam etti, versiyon HIC degismeden ayni
# surumle build/install calisti). [regex]::Replace'in kendi count parametresi
# gercekten calisiyor.
$packageJsonText = [regex]::Replace($packageJsonText, '"version":\s*"\d+\.\d+\.\d+"', "`"version`": `"$newVersion`"", 1)
Set-Content -Path $packageJsonPath -Value $packageJsonText -NoNewline
Write-Host "== surum $newVersion olarak guncellendi ==" -ForegroundColor Cyan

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

# Her calistirma yeni bir surum klasoru biriktirir (saoudrizwan.claude-dev-4.0.X) -
# eskilerini sil, yalnizca az once kurulani birak. Sessiz basarisizlik onemli
# degil (ör. klasor kilitliyse) - bir sonraki calistirmada tekrar denenir.
$extensionsDir = Join-Path $env:USERPROFILE ".vscode\extensions"
Get-ChildItem -Path $extensionsDir -Directory -Filter "saoudrizwan.claude-dev-*" -ErrorAction SilentlyContinue |
	Where-Object { $_.Name -ne "saoudrizwan.claude-dev-$newVersion" } |
	ForEach-Object {
		try { Remove-Item -Recurse -Force $_.FullName -ErrorAction Stop } catch {}
	}

# "code --install-extension" VS Code'un varsayilan profilinin kaydini gunceller,
# ama isimli (varsayilan olmayan) bir PROFIL kullaniliyorsa (Ayarlar > Profiles)
# o profilin KENDI extensions.json'u ayri ve senkronize OLMUYOR - icinde hala
# az once silinmis eski surum klasorune isaret eden bir kayit kalabiliyor
# (canli calistirmada "Unable to resolve nonexistent file ...-9.9.9\package.json"
# hatasiyla, birden fazla kez yakalandi). Butun profilleri tara, bu extension'a
# ait kaydi varsa yeni surume yonlendir.
Write-Host "== VS Code profil kayitlarini senkronize et ==" -ForegroundColor Cyan
$folderName = "saoudrizwan.claude-dev-$newVersion"
$profilesDir = Join-Path $env:APPDATA "Code\User\profiles"
if (Test-Path $profilesDir) {
	Get-ChildItem -Path $profilesDir -Directory -ErrorAction SilentlyContinue | ForEach-Object {
		$extJsonPath = Join-Path $_.FullName "extensions.json"
		if (-not (Test-Path $extJsonPath)) { return }
		try {
			$entries = @(Get-Content -Raw $extJsonPath | ConvertFrom-Json)
			$idx = -1
			for ($i = 0; $i -lt $entries.Count; $i++) {
				if ($entries[$i].identifier.id -eq "saoudrizwan.claude-dev") { $idx = $i; break }
			}
			if ($idx -lt 0) { return }
			# VS Code'un kendi kayit formati: "/c:/Users/BAYO/.vscode/extensions/..."
			# (basta egik cizgi, kucuk harfli surucu harfi, ileri egik cizgiler).
			$driveLetter = $extensionsDir.Substring(0, 1).ToLower()
			$restOfPath = $extensionsDir.Substring(2) -replace '\\', '/'
			$entries[$idx].version = $newVersion
			$entries[$idx].relativeLocation = $folderName
			$entries[$idx].location.path = "/$driveLetter`:$restOfPath/$folderName"
			($entries | ConvertTo-Json -Depth 10 -Compress) | Set-Content -Path $extJsonPath -NoNewline -Encoding utf8
			Write-Host "  guncellendi: $extJsonPath"
		} catch {
			Write-Host "  atlandi (parse hatasi): $extJsonPath"
		}
	}
}

Write-Host ""
Write-Host "Tamamlandi. VS Code'da Ctrl+Shift+P -> 'Developer: Reload Window'." -ForegroundColor Green
