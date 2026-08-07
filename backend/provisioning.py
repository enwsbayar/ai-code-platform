"""Workspace provizyonu: bir proje+kullanici icin .clinerules/hooks/, .clinerules/*.md
ve (varsa git repo'su) post-commit indeksleme hook'u uretir (bkz. faz2.md 2.3,
faz3.md 3.2). CLI'dan da cagrilabilir bir fonksiyon olarak yazildi; backend/main.py'deki
GET /projects/{id}/launch bunu HTTP'ye baglar.
"""

import os
import shutil
import subprocess
import sys
from pathlib import Path, PurePosixPath, PureWindowsPath

from auth import create_access_token
from database import get_connection

# REPO_ROOT: bu dosyanin KENDI calistigi surecin dosya sistemi gorunumu -
# hook-scripts/*.ps1|.sh'i KOPYALAMAK icin kullanilir (byte okuma, host'a ozel
# degil). Host CLI'dan calisirken (backend/.venv/.../python.exe provisioning.py)
# dogru sekilde repo kokune cozuluyor. Container icinde (GET /projects/{id}/launch
# tetikleyince) YANLIS olur - backend'in Docker build context'i yalnizca ./backend,
# hook-scripts/ container'da hic yok - bu yuzden HOOK_SCRIPTS_DIR env ile
# ezilebilir (docker-compose bir bind-mount ile /hook-scripts saglar).
REPO_ROOT = Path(__file__).resolve().parent.parent
HOOK_SCRIPTS_DIR = Path(os.getenv("HOOK_SCRIPTS_DIR", str(REPO_ROOT / "hook-scripts")))

# HOST_REPO_ROOT: hook script'lerinin ICINE YAZILAN RAG_PYTHON/RAG_SCRIPT
# yollari icin - bunlar container'da DEGIL, gelistiricinin/sunucunun kendi
# makinesinde (Cline'in gercekten calistigi yerde) okunacak, o yuzden HER ZAMAN
# host-native olmali. Ayarlanmamissa REPO_ROOT'a duser (host CLI'dan calisirken
# ikisi zaten ayni - HOST_WORKSPACE_ROOT'un backend/main.py'deki karsiligiyla
# ayni desen, bkz. faz3.md "HOST_WORKSPACE_ROOT ayrımı").
HOST_REPO_ROOT = os.getenv("HOST_REPO_ROOT", str(REPO_ROOT))


def _host_join(root: str, *parts: str) -> str:
    """main.py'deki _host_join ile ayni mantik - Path(...).resolve() KULLANMAZ,
    cunku bu surec (container icinde calisirken) host'tan farkli bir OS'te olabilir."""
    if "\\" in root or (len(root) > 1 and root[1] == ":"):
        p = PureWindowsPath(root)
    else:
        p = PurePosixPath(root)
    for part in parts:
        p = p / part
    return str(p)


# WORKSPACE_ROOT: bu surecin KENDI dosya sistemi gorunumunde workspace kokudur
# (main.py'deki ayni isimli sabitle ayni anlam - container'da "/workspace" olarak eziliyor).
WORKSPACE_ROOT = os.getenv("WORKSPACE_ROOT", "./workspace")
# HOST_WORKSPACE_ROOT: main.py'deki ayni isimli sabitle ayni anlam - DB'ye workspace_path
# olarak yazilan host-native kok. _local_workspace_path bunu WORKSPACE_ROOT'a cevirmek icin kullanir.
HOST_WORKSPACE_ROOT = os.getenv("HOST_WORKSPACE_ROOT", WORKSPACE_ROOT)


