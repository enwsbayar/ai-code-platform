"""Kimlik cozumleme: OS kullanicisi -> backend'deki users/roles/projects kaydi.

get_identity() MCP server basinda bir kez cagrilir (RAG_PROJECT ve OS
kullanicisi surec boyunca degismiyor); hata varsa Cline'a anlasilir bir
init hatasi olarak yansir.
"""

import os
import sys
from dataclasses import dataclass

import psycopg2
from psycopg2.extras import RealDictCursor

from config import CORPORATE_DOCS_ROOT, DATABASE_URL, RAG_PROJECT


class IdentityError(Exception):
    pass


@dataclass
class Identity:
    user_id: int
    role_id: int
    role_name: str
    os_username: str
    project_id: int
    project_name: str
    workspace_path: str
    index_roots: list[str]
    reference_workspace_path: str | None


def _resolve_os_username() -> str:
    if sys.platform != "win32":
        # gercek guvenlik siniri: spoof etmek zaten o kullanici olarak shell erisimi gerektirir
        import pwd
        return pwd.getpwuid(os.getuid()).pw_name
    # os.getlogin() Windows'ta GetUserNameW() Win32 cagrisini kullanir - surecin
    # gercek erisim token'indaki oturum kimligini doner. getpass.getuser()'in
    # aksine (USERNAME ortam degiskenini okur, `$env:USERNAME = "baskasi"` ile
    # trivial sekilde degistirilebilir) bu, os.getuid()'e esdeger gercek bir
    # guvenlik siniridir - degistirmek gercek bir Windows oturumu acmayi gerektirir.
    return os.getlogin()


def get_identity() -> Identity:
    if not RAG_PROJECT:
        raise IdentityError("RAG_PROJECT ortam degiskeni zorunludur ama ayarlanmamis.")

    os_username = _resolve_os_username()

    conn = psycopg2.connect(DATABASE_URL, cursor_factory=RealDictCursor)
    try:
        cursor = conn.cursor()

        cursor.execute(
            """
            SELECT u.id AS user_id, r.id AS role_id, r.name AS role_name
            FROM users u JOIN roles r ON r.id = u.role_id
            WHERE u.os_username = %s
            """,
            (os_username,),
        )
        user = cursor.fetchone()
        if not user:
            raise IdentityError(
                f"os_username eslesmiyor: '{os_username}' hicbir kullaniciya bagli degil."
            )

        cursor.execute(
            "SELECT id, name, workspace_path, based_on_project_id FROM projects WHERE name = %s",
            (RAG_PROJECT,),
        )
        project = cursor.fetchone()
        if not project:
            raise IdentityError(f"RAG_PROJECT bulunamadi: '{RAG_PROJECT}'.")
        if not project["workspace_path"]:
            raise IdentityError(f"Proje '{RAG_PROJECT}' icin workspace_path ayarlanmamis.")

        if user["role_name"] != "manager":
            cursor.execute(
                "SELECT 1 FROM project_members WHERE project_id = %s AND user_id = %s",
                (project["id"], user["user_id"]),
            )
            if not cursor.fetchone():
                raise IdentityError(
                    f"Kullanici '{os_username}' '{RAG_PROJECT}' projesinin uyesi degil."
                )

        index_roots = [project["workspace_path"]]

        # Referans proje: bu proje baska (onceden analiz edilmis) bir projeye
        # dayanarak insa ediliyorsa, o projenin indexlenmis icerigi de arama
        # kapsamina eklenir - boylece Cline referans projenin kodunu/kalibini
        # gorebilir. SADECE OKUMA: bu, arama sonuclarina bir kaynak daha eklemek
        # - referans projenin dosyalarina yazma yetkisi role_file_patterns'in
        # kendi project_id kapsamindan tamamen bagimsiz, buradan hicbir yazma
        # izni turemez.
        reference_workspace_path = None
        if project["based_on_project_id"]:
            cursor.execute(
                "SELECT workspace_path FROM projects WHERE id = %s",
                (project["based_on_project_id"],),
            )
            based_on = cursor.fetchone()
            if based_on and based_on["workspace_path"]:
                index_roots.append(based_on["workspace_path"])
                reference_workspace_path = based_on["workspace_path"]

        if CORPORATE_DOCS_ROOT:
            index_roots.append(CORPORATE_DOCS_ROOT)

        return Identity(
            user_id=user["user_id"],
            role_id=user["role_id"],
            role_name=user["role_name"],
            os_username=os_username,
            project_id=project["id"],
            project_name=project["name"],
            workspace_path=project["workspace_path"],
            index_roots=index_roots,
            reference_workspace_path=reference_workspace_path,
        )
    finally:
        conn.close()
