# PreToolUse Hook
#
# Backend'e (POST /internal/permissions/check) yazma izni sorar.
#
# GUNCELLEME - Karar C'nin (faz2.md "2.1 tasarim karari") "proje disina yazma
# = cancel:true" dali KALDIRILDI. Sebep: cline/apps/vscode/src/sdk/hooks-adapter.ts
# icindeki beforeTool koprusu yalnizca { stop?: boolean; reason?: string } donuyor -
# TS AgentPlugin'deki gibi tek-cagriyi atlayan bir { skip:true } karsiligi YOK
# (mapStopControl, cancel:true'yu her zaman stop:true'ya cevirir - "tum gorevi
# durdur" disinda secenek yok). Canli testte cancel:true tetiklenince Cline
# oturumu kalici olarak yanit vermez hale geliyor (yeni mesaj/task acilamiyor) -
# muhtemelen VS Code eklentisinin runtime-stop sonrasi state temizligindeki bir
# kisitlama/bug. Bu yuzden PreToolUse ARTIK HICBIR ZAMAN cancel:true dondurmuyor;
# tum yazma engellemesi errorMessage (Cline'a gorunur uyari) + asil duvar olan
# OS dosya izinlerine (Faz 2.2, provision_user.ps1/.sh) birakiliyor. Bu, faz2.md'nin
# zaten "hook yalnizca anlasilir hata katmani, OS asil duvar" ilkesini daha da
# belirleyici hale getiriyor - artik istisnasi da yok.
#
# Backend'e ulasilamazsa -> fail-open, cancel:false (bkz. common.ps1 Invoke-PermissionCheck)
#
# Input:  { taskId, preToolUse: { toolName, parameters }, workspaceRoots, ... }
# Output: { cancel, contextModification, errorMessage }

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $here "common.ps1")

$hookInput = Read-HookInput
if ($null -eq $hookInput) {
    Write-HookOutput -Cancel $false
    exit 0
}

$toolName = $hookInput.preToolUse.toolName
$parameters = $hookInput.preToolUse.parameters
$workspaceRoot = if ($hookInput.workspaceRoots -and $hookInput.workspaceRoots.Count -gt 0) {
    $hookInput.workspaceRoots[0]
} else {
    (Get-Location).Path
}

$writeTools = @("editor", "apply_patch", "write_to_file", "replace_in_file", "editedExistingFile", "write_file")
if ($writeTools -notcontains $toolName) {
    Write-HookOutput -Cancel $false
    exit 0
}

$filePaths = Get-WrittenPaths -ToolName $toolName -Parameters $parameters
if ($filePaths.Count -eq 0) {
    # apply_patch'in eski string-only cagri bicimi kullanildiysa buraya dusebilir - bilinen sinirlama.
    Write-HookOutput -Cancel $false
    exit 0
}

$blocked = $false
$warnings = @()

foreach ($path in $filePaths) {
    $check = Invoke-PermissionCheck -FilePath $path -Mode "write"
    if ($null -ne $check -and -not $check.allowed) {
        $blocked = $true
        if (Test-OutsideWorkspace -FilePath $path -WorkspaceRoot $workspaceRoot) {
            $warnings += "🚫 PROJE DIŞI ERİŞİM ENGELENDİ!`n`n'$path' dosyası proje kök dizininin dışındadır ve güvenlik gereği erişim engellenmiştir."
        } else {
            $warnings += "🚫 YETKİSİZ ERİŞİM ENGELİ!`n`n'$path' dosyasına yazma izniniz bulunmamaktadır.`n👉 Bu dosyayı değiştirmek istiyorsanız lütfen Web Panelinden (http://localhost:5173) 'İzin Talebi Oluştur' ekranından yönetici onayı isteyin."
        }
    }
}

if ($blocked) {
    Write-HookOutput -Cancel $false -ErrorMessage ($warnings -join "`n")
    exit 0
}

Write-HookOutput -Cancel $false