def _local_workspace_path(host_workspace_path: str) -> Path:
    """DB'deki host-native workspace_path'i bu surecin KENDI dosya sistemi
    gorunumunde (WORKSPACE_ROOT altinda) karsilik gelen gercek yola cevirir.

    main.py'nin create_project'i workspace_path'i HOST_WORKSPACE_ROOT + path_segment
    olarak yazar (_host_join ile) - burada tam tersini yapariz: HOST_WORKSPACE_ROOT
    onekini soyup path_segment'i WORKSPACE_ROOT'a ekleriz. Dogrudan Path(host_workspace_path)
    kullanmak (eski davranis) container Linux'ta calisirken Windows-stili
    "C:\\Users\\..." stringini POSIX bir yol gibi yorumluyordu - backslash POSIX'te
    ayirici DEGIL, bu da ".clinerules/hooks"un gercek workspace yerine "/app" altinda
    "C:\\Users\\...\\ERP_Test_Project" adinda tek parca, anlamsiz bir dizine yazilmasina
    yol aciyordu (canli testte yakalandi: hook'lar hicbir zaman gercek workspace'e
    ulasmiyor, Cline'daki gercek dosya yazmalari audit'e hic dusmuyordu).
    """
    if "\\" in host_workspace_path or (len(host_workspace_path) > 1 and host_workspace_path[1] == ":"):
        host_root = PureWindowsPath(HOST_WORKSPACE_ROOT)
        host_path = PureWindowsPath(host_workspace_path)
    else:
        host_root = PurePosixPath(HOST_WORKSPACE_ROOT)
        host_path = PurePosixPath(host_workspace_path)
    relative = host_path.relative_to(host_root)
    return Path(WORKSPACE_ROOT, *relative.parts)


RAG_PYTHON = _host_join(HOST_REPO_ROOT, "rag-platform", ".venv", "Scripts", "python.exe")
RAG_HOOK_QUERY_SCRIPT = _host_join(HOST_REPO_ROOT, "rag-platform", "scripts", "hook_query.py")
RAG_INDEX_SCRIPT = _host_join(HOST_REPO_ROOT, "rag-platform", "scripts", "index_codebase.py")

BACKEND_URL = os.getenv("PROVISION_BACKEND_URL", "http://localhost:8000")
# Hook script'leri kalici bir Cline oturumu boyunca calisir; normal login token'indan
# cok daha uzun omurlu - 90 gun. Yalnizca kimlik kaniti tasir, izin kontrolleri her
# cagrida DB'ye karsi canli yapilir (bkz. main.py check_permission).
HOOK_TOKEN_EXPIRE_MINUTES = 90 * 24 * 60

STACK_MD_TEMPLATE = """# Teknoloji yigini

Bu proje icin ayri bir kurumsal standart dokumani su an tanimli degil.
"""

TOOLS_MD_TEMPLATE = """# Arac kullanimi

- `search_codebase` - proje kod tabaninda (fonksiyon/class/metod) arama; bu proje bir
  referans projeye bagliysa (bkz. REFERANS_PROJE notu), referans projenin indexlenmis
  kodu da bu aramanin kapsamindadir

Bu proje bir referans projeye bagliysa, o projeden alakali kod parcalari
promptunuza gore otomatik olarak baglama eklenir (UserPromptSubmit hook'u) -
ayrica arama yapmaniz cogu zaman gerekmez. Yine de belirli bir fonksiyon/isim
arastirmak isterseniz `search_codebase`'i dogrudan cagirabilirsiniz.
"""


def _scope_md(role_name: str, patterns: list[dict]) -> str:
    lines = [f"# Bu kullanicinin ({role_name}) yazabildigi klasorler\n"]
    for p in patterns:
        access = "okuma+yazma" if p["can_write"] else "yalnizca okuma"
        lines.append(f"- `{p['folder_path']}` — {access}")
    return "\n".join(lines) + "\n"


def _write_post_commit_hook(workspace_path: Path) -> None:
    """workspace_path bir git repo'suysa (.git/ var), her commit sonrasi RAG'i o
    proje kokuyle yeniden indeksleyen bir post-commit hook'u yazar (faz3.md 3.2 -
    "asil" tetikleyici; gecelik cron emniyet agi ayrica calisir, bkz. scripts/reindex_all.py).

    Git hook'lari (Cline'in kendi hook-factory.ts'inden farkli olarak) her platformda
    tek bir POSIX-sh sozlesmesiyle calisir - Git for Windows kendi sh'ini getiriyor,
    ayri bir .ps1 varyantina gerek yok.
    """
    git_dir = workspace_path / ".git"
    if not git_dir.is_dir():
        return

    hooks_dir = git_dir / "hooks"
    hooks_dir.mkdir(parents=True, exist_ok=True)
    hook_path = hooks_dir / "post-commit"

    content = (
        "#!/bin/sh\n"
        "# Otomatik uretildi - bkz. ai-code-platform/backend/provisioning.py\n"
        f'REPO_ROOT="$(git rev-parse --show-toplevel)"\n'
        f'"{RAG_PYTHON}" "{RAG_INDEX_SCRIPT}" "$REPO_ROOT" '
        f'>> "$REPO_ROOT/.clinerules/reindex.log" 2>&1 &\n'
    )
    hook_path.write_text(content, encoding="utf-8", newline="\n")
    hook_path.chmod(hook_path.stat().st_mode | 0o111)


