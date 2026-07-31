# PreToolUse Hook
#
# Backend'e (POST /internal/permissions/check) yazma izni sorar.
#
# Karar C (bkz. faz2.md "2.1 tasarim karari"):
#   - Proje kokunun DISINA yazma denemesi -> cancel:true (tum gorev durur, nadir/ciddi ihlal)
#   - Proje ICI ama izinsiz klasore yazma denemesi -> cancel:false + errorMessage
#     (gorev devam eder; asil engelleme OS ACL'ine - Faz 2.2 - birakilir)
#   - Backend'e ulasilamazsa -> fail-open, cancel:false (bkz. common.ps1 Invoke-PermissionCheck)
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

if ($toolName -ne "editor" -and $toolName -ne "apply_patch") {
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
        if (Test-OutsideWorkspace -FilePath $path -WorkspaceRoot $workspaceRoot) {
            $blocked = $true
            $warnings += "ENGELLENDI: '$path' proje kokunun disinda, yazma reddedildi."
        } else {
            $warnings += "UYARI: '$path' icin yazma izniniz yok (rol bazli kural). OS izinleri bu denemeyi ayrica reddedebilir. Paneldeki 'Izin Talep Et' ekranini kullanin."
        }
    }
}

Write-HookOutput -Cancel $blocked -ErrorMessage ($warnings -join "`n")
