# PostToolUse Hook
#
# Her editor/apply_patch cagrisindan sonra (basarili ya da basarisiz fark etmeksizin)
# POST /internal/audit'e bir file_write kaydi yazar. Backend'e ulasilamazsa sessizce
# atlanir (audit kaybi, hook zincirini kesmez - common.ps1 Invoke-AuditLog).
#
# Input:  { taskId, postToolUse: { toolName, parameters, result, success, executionTimeMs }, ... }
# Output: { cancel, contextModification, errorMessage }

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $here "common.ps1")

$hookInput = Read-HookInput
if ($null -eq $hookInput) {
    Write-HookOutput -Cancel $false
    exit 0
}

$toolName = $hookInput.postToolUse.toolName
$parameters = $hookInput.postToolUse.parameters
$success = $hookInput.postToolUse.success
$durationMs = $hookInput.postToolUse.executionTimeMs

# PreToolUse/common.ps1 ile ayni liste - orada engellenen bir yazma turu burada
# audit'ten kacmasin diye (bkz. common.ps1 Get-WrittenPaths yorumu).
$writeTools = @("editor", "apply_patch", "write_to_file", "replace_in_file", "editedExistingFile", "write_file")
if ($writeTools -notcontains $toolName) {
    Write-HookOutput -Cancel $false
    exit 0
}

$filePaths = Get-WrittenPaths -ToolName $toolName -Parameters $parameters
$result = if ($success) { "ok" } else { "error" }

if ($filePaths.Count -eq 0) {
    Invoke-AuditLog -EventType "file_write" -ToolName $toolName -FilePath $null -Result $result -LatencyMs $durationMs
} else {
    foreach ($path in $filePaths) {
        Invoke-AuditLog -EventType "file_write" -ToolName $toolName -FilePath $path -Result $result -LatencyMs $durationMs
    }
}

Write-HookOutput -Cancel $false
