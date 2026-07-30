# UserPromptSubmit Hook
#
# Kullanicinin promptunu rag-platform/scripts/hook_query.py'ye (retrieval-only,
# generation yok) gecirir, donen kurumsal standart/ADR/security-rule chunk'larini
# contextModification olarak Cline'a enjekte eder. Modelin search_* MCP tool'unu
# kendiliginden cagirmasina guvenmez (Faz 0.3 KISMEN bulgusu) - garantili enjeksiyon.
#
# Input:  { taskId, userPromptSubmit: { prompt, attachments }, ... }
# Output: { cancel, contextModification, errorMessage }

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $here "common.ps1")

$hookInput = Read-HookInput
if ($null -eq $hookInput) {
    Write-HookOutput -Cancel $false
    exit 0
}

$prompt = $hookInput.userPromptSubmit.prompt
if ([string]::IsNullOrWhiteSpace($prompt)) {
    Write-HookOutput -Cancel $false
    exit 0
}

$ragPython = (Get-Content (Join-Path $here "RAG_PYTHON.txt") -Raw -ErrorAction SilentlyContinue)
$ragScript = (Get-Content (Join-Path $here "RAG_SCRIPT.txt") -Raw -ErrorAction SilentlyContinue)
$cfg = Get-ProjectConfig

if (-not $ragPython -or -not $ragScript) {
    Write-HookOutput -Cancel $false
    exit 0
}

try {
    $env:RAG_PROJECT = $cfg.ProjectName
    $result = & $ragPython.Trim() $ragScript.Trim() "$prompt" 2>$null
    $context = $result -join "`n"
} catch {
    Write-Error "[hook] RAG sorgusu basarisiz (fail-open): $($_.Exception.Message)"
    $context = ""
}

Write-HookOutput -Cancel $false -ContextModification $context
