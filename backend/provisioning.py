"""Workspace provizyonu: bir proje+kullanici icin .clinerules/hooks/ ve .clinerules/*.md
uretir (bkz. faz2.md 2.3). Faz 3'un GET /projects/{id}/launch'i henuz yok - bu modul
bagimsiz, CLI'dan da cagrilabilir bir fonksiyon olarak yazildi; Faz 3 onu HTTP'ye baglar.
"""

import os
import shutil
from pathlib import Path

from auth import create_access_token
from database import get_connection

REPO_ROOT = Path(__file__).resolve().parent.parent
HOOK_SCRIPTS_DIR = REPO_ROOT / "hook-scripts"
RAG_PYTHON = REPO_ROOT / "rag-platform" / ".venv" / "Scripts" / "python.exe"
RAG_HOOK_QUERY_SCRIPT = REPO_ROOT / "rag-platform" / "scripts" / "hook_query.py"

BACKEND_URL = os.getenv("PROVISION_BACKEND_URL", "http://localhost:8000")
# Hook script'leri kalici bir Cline oturumu boyunca calisir; normal login token'indan
# cok daha uzun omurlu - 90 gun. Yalnizca kimlik kaniti tasir, izin kontrolleri her
# cagrida DB'ye karsi canli yapilir (bkz. main.py check_permission).
HOOK_TOKEN_EXPIRE_MINUTES = 90 * 24 * 60

STACK_MD_TEMPLATE = """# Teknoloji yigini

Bu proje icin onayli sürümler ve kurallar: `corporate-docs/approved-versions.yml`'e bakin.
"""

TOOLS_MD_TEMPLATE = """# Arac kullanimi

Kod yazmadan once ilgili MCP arac(lar)ini cagirin:
- `search_coding_standards` - kodlama standartlari
- `search_naming_rules` - adlandirma kurallari
- `search_security_rules` - guvenlik kurallari

Bu proje icin ilgili kurumsal standartlar, her promptunuzda otomatik olarak baglama
ekleniyor (UserPromptSubmit hook'u) - ayrica arama yapmaniz cogu zaman gerekmez.
"""


def _scope_md(role_name: str, patterns: list[dict]) -> str:
    lines = [f"# Bu kullanicinin ({role_name}) yazabildigi klasorler\n"]
    for p in patterns:
        access = "okuma+yazma" if p["can_write"] else "yalnizca okuma"
        lines.append(f"- `{p['folder_path']}` — {access}")
    return "\n".join(lines) + "\n"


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

    workspace_path = Path(project["workspace_path"])
    hooks_dir = workspace_path / ".clinerules" / "hooks"
    hooks_dir.mkdir(parents=True, exist_ok=True)

    for script_name in ("common.ps1", "PreToolUse.ps1", "PostToolUse.ps1", "UserPromptSubmit.ps1"):
        shutil.copy2(HOOK_SCRIPTS_DIR / script_name, hooks_dir / script_name)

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

    return workspace_path


if __name__ == "__main__":
    import sys

    if len(sys.argv) != 3:
        print("Kullanim: python provisioning.py <project_id> <user_id>")
        sys.exit(1)

    path = provision_workspace(int(sys.argv[1]), int(sys.argv[2]))
    print(f"Provizyon tamamlandi: {path}")