def _ensure_project_git_repo(workspace_path: Path) -> None:
    """workspace_path'i kendi, ayri bir git repo'su yapar (eger degilse).

    workspace/ bu platformun (ai-code-platform) kendi git deposunun icinde -
    .gitignore'a eklenmis olsa da (dosyalari takip edilmiyor) klasorun kendisi
    fiziksel olarak o reponun altinda. Proje kendi .git'i olmadan, icinde
    calisan `git log`/`git show` (run_commands'tan - hicbir RBAC kontrolunden
    gecmiyor) yukari tirmanip PLATFORMUN TUM COMMIT GECMISINI donduruyordu -
    canli testte yakalandi: bir Cline session'i `git show <eski-commit>` ile
    platformun kendi (proje disi) eski bir kodunu "mevcut konvansiyon" sanip
    ona gore kod uretti. Bos bir .git burada durup git'in yukari aramasini
    burada kesiyor.

    .gitignore'da .clinerules/hooks/ da haric tutulur - orada 90-gunluk
    .auth_token (backend'in mint ettigi JWT) duruyor, bu yeni repo'ya
    yanlislikla commit'lenmemeli.
    """
    git_dir = workspace_path / ".git"
    if git_dir.is_dir():
        return

    subprocess.run(
        ["git", "init", "--quiet"],
        cwd=str(workspace_path),
        check=False,
        capture_output=True,
    )
    if not git_dir.is_dir():
        return  # git yuklu degil/basarisiz oldu - sessizce vazgec, provizyonun geri kalani devam etsin

    gitignore_path = workspace_path / ".gitignore"
    if not gitignore_path.exists():
        gitignore_path.write_text(
            "# Cline hook kimlik bilgileri (.auth_token) bu repo'ya asla girmemeli\n"
            ".clinerules/hooks/\n",
            encoding="utf-8",
        )


