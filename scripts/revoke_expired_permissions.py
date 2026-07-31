"""Suresi dolan onayli izin taleplerinin gecici ACL'ini geri alir (Faz 2.2).

Windows-native (icacls) ve Linux (setfacl) - calisilan platforma gore secilir.
identity.py artik os.getlogin() (Windows) / os.getuid() (Linux) okuyor, ikisi de
gercek, spoof edilemez bir OS kimligi - bu script'in verdigi/geri aldigi ACL de
ayni kimlige (New-LocalUser / useradd ile acilmis hesaba) baglaniyor.

Cron/Zamanlanmis Gorev ile periyodik calistirilmasi tasarlaniyor (orn. her 15
dakikada bir). Idempotent: hem `icacls /remove:g` hem `setfacl -x` zaten
kaldirilmis bir ACL girdisinde hata vermez, bu yuzden ayri bir "revoked" durumu
DB'de tutulmuyor - her calistirmada suresi gecmis TUM onayli talepler icin ACL
kaldirma denenir, zaten kaldirilmis olanlar zararsizca tekrar denenir.

NOT: `permission_requests.file_path` bir proje-goreli yol (`FRONTEND/foo.tsx` gibi);
gercek OS yolu `projects.workspace_path` ile birlestirilerek kurulur.
"""

import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from database import get_connection  # noqa: E402


def _revoke_windows(os_username: str, full_path: str) -> None:
    result = subprocess.run(
        ["icacls", full_path, "/remove:g", os_username],
        capture_output=True, text=True,
    )
    if result.returncode == 0:
        print(f"[revoke] ACL kaldirildi (icacls): {os_username} -> {full_path}")
    else:
        # Zaten kaldirilmis/hic verilmemis bir ACL icin icacls genelde basarili
        # sonuc doner (no-op); burada gorulen hata baska bir sorunu (yol yok,
        # izin yetersiz) isaret eder.
        print(f"[revoke] uyari: {full_path}: {result.stderr.strip()}", file=sys.stderr)


def _revoke_linux(os_username: str, full_path: str) -> None:
    try:
        subprocess.run(
            ["setfacl", "-x", f"u:{os_username}", full_path],
            check=True, capture_output=True, text=True,
        )
        print(f"[revoke] ACL kaldirildi (setfacl): {os_username} -> {full_path}")
    except subprocess.CalledProcessError as exc:
        print(f"[revoke] uyari: {full_path}: {exc.stderr.strip()}", file=sys.stderr)


def revoke_expired() -> None:
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            """
            SELECT pr.id, pr.file_path, u.os_username, p.workspace_path
            FROM permission_requests pr
            JOIN users u ON u.id = pr.requested_by
            JOIN projects p ON p.id = pr.project_id
            WHERE pr.status = 'approved' AND pr.expires_at < NOW()
            """
        )
        expired = cursor.fetchall()
    finally:
        cursor.close()
        conn.close()

    revoke = _revoke_windows if sys.platform == "win32" else _revoke_linux

    for row in expired:
        if not row["os_username"] or not row["workspace_path"]:
            print(f"[revoke] atlaniyor (os_username/workspace_path eksik): permission_requests.id={row['id']}")
            continue

        full_path = str(Path(row["workspace_path"], row["file_path"]))
        try:
            revoke(row["os_username"], full_path)
        except FileNotFoundError:
            tool = "icacls" if sys.platform == "win32" else "setfacl"
            print(f"[revoke] {tool} bulunamadi.", file=sys.stderr)
            return


if __name__ == "__main__":
    revoke_expired()
