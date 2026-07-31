# OS hesabi provizyonu (Faz 2.2), Windows-native.
#
# provision_user.sh'in (Linux, useradd+setfacl) dogrudan karsiligi. Ayni gercek
# guvenlik seviyesini saglar: New-LocalUser gercek bir Windows guvenlik
# principal'i olusturur, icacls NTFS ACL'i (cekirdek seviyesinde uygulanan,
# Linux'un dosya izinleriyle esdeger) kullanir. identity.py artik
# os.getlogin() (GetUserNameW - oturum token'indan, spoof edilemez) okuyor,
# bu yuzden bu hesaplar gercek bir kimlik siniri tanimliyor.
#
# Kullanim (Administrator PowerShell): .\provision_user.ps1 -OsUsername "eakcay"
#
# NOT: gercek parola/SSO dagitimi burada YOK - AD/LDAP karari netlesmeden
# guvenli bir varsayilan secilemez (bkz. UYGULAMA-PLANI.md "Açık konular").
# Bilincli olarak eksik birakildi - rastgele bir parola atanir, ilk girişte
# degistirilmesi (-ChangePasswordAtLogon) zorunlu kilinir.

param(
    [Parameter(Mandatory = $true)]
    [string]$OsUsername
)

if (-not ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Error "Bu script Administrator PowerShell gerektiriyor (New-LocalUser, icacls icin)."
    exit 1
}

if (Get-LocalUser -Name $OsUsername -ErrorAction SilentlyContinue) {
    Write-Output "[provision_user] '$OsUsername' zaten var, atlaniyor."
} else {
    $chars = [char[]]([char]33..[char]126)
    $tempPassword = -join (1..20 | ForEach-Object { $chars | Get-Random })
    $securePassword = ConvertTo-SecureString $tempPassword -AsPlainText -Force

    New-LocalUser -Name $OsUsername -Password $securePassword -PasswordNeverExpires:$false `
        -AccountNeverExpires -FullName $OsUsername -Description "ai-code-platform - otomatik provizyon" | Out-Null

    # ChangePasswordAtLogon: New-LocalUser'da dogrudan parametre yok, ayri set edilir.
    $adsiUser = [ADSI]"WinNT://$env:COMPUTERNAME/$OsUsername,user"
    $adsiUser.PasswordExpired = 1
    $adsiUser.SetInfo()

    Write-Output "[provision_user] OS hesabi olusturuldu: $OsUsername (gecici parola konsolda gosterilmiyor - AD/LDAP acik konusu netlesmeden gercek dagitim yapilmamali)"
}

<#
.SYNOPSIS
workspace/<proje>/FRONTEND ve BACKEND klasorlerine role gore grup uyeligi + NTFS ACL verir.

.DESCRIPTION
Linux'taki assign_project_group()'un karsiligi. Yerel Windows gruplari
(New-LocalGroup) proj-<isim>-frontend / proj-<isim>-backend olarak olusturulur/
kullanilir; kullanici ilgili gruba eklenir; klasore icacls ile (OI)(CI) M
(Modify, alt klasor/dosyalara miras) izni verilir - bu, Linux'taki
setgid+chgrp'in NTFS karsiligidir.
#>
function Assign-ProjectGroup {
    param(
        [Parameter(Mandatory = $true)][string]$OsUsername,
        [Parameter(Mandatory = $true)][string]$WorkspacePath,
        [Parameter(Mandatory = $true)][ValidateSet("frontend", "backend", "manager")][string]$Role
    )

    $projectName = Split-Path -Leaf $WorkspacePath
    $frontendGroup = "proj-$projectName-frontend"
    $backendGroup = "proj-$projectName-backend"

    foreach ($group in @($frontendGroup, $backendGroup)) {
        if (-not (Get-LocalGroup -Name $group -ErrorAction SilentlyContinue)) {
            New-LocalGroup -Name $group -Description "ai-code-platform proje: $projectName" | Out-Null
            # (OI)(CI) = alt klasor/dosyalara miras eder - Linux'taki setgid'in NTFS karsiligi.
            icacls "$WorkspacePath\$(if ($group -eq $frontendGroup) {'FRONTEND'} else {'BACKEND'})" `
                /grant "${group}:(OI)(CI)M" | Out-Null
        }
    }

    switch ($Role) {
        "frontend" { Add-LocalGroupMember -Group $frontendGroup -Member $OsUsername -ErrorAction SilentlyContinue }
        "backend"  { Add-LocalGroupMember -Group $backendGroup -Member $OsUsername -ErrorAction SilentlyContinue }
        "manager"  {
            Add-LocalGroupMember -Group $frontendGroup -Member $OsUsername -ErrorAction SilentlyContinue
            Add-LocalGroupMember -Group $backendGroup -Member $OsUsername -ErrorAction SilentlyContinue
        }
    }

    Write-Output "[provision_user] '$OsUsername' -> proje '$projectName' ($Role) grup uyeligi + NTFS ACL eklendi."
}
