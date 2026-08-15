# TaskStart Hook
#
# Her Cline gorevinin basinda calisir ve rol bazli NTFS kisitlarini tazeler
# (apply_acl.ps1). Boylece kullanici panelden farkli bir rolle giris yapip
# projeyi yeniden actiginda, yeni rolun kisitlari ilk gorevle birlikte yururluge
# girer - eski rolden kalan deny'lar da temizlenir (apply_acl idempotent).
#
# Bu, asil engelleme katmani. PreToolUse yalnizca modele "bu dosyaya yazma"
# uyarisi verebiliyor (Cline 4.0.12'de tek bir tool cagrisini durduramiyor,
# bkz. PreToolUse.ps1 basligi); gercek "hayir" cevabini isletim sistemi veriyor.
#
# Input:  { taskId, taskStart: { taskMetadata: {...} }, ... }
# Output: { cancel, contextModification, errorMessage }

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
. (Join-Path $here "common.ps1")

$hookInput = Read-HookInput   # girdi okunmali (stdin bosaltilmali), icerigi kullanilmiyor

$applyScript = Join-Path $here "apply_acl.ps1"
if (-not (Test-Path $applyScript)) {
    Write-HookOutput -Cancel $false
    exit 0
}

# ONEMLI: apply_acl.ps1'in ciktisi stdout'a KARISMAMALI - stdout yalnizca hook
# JSON'u icin. Ciktiyi yakalayip stderr'e veriyoruz (Cline stderr'i log olarak
# gosteriyor, JSON ayristirmasini bozmuyor).
$applyOutput = ""
try {
    $applyOutput = (& $applyScript 2>&1 | Out-String).Trim()
} catch {
    $applyOutput = "[TaskStart] apply_acl basarisiz: $($_.Exception.Message)"
}
if ($applyOutput) { [Console]::Error.WriteLine($applyOutput) }

# Modele hangi klasorlerin salt-okunur oldugunu bastan soyle - bosuna yazma
# denemesi yapip OS hatasi almasindansa en basta bilsin.
$ctx = ""
try {
    $cfg = Get-ProjectConfig
    $acl = Invoke-RestMethod -Uri "$($cfg.BackendUrl)/internal/workspace-acl?project_name=$([uri]::EscapeDataString($cfg.ProjectName))" `
        -Method Get -Headers @{ Authorization = "Bearer $($cfg.Token)" } -TimeoutSec 5
    if (-not $acl.wildcard_write) {
        # write_overrides (onayli izin talepleri) klasor duzeyinde geldiyse
        # (orn. "BACKEND"), o klasoru salt-okunur listesinden dusur - aksi
        # halde model onaya ragmen bastan "yapamam" deyip hic denemiyor
        # (canli testte yakalandi: apply_acl.ps1/check_permission override'i
        # dogru uyguluyordu ama bu mesaj hala eski kisitlamayi soyluyordu).
        $overrides = @($acl.write_overrides | ForEach-Object { $_.TrimEnd('/','\') })
        $ro = @(
            $acl.folders | Where-Object { -not $_.can_write } | ForEach-Object {
                $folder = $_.folder_path.TrimEnd('/', '\')
                if ($overrides -contains $folder) { return }
                $_.folder_path
            }
        )
        if ($ro.Count -gt 0) {
            $ctx = "ERISIM_KAPSAMI: Bu projede su klasorler SALT OKUNUR: " + ($ro -join ", ") +
                   ". Bu klasorlerdeki dosyalari okuyabilir ve hakkinda soru cevaplayabilirsin, " +
                   "ama DEGISTIREMEZSIN - isletim sistemi izinleri de buna izin vermez. " +
                   "Degisiklik gerekiyorsa kullaniciya Web Panelinden izin talebi olusturmasini soyle."
        }
    }

    # Referans proje hatirlatmasi: kullanici panelde bu projeyi baska (onceden
    # analiz edilmis) bir veya birden fazla projeye bagladiysa, kod yazmadan
    # once o projelerin RAG'e indexlenmis icerigine (konvansiyonlar, benzer
    # fonksiyonlar) bakmasi icin hatirlatiliyor. Otomatik degil - model
    # kullanici acikca istemese bile arama yapmayi SECMELI, aksi halde
    # referansin hicbir etkisi olmuyordu (canli testte yakalandi: index_roots'a
    # eklenmis olmasi Cline'i kendiliginden arama yaptirmiyordu, sadece arasa
    # oray da tarayabiliyordu).
    if ($acl.reference_project_names -and $acl.reference_project_names.Count -gt 0) {
        $refList = "'" + ($acl.reference_project_names -join "', '") + "'"
        $refNote = "REFERANS_PROJE: Bu proje $refList projelerini referans aliyor " +
                   "(onceden analiz edilmis/RAG'e indexlenmis). Kod yazmaya baslamadan once search_codebase ile " +
                   "bu projelerdeki ilgili kodu ara ve MUTLAKA incele - bu adimi atlama. " +
                   "Yeni kodu yazarken genel best-practice yaklasimina degil, bu projelerdeki GERCEK " +
                   "konvansiyonlara birebir uy: degisken/fonksiyon/sinif adlandirma dili ve deseni (orn. " +
                   "Turkce isimler kullaniliyorsa sen de Turkce kullan), yorum/dokstring stili, hata yonetimi " +
                   "ve genel kod yapisi dahil. Amac 'benzer isi yapan bir kod' degil, o projelerin yazarinin " +
                   "yazmis olabilecegi koda en yakin sonuc. Birden fazla referans varsa aralarinda celiskili " +
                   "konvansiyon gorursen en alakali/en cok eslesen projeninkini esas al. " +
                   "$refList projelerinin dosyalarina ASLA YAZMA - sadece referans olarak oku."
        $ctx = if ($ctx) { "$ctx`n`n$refNote" } else { $refNote }
    }
} catch {
    # Baglanti yoksa sessizce gec - kisitlama zaten OS seviyesinde uygulandi.
}

Write-HookOutput -Cancel $false -ContextModification $ctx