def provision_workspace(project_id: int, user_id: int) -> Path:
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT id, name, workspace_path FROM projects WHERE id = %s", (project_id,))
        project = cursor.fetchone()
        if not project:
            raise ValueError(f"Proje bulunamadi: id={project_id}")
        if not project["workspace_path"]:
            raise ValueError(f"Proje '{project['name']}' icin workspace_path ayarlanmamis.")

        cursor.execute(
            """
            SELECT u.id, r.id AS role_id, r.name AS role_name, u.email
            FROM users u JOIN roles r ON r.id = u.role_id
            WHERE u.id = %s
            """,
            (user_id,),
        )
        user = cursor.fetchone()
        if not user:
            raise ValueError(f"Kullanici bulunamadi: id={user_id}")

        cursor.execute(
            "SELECT folder_path, can_read, can_write FROM role_file_patterns WHERE role_id = %s AND project_id = %s",
            (user["role_id"], project_id),
        )
        patterns = cursor.fetchall()
    finally:
        cursor.close()
        conn.close()

    workspace_path = _local_workspace_path(project["workspace_path"])
    _ensure_project_git_repo(workspace_path)

    hooks_dir = workspace_path / ".clinerules" / "hooks"
    hooks_dir.mkdir(parents=True, exist_ok=True)

    # Windows: .ps1 (hook-factory.ts extensionless script'leri Windows'ta yok sayiyor).
    # Diger platformlar: .sh, calistirilabilir bit ile (bu makinede - Windows - .sh dali
    # test edilemedi, bkz. faz2.md "Riskler"). common.* her iki platformda da kendi
    # uzantisiyla kalir - o bir hook degil, digerlerinin `source`/dot-source ettigi
    # bir kutuphane; PreToolUse/PostToolUse/UserPromptSubmit onu isimle ariyor.
    #
    # sys.platform DEGIL HOST_WORKSPACE_ROOT'un formatina bakilir: bu surec (backend)
    # container icinde Linux olarak calisirken bile Cline'in GERCEKTEN calistigi
    # makine (host) Windows olabilir - sys.platform o zaman surecin KENDI isletim
    # sistemini (Linux) doner, host'unkini degil (canli testte yakalandi: container
    # icinde sys.platform=="linux" oldugu icin bu dal hep .sh yaziyordu, Windows'taki
    # gercek Cline hic tanimadigi extensionless .sh hook'lari buluyordu - ya da,
    # workspace_path bug'i duzelmeden once, hicbir sey bulamiyordu).
    host_is_windows = "\\" in project["workspace_path"] or (
        len(project["workspace_path"]) > 1 and project["workspace_path"][1] == ":"
    )
    hook_names = ("PreToolUse", "PostToolUse", "UserPromptSubmit")
    if host_is_windows:
        shutil.copy2(HOOK_SCRIPTS_DIR / "common.ps1", hooks_dir / "common.ps1")
        for name in hook_names:
            shutil.copy2(HOOK_SCRIPTS_DIR / f"{name}.ps1", hooks_dir / f"{name}.ps1")
        # TaskStart + apply_acl: rol bazli NTFS kisitini her gorev basinda tazeler.
        # ASIL engelleme katmani bu - PreToolUse tek bir tool cagrisini
        # durduramiyor (bkz. PreToolUse.ps1 basligi), OS izinleri durduruyor.
        # apply_acl.ps1 bir hook degil, TaskStart.ps1'in cagirdigi yardimci script.
        shutil.copy2(HOOK_SCRIPTS_DIR / "TaskStart.ps1", hooks_dir / "TaskStart.ps1")
        shutil.copy2(HOOK_SCRIPTS_DIR / "apply_acl.ps1", hooks_dir / "apply_acl.ps1")
    else:
        shutil.copy2(HOOK_SCRIPTS_DIR / "common.sh", hooks_dir / "common.sh")
        for name in hook_names:
            dest = hooks_dir / name  # extensionless: Unix hook discovery bunu bekliyor
            shutil.copy2(HOOK_SCRIPTS_DIR / f"{name}.sh", dest)
            dest.chmod(dest.stat().st_mode | 0o111)

    token = create_access_token(
        {"sub": str(user["id"]), "email": user["email"], "role_id": user["role_id"]},
        expire_minutes=HOOK_TOKEN_EXPIRE_MINUTES,
    )

    (hooks_dir / "PROJECT_NAME.txt").write_text(project["name"], encoding="utf-8")
    (hooks_dir / "BACKEND_URL.txt").write_text(BACKEND_URL, encoding="utf-8")
    (hooks_dir / ".auth_token").write_text(token, encoding="utf-8")
    (hooks_dir / "RAG_PYTHON.txt").write_text(str(RAG_PYTHON), encoding="utf-8")
    (hooks_dir / "RAG_SCRIPT.txt").write_text(str(RAG_HOOK_QUERY_SCRIPT), encoding="utf-8")

    rules_dir = workspace_path / ".clinerules"
    (rules_dir / "00-stack.md").write_text(STACK_MD_TEMPLATE, encoding="utf-8")
    (rules_dir / "01-tools.md").write_text(TOOLS_MD_TEMPLATE, encoding="utf-8")
    (rules_dir / "02-scope.md").write_text(_scope_md(user["role_name"], patterns), encoding="utf-8")

    _write_post_commit_hook(workspace_path)

    return workspace_path


if __name__ == "__main__":
    import sys

    if len(sys.argv) != 3:
        print("Kullanim: python provisioning.py <project_id> <user_id>")
        sys.exit(1)

    path = provision_workspace(int(sys.argv[1]), int(sys.argv[2]))
    print(f"Provizyon tamamlandi: {path}")
