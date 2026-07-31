# Paylasilan yardimci fonksiyonlar - PreToolUse.ps1 / PostToolUse.ps1 / UserPromptSubmit.ps1
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
# tarafindan dot-source edilir. provision_workspace() bu dosyayi degistirmeden aynen kopyalar;
# proje/kullaniciya ozel degerler PROJECT_NAME.txt / BACKEND_URL.txt / .auth_token'dan okunur
# (script icine gomulmez - ayni sablon her proje icin yeniden kullanilabilsin diye).

$script:HooksDir = Split-Path -Parent $MyInvocation.MyCommand.Path

function Get-ProjectConfig {
    $projectName = (Get-Content (Join-Path $HooksDir "PROJECT_NAME.txt") -Raw -ErrorAction Stop).Trim()
    $backendUrl = (Get-Content (Join-Path $HooksDir "BACKEND_URL.txt") -Raw -ErrorAction Stop).Trim()
    $token = (Get-Content (Join-Path $HooksDir ".auth_token") -Raw -ErrorAction Stop).Trim()
    return @{ ProjectName = $projectName; BackendUrl = $backendUrl; Token = $token }
}

function Read-HookInput {
    $raw = [Console]::In.ReadToEnd()
    if ([string]::IsNullOrWhiteSpace($raw)) {
        return $null
    }
    try {
        return $raw | ConvertFrom-Json
    } catch {
        Write-Error "[hook] Gecersiz JSON girdi: $($_.Exception.Message)"
        return $null
    }
}

function Write-HookOutput {
    param(
        [bool]$Cancel = $false,
        [string]$ContextModification = "",
        [string]$ErrorMessage = ""
    )
    @{
        cancel               = $Cancel
        contextModification  = $ContextModification
        errorMessage         = $ErrorMessage
    } | ConvertTo-Json -Compress
}

# editor -> parameters.path (duz string).
# apply_patch -> parameters.input icindeki "*** (Add|Update|Delete) File: <path>" satirlari
#   (birden fazla dosya olabilir). NOT: apply_patch modelin eski/legacy string-only cagri
#   bicimini kullanmasi durumunda ctx.input duz string olabilir - VS Code'un kendi
#   toStringRecord() donusumu (hooks-adapter.ts) bu durumda parameters'i BOS doner, yani bu
#   hook o cagriyi goremez ve fail-open davranir (bilinen sinirlama, bkz. faz2.md "Riskler").
function Get-WrittenPaths {
    param([string]$ToolName, [PSCustomObject]$Parameters)

    if ($null -eq $Parameters) { return @() }

    if ($ToolName -in @("editor", "write_to_file", "replace_in_file", "editedExistingFile", "write_file")) {
        if ($Parameters.path) { return @($Parameters.path) }
        if ($Parameters.target_file) { return @($Parameters.target_file) }
        return @()
    }

    if ($ToolName -eq "apply_patch") {
        $patch = $Parameters.input
        if (-not $patch) { return @() }
        $matches = [regex]::Matches($patch, '\*\*\*\s+(Add|Update|Delete) File:\s*(.+)')
        return $matches | ForEach-Object { $_.Groups[2].Value.Trim() }
    }

    if ($Parameters.path) { return @($Parameters.path) }
    if ($Parameters.target_file) { return @($Parameters.target_file) }

    return @()
}

function Test-OutsideWorkspace {
    param([string]$FilePath, [string]$WorkspaceRoot)
    try {
        $full = [System.IO.Path]::GetFullPath((Join-Path $WorkspaceRoot $FilePath))
        $rootFull = [System.IO.Path]::GetFullPath($WorkspaceRoot)
        return -not $full.StartsWith($rootFull, [StringComparison]::OrdinalIgnoreCase)
    } catch {
        # Yol cozulemiyorsa temkinli davran: proje disi kabul et.
        return $true
    }
}

function Invoke-PermissionCheck {
    param([string]$FilePath, [string]$Mode)
    $cfg = Get-ProjectConfig
    try {
        $body = @{
            os_username  = $env:USERNAME
            project_name = $cfg.ProjectName
            file_path    = $FilePath
            mode         = $Mode
        } | ConvertTo-Json -Compress
        return Invoke-RestMethod -Uri "$($cfg.BackendUrl)/internal/permissions/check" `
            -Method Post -ContentType "application/json" `
            -Headers @{ Authorization = "Bearer $($cfg.Token)" } `
            -Body $body -TimeoutSec 5
    } catch {
        Write-Error "[hook] permissions/check basarisiz (fail-open): $($_.Exception.Message)"
        return $null
    }
}

function Invoke-AuditLog {
    param([string]$EventType, [string]$ToolName, [string]$FilePath, [string]$Result, [double]$LatencyMs)
    $cfg = Get-ProjectConfig
    try {
        $body = @{
            event_type   = $EventType
            tool_name    = $ToolName
            file_path    = $FilePath
            result       = $Result
            latency_ms   = $LatencyMs
            project_name = $cfg.ProjectName
        } | ConvertTo-Json -Compress
        Invoke-RestMethod -Uri "$($cfg.BackendUrl)/internal/audit" `
            -Method Post -ContentType "application/json" `
            -Headers @{ Authorization = "Bearer $($cfg.Token)" } `
            -Body $body -TimeoutSec 5 | Out-Null
    } catch {
        Write-Error "[hook] audit yazilamadi (sessizce atlaniyor): $($_.Exception.Message)"
    }
}
