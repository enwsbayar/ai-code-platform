"""Suresi dolan onayli izin taleplerinin gecici ACL'ini geri alir (Faz 2.2).

Bu makinede (Windows) CALISTIRILAMAZ VE TEST EDILEMEZ - setfacl Linux'a ozgu,
gercek dagitimi bekliyor (bkz. ai-code-platform/faz2.md "Riskler / açık noktalar").

Cron ile periyodik calistirilmasi tasarlaniyor (orn. her 15 dakikada bir). Idempotent:
`setfacl -x` zaten kaldirilmis bir ACL girdisinde hata vermez (Linux'ta no-op), bu
yuzden ayri bir "revoked" durumu DB'de tutulmuyor - her calistirmada suresi gecmis
TUM onayli talepler icin ACL kaldirma denenir, zaten kaldirilmis olanlar zararsizca
tekrar denenir.

NOT: `permission_requests.file_path` bir proje-goreli yol (`FRONTEND/foo.tsx` gibi);
gercek OS yolu `projects.workspace_path` ile birlestirilerek kurulur.
"""

import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))

from database import get_connection  # noqa: E402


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

    for row in expired:
        if not row["os_username"] or not row["workspace_path"]:
            print(f"[revoke] atlaniyor (os_username/workspace_path eksik): permission_requests.id={row['id']}")
            continue

        full_path = str(Path(row["workspace_path"], row["file_path"]))
        try:
            subprocess.run(
                ["setfacl", "-x", f"u:{row['os_username']}", full_path],
                check=True, capture_output=True, text=True,
            )
            print(f"[revoke] ACL kaldirildi: {row['os_username']} -> {full_path}")
        except FileNotFoundError:
            print("[revoke] setfacl bulunamadi - bu script yalnizca Linux'ta calisir.", file=sys.stderr)
            return
        except subprocess.CalledProcessError as exc:
            # Zaten kaldirilmis bir ACL girdisi icin setfacl -x genelde sessiz no-op'tur;
            # burada gorulen bir hata baska bir sorunu (yol yok, izin yetersiz) isaret eder.
            print(f"[revoke] uyari: {full_path}: {exc.stderr.strip()}", file=sys.stderr)


if __name__ == "__main__":
    revoke_expired()
