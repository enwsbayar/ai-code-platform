# apply_acl.ps1 - Rol bazli yazma kisitlamasini NTFS ACL'e cevirir (Faz 2.2, "asil duvar").
#
# NEDEN GEREKLI: Cline 4.0.12'de PreToolUse hook'u bir tool cagrisini tek basina
# durduramiyor - bundle'daki handler ya cancel:true ile TUM gorevi olduruyor
# (cancelTask), ya da contextModification'i ekleyip `return true` ile tool'u
# calistiriyor. Yani hook seviyesinde "sadece bu yazmayi engelle" diye bir sey yok.
# Gercek engelleme bu yuzden isletim sistemine birakiliyor: yetkisiz klasorlere
# NTFS deny ACE konur, Cline yazmaya calisinca gercek bir "erisim reddedildi"
# hatasi alir, gorev olmez, model durumu kullaniciya aciklar.
#
# KIMLIK: Deny, Cline'i fiilen calistiran Windows hesabina uygulanir
# (WindowsIdentity.GetCurrent()) - panel kullanicisinin os_username'ine DEGIL.
# Sebep: dosyaya yazan surec bu hesap altinda calisiyor; engellenmesi gereken o.
# Hangi klasorun kisitlanacagini ise panel kullanicisinin rolu belirler
# (backend /internal/workspace-acl, kimligi JWT'den cozuyor).
#
# IDEMPOTENT: her calistirmada once bu hesaba ait tum deny ACE'leri temizlenir,
# sonra guncel role gore yeniden uygulanir. Rol degisince/manager olunca eski
# kisitlar otomatik kalkar.
#
# GERI ALMA:  .\apply_acl.ps1 -Reset      (tum deny'lari kaldirir, hicbir sey uygulamaz)

param(
    [switch]$Reset,
    [string]$HooksDir
)

if (-not $HooksDir) { $HooksDir = Split-Path -Parent $MyInvocation.MyCommand.Path }

$ErrorActionPreference = "Stop"

function Read-Cfg([string]$name) {
    $p = Join-Path $HooksDir $name
    if (-not (Test-Path $p)) { return $null }
    return (Get-Content $p -Raw).Trim()
}

# Cline'i calistiran gercek Windows hesabi (DOMAIN\kullanici). $env:USERNAME
# yerine bu kullaniliyor: erisim token'indan geliyor, ortam degiskeni degil.
$account = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name

function Clear-Deny([string]$path) {
    if (-not (Test-Path $path)) { return }
    # /remove:d zaten olmayan bir deny icin de basarili doner (no-op) - idempotent.
    & icacls $path /remove:d "$account" /T /C 2>&1 | Out-Null
}

function Set-DenyWrite([string]$path) {
    if (-not (Test-Path $path)) { return }
    # (OI)(CI) = alt dosya/klasorlere miras.
    #
    # DIKKAT - basit haklar (W, D) BURADA KULLANILAMAZ. icacls'in "(W)" kisayolu
    # FILE_GENERIC_WRITE'a karsilik geliyor ve icinde SYNCHRONIZE + READ_CONTROL
    # de var; bunlari deny'lamak dosya/klasor ACMAYI tamamen kiriyor, yani okuma
    # da olmuyor ("Permission denied" ile listeleme bile basarisiz). Canli testte
    # tam olarak bu yasandi.
    #
    # Bu yuzden yalnizca gercekten yazmaya ozgu haklar tek tek reddediliyor:
    #   WD  yazma / dosya ekleme      AD  ekleme / alt klasor olusturma
    #   WEA genisletilmis oznitelik   WA  oznitelik yazma
    #   DE  silme                     DC  alt oge silme
    # RD (okuma/listeleme), REA, RA, X (traverse), S (synchronize) ve RC
    # DOKUNULMADAN kaliyor - kullanici bu dosyalari okuyup Cline'a soru
    # sorabilmeli, sadece degistirememeli.
    & icacls $path /deny "${account}:(OI)(CI)(WD,AD,WEA,WA,DE,DC)" /C 2>&1 | Out-Null
}

$projectName = Read-Cfg "PROJECT_NAME.txt"
$backendUrl  = Read-Cfg "BACKEND_URL.txt"
$token       = Read-Cfg ".auth_token"

if (-not $projectName -or -not $backendUrl -or -not $token) {
    Write-Error "[apply_acl] Hook yapilandirmasi eksik (PROJECT_NAME/BACKEND_URL/.auth_token)."
    exit 1
}

# workspace kokunu hook klasorunden turet: <ws>/.clinerules/hooks -> <ws>
$workspaceRoot = Split-Path -Parent (Split-Path -Parent $HooksDir)

if ($Reset) {
    foreach ($d in Get-ChildItem -Path $workspaceRoot -Directory -ErrorAction SilentlyContinue) {
        Clear-Deny $d.FullName
    }
    Write-Output "[apply_acl] Tum deny ACE'leri kaldirildi: $account -> $workspaceRoot"
    exit 0
}

try {
    $acl = Invoke-RestMethod -Uri "$backendUrl/internal/workspace-acl?project_name=$([uri]::EscapeDataString($projectName))" `
        -Method Get -Headers @{ Authorization = "Bearer $token" } -TimeoutSec 10
} catch {
    # Fail-open: backend'e ulasilamazsa mevcut ACL'lere dokunma. Kapali bir
    # backend yuzunden gelistiricinin kendi dosyalarini kilitlemek, koruma
    # saglamaktan daha buyuk zarar verir (ayni gerekce common.ps1'de de var).
    Write-Error "[apply_acl] workspace-acl alinamadi, ACL'ler degistirilmedi: $($_.Exception.Message)"
    exit 1
}

# Once temiz sayfa: bu hesaba ait tum deny'lari kaldir.
foreach ($d in Get-ChildItem -Path $workspaceRoot -Directory -ErrorAction SilentlyContinue) {
    Clear-Deny $d.FullName
}

if ($acl.wildcard_write) {
    Write-Output "[apply_acl] Rol tum klasorlere yazabiliyor (manager) - kisitlama uygulanmadi."
    exit 0
}

$denied = @()
foreach ($f in $acl.folders) {
    if ($f.can_write) { continue }
    $folderName = $f.folder_path.TrimEnd('/', '\')
    $target = Join-Path $workspaceRoot $folderName
    Set-DenyWrite $target
    $denied += $folderName
}

# Onayli izin talepleri: dosya bazinda yazmayi geri ver (deny ACE'i o dosyadan kaldir).
foreach ($ov in $acl.write_overrides) {
    $target = Join-Path $workspaceRoot $ov
    if (Test-Path $target) {
        & icacls $target /remove:d "$account" /C 2>&1 | Out-Null
        & icacls $target /grant "${account}:(M)" /C 2>&1 | Out-Null
        Write-Output "[apply_acl] Onayli istisna: $ov"
    }
}

if ($denied.Count -gt 0) {
    Write-Output "[apply_acl] Yazma engellendi ($account): $($denied -join ', ')"
} else {
    Write-Output "[apply_acl] Kisitlanacak klasor yok."
}
