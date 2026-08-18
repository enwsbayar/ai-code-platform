import os
import json
import ipaddress
import shutil
import requests
from datetime import datetime, timedelta
from pathlib import Path, PurePosixPath, PureWindowsPath
from fastapi import FastAPI, HTTPException, Header, Depends, Request, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional
import psycopg2
from database import get_connection
from auth import verify_password, create_access_token, hash_password, decode_token
from email_service import generate_code, send_verification_code
from llm_organizer import plan_classification, apply_classification
from path_analyzer import analyze_path_issues, apply_path_fixes

CODE_EXPIRY_MINUTES = 10
# Container-ici yol (bu surecin kendi os.makedirs() cagrilari icin - backend genelde
# docker-compose icinde calisiyor, WORKSPACE_ROOT orada "/workspace" olarak eziliyor).
WORKSPACE_ROOT = os.getenv("WORKSPACE_ROOT", "./workspace")
# Host-native yol (DB'ye workspace_path olarak yazilan - RAG bare-host sureci ve
# Remote-SSH URI'si bunu kullanir; docker-compose'un ./workspace:/workspace mount'u
# sayesinde WORKSPACE_ROOT ile fiziksel olarak ayni dizin, farkli string temsili).
# Ayarlanmamissa WORKSPACE_ROOT'a duser (container'siz/dev kurulumunda ikisi zaten ayni).
HOST_WORKSPACE_ROOT = os.getenv("HOST_WORKSPACE_ROOT", WORKSPACE_ROOT)
SSH_HOST = os.getenv("SSH_HOST")
DURATION_DAYS = {"1_day": 1, "1_week": 7, "1_month": 30}

# rag-platform/api_server.py (bare-host, ayrı süreç) - "Analizle" tetikleme,
# ilerleme sorgusu ve chunk listesi için. Aynı host.docker.internal deseni.
REINDEX_API_HOST = os.getenv("REINDEX_API_HOST", "http://host.docker.internal:8100")


def _host_join(root: str, name: str) -> str:
    """HOST_WORKSPACE_ROOT + proje adini birlestirir - Path(...).resolve() KULLANMAZ.

    Bu surec (backend) genelde Linux tabanli bir Docker container'inda calisiyor,
    ama HOST_WORKSPACE_ROOT baska bir isletim sistemine (orn. Windows sunucu) ait
    olabilir. Path.resolve() her zaman CALISTIGI surecin OS kurallarini kullanir -
    container icinde bir Windows yolunu (C:\\...) resolve etmeye calismak, onu
    goreli bir POSIX yolu sanip container'in kendi cwd'sine gore cozer ve yolu
    bozar (bkz. faz3.md "workspace_path'in uc baglamda tutarsizligi" - bu, o
    sorunun canli entegrasyonda ilk kez yakalanan somut bir alt-hatasi).
    """
    if "\\" in root or (len(root) > 1 and root[1] == ":"):
        return str(PureWindowsPath(root) / name)
    return str(PurePosixPath(root) / name)

def _container_path_from_workspace(workspace_path: str) -> Path:
    """workspace_path (DB'de host-native tam yol) -> bu surecin kendi dosya
    sistemi gorunumunde (WORKSPACE_ROOT altinda) karsilik gelen yol.
    provisioning.py'deki _local_workspace_path ile ayni mantik (HOST_WORKSPACE_ROOT
    onekini soyup WORKSPACE_ROOT'a ekler) - burada da apply_path_fixes'in dosyalari
    bu surecin GERCEKTEN erisebildigi bir yoldan okuyup yazabilmesi icin gerekli.
    """
    if "\\" in HOST_WORKSPACE_ROOT or (len(HOST_WORKSPACE_ROOT) > 1 and HOST_WORKSPACE_ROOT[1] == ":"):
        host_root = PureWindowsPath(HOST_WORKSPACE_ROOT)
        host_path = PureWindowsPath(workspace_path)
    else:
        host_root = PurePosixPath(HOST_WORKSPACE_ROOT)
        host_path = PurePosixPath(workspace_path)
    relative = host_path.relative_to(host_root)
    return Path(WORKSPACE_ROOT, *relative.parts)


def _normalize_rel_path(file_path: Optional[str], workspace_path: Optional[str] = None) -> str:
    """Yetki karsilastirmasi icin dosya yolunu kanonik hale getirir.

    Hook, Cline'in arac cagrisindaki yolu HAM gonderiyor; Windows'ta bu yol
    ters boluyla ("BACKEND\\config.py"), "./" onekiyle ya da tamamen mutlak
    ("C:\\...\\TestProje\\BACKEND\\config.py") gelebiliyor. Karsilastirmalar
    duz string prefix'iyle yapildigi icin bu bicimlerin hicbiri
    "BACKEND/config.py" olarak kaydedilmis bir kurala/onaya eslesmiyordu:
    isletim sistemi ACL'i (Join-Path ile kurulan) yazmaya izin verirken hook
    "yetkin yok" diyordu - canli testte dogrulanan tutarsizlik tam olarak buydu.

    Yapilanlar: tirnak/bosluk temizligi, ters bolu -> ileri bolu, mutlak yolun
    workspace onekinin dusurulmesi, bastaki "./" ve "/" karakterlerinin atilmasi.
    """
    p = (file_path or "").strip().strip('"').strip("'").replace("\\", "/")
    if workspace_path:
        wp = workspace_path.replace("\\", "/").rstrip("/")
        if wp and p.lower().startswith(wp.lower() + "/"):
            p = p[len(wp) + 1:]
    while p.startswith("./"):
        p = p[2:]
    return p.lstrip("/")


def _path_matches(candidate: str, prefix: str) -> bool:
    """candidate, prefix'in kendisi mi yoksa altinda mi? (klasor sinirina saygili)

    Buyuk/kucuk harf duyarsiz: hedef isletim sistemi Windows ve orada
    "backend/x.py" ile "BACKEND/x.py" AYNI dosya. Duyarli karsilastirma,
    sadece harf buyuklugunu degistirerek kurali atlatma imkani verirdi.
    """
    c = candidate.lower().rstrip("/")
    p = prefix.lower().rstrip("/")
    if p == "":
        return True
    return c == p or c.startswith(p + "/")


app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

class LoginRequest(BaseModel):
    username: str
    password: str

class SetPasswordRequest(BaseModel):
    email: str
    password: str
    code: str

class RequestCodeRequest(BaseModel):
    email: str

class OsSessionRequest(BaseModel):
    os_username: str

class ClassificationDecision(BaseModel):
    name: str
    destination: str  # "FRONTEND" | "BACKEND" | "belirsiz"

class PlanImportRequest(BaseModel):
    source_path: str  # WORKSPACE_ROOT'a goreli, zaten var olan bir klasor

class CreateProjectRequest(BaseModel):
    name: str
    source_path: Optional[str] = None  # WORKSPACE_ROOT'a goreli, zaten var olan bir klasor (Yapilacaklar 2)
    # source_path verildiyse ve klasor henuz FRONTEND/BACKEND yapisinda degilse
    # ZORUNLU: once POST /projects/plan-import ile LLM'den plan alinip yoneticiye
    # gosterilmeli, buraya onaylanan/duzenlenen alt kume gonderilir - hicbir
    # dosya yonetici onayi olmadan tasinmaz (bkz. llm_organizer.py).
    classification_decisions: Optional[list[ClassificationDecision]] = None
    # Bu proje, baska (onceden ice aktarilip RAG'e indexlenmis) bir veya birden
    # fazla projeyi REFERANS alarak mi olusturuluyor? Salt mantiksal bir bag -
    # fiziksel olarak iki proje workspace/ altinda ayri kardes klasorlerdir,
    # Proje 1'e hicbir yazma erisimi verilmez (zaten role_file_patterns yalnizca
    # KENDI project_id'sine gore tanimli - farkli bir projenin mutlak yoluna
    # yazma denemesi hicbir deseni eslesmedigi icin varsayilan-red ile zaten
    # reddedilir). Cline, bu projede calisirken RAG aramasi bu projeyi VE tum
    # referans projeleri tarar (bkz. identity.py get_identity - index_roots).
    based_on_project_ids: Optional[list[int]] = None

class CreatePermissionRequest(BaseModel):
    project_id: int
    file_path: str
    note: Optional[str] = None

class ApprovePermissionRequest(BaseModel):
    duration: str  # "1_day" | "1_week" | "1_month" | "custom"
    custom_date: Optional[str] = None  # ISO date (YYYY-MM-DD), sadece duration == "custom" iken

class AddProjectMemberRequest(BaseModel):
    user_id: int

class CreateFilePatternRequest(BaseModel):
    role_id: int
    folder_path: str
    can_read: bool = True
    can_write: bool = False

class UpdateFilePatternRequest(BaseModel):
    can_read: Optional[bool] = None
    can_write: Optional[bool] = None

class PathFixItem(BaseModel):
    file_path: str
    old_text: str
    new_text: str

class ApplyPathFixesRequest(BaseModel):
    fixes: list[PathFixItem]

class CreateUserRequest(BaseModel):
    email: str
    first_name: str
    last_name: str
    role_name: str
    title: Optional[str] = None
    department: Optional[str] = None

class CreateRoleRequest(BaseModel):
    name: str

class PermissionCheckRequest(BaseModel):
    os_username: str
    project_name: str
    file_path: str
    mode: str  # "read" | "write"

class AuditEventRequest(BaseModel):
    user_id: Optional[int] = None
    project_id: Optional[int] = None
    project_name: Optional[str] = None  # verilirse ve project_id verilmemisse buradan cozulur
    event_type: str
    tool_name: Optional[str] = None
    file_path: Optional[str] = None
    query_text: Optional[str] = None
    result: Optional[str] = None
    detail: Optional[dict] = None
    latency_ms: Optional[float] = None

def get_current_user(authorization: Optional[str] = Header(None)) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Yetkilendirme gerekli.")

    payload = decode_token(authorization.removeprefix("Bearer "))
    if not payload:
        raise HTTPException(status_code=401, detail="Geçersiz veya süresi dolmuş oturum.")

    return payload

def require_manager(user: dict = Depends(get_current_user)) -> dict:
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT name FROM roles WHERE id = %s", (user["role_id"],))
        role = cursor.fetchone()
        if not role or role["name"] != "manager":
            raise HTTPException(status_code=403, detail="Bu işlem için manager yetkisi gerekiyor.")
        return user
    finally:
        cursor.close()
        conn.close()

@app.post("/auth/login")
def login(request: LoginRequest):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute(
            "SELECT id, email, password_hash, role_id, is_password_set, first_name, last_name FROM users WHERE email = %s",
            (request.username,)
        )
        user = cursor.fetchone()

        if not user:
            raise HTTPException(status_code=401, detail="Kullanıcı bulunamadı.")

        if not user["is_password_set"]:
            # Henüz şifresi olmayan bir hesabı normal girişte "yok" gibi göstererek
            # hangi hesapların beklemede olduğunu dışarıya sızdırmıyoruz.
            # Şifre belirlemek için ayrı "Şifre Oluştur" akışı kullanılmalı.
            raise HTTPException(status_code=401, detail="Kullanıcı bulunamadı.")

        if not verify_password(request.password, user["password_hash"]):
            raise HTTPException(status_code=401, detail="Şifre hatalı.")

        token = create_access_token({
            "sub": str(user["id"]),
            "email": user["email"],
            "role_id": user["role_id"]
        })

        # Panel oturumu acik olarak isaretlenir - Cline'in yazma izinleri
        # (check_permission) buna bakar, bkz. POST /auth/logout.
        cursor.execute("UPDATE users SET panel_session_active = true WHERE id = %s", (user["id"],))
        conn.commit()

        cursor.execute("SELECT name FROM roles WHERE id = %s", (user["role_id"],))
        role = cursor.fetchone()

        return {
            "access_token": token,
            "token_type": "bearer",
            "user_id": user["id"],
            "role_id": user["role_id"],
            "role_name": role["name"] if role else None,
            "first_name": user.get("first_name"),
            "last_name": user.get("last_name")
        }

    finally:
        cursor.close()
        conn.close()

@app.post("/auth/session-for-os-user")
def session_for_os_user(request: OsSessionRequest, http_request: Request):
    # Cline (VS Code eklentisi) icin sifresiz oto-giris: webview kendi basina
    # kullanici adi/sifre isteyebilir, ama panelden zaten giris yapilmis bir
    # kullanicinin makinesindeki gercek Windows/Linux hesabi (os.userInfo() /
    # os.getlogin() - env-var DEGIL, gercek OS API'si, bkz. identity.py'deki
    # ayni tercih) zaten o kisi demektir. Bu uc, o OS kullanicisiyla eslenmis
    # (users.os_username) ve panelde AKTIF oturumu olan (panel_session_active)
    # bir hesap varsa parolasiz token basar.
    #
    # GUVENLIK SINIRI: os_username istek govdesinde duz metin - check_permission'daki
    # ayni riskin (herkes baskasinin kullanici adini gonderip token alabilir) burada
    # tekrarlanmamasi icin bu uc SADECE ayni host'tan gelen baglantilardan kabul
    # ediliyor. Sunucu/tek-makine modelinde extension host ile backend ayni
    # makinede calisiyor (bkz. faz3.md sunucu+Remote-SSH modeli) - agdan disaridan
    # cagrilamaz olmasi hedefleniyor.
    #
    # BILINEN SINIRLAMA: backend bu compose kurulumunda Docker container'i icinde
    # calisiyor - host'tan (localhost:8000 uzerinden, port publish ile) gelen
    # baglantilar container'in kendi agindan bakinca 127.0.0.1 DEGIL, Docker'in
    # bridge ag gateway IP'si (172.16.0.0/12 araliginda) olarak gorunuyor (canli
    # testte 403 ile yakalandi - "sadece localhost" kontrolu kendi host'undan
    # gelen mesru istekleri de reddediyordu). Docker Desktop (Windows/Mac) NAT
    # davranisi yuzunden bu IP, gercekten ayni makineden mi yoksa LAN'daki baska
    # bir makineden mi geldigini container icinden guvenilir bicimde ayirt
    # edemiyor - bu yuzden bu kontrol su an TAM bir guvenlik siniri DEGIL, sadece
    # rastgele internet erisimini engelliyor. Gercek coklu-kullanicili/agdan
    # erisilebilir bir dagitimdan once (Faz 3 sunucu modeli) bu, dosya-tabanli
    # bir kimlik dogrulamaya (extension host'un OS dosya izinleriyle korunan
    # yerel bir token dosyasi okumasi) tasinmali - identity.py/NTFS ACL'in zaten
    # kullandigi ayni "OS izinleri asil sinir" ilkesiyle tutarli olur.
    client_host = http_request.client.host if http_request.client else None
    is_trusted = False
    if client_host in ("127.0.0.1", "::1"):
        is_trusted = True
    elif client_host:
        try:
            is_trusted = ipaddress.ip_address(client_host) in ipaddress.ip_network("172.16.0.0/12")
        except ValueError:
            is_trusted = False
    if not is_trusted:
        raise HTTPException(status_code=403, detail="Bu uç yalnızca localhost'tan çağrılabilir.")

    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute(
            "SELECT id, email, role_id, panel_session_active, first_name, last_name FROM users WHERE os_username = %s",
            (request.os_username,)
        )
        target_user = cursor.fetchone()

        # Eslenmemis kullanici ile "eslenmis ama paneli kapali" ayni 401'i doner -
        # Cline tarafi ikisini de ayni sekilde (giris ekranini goster) ele aliyor,
        # ayrim gereksiz bilgi sizdirir (hangi OS kullanicilarinin sisteme eslendigi).
        if not target_user or not target_user["panel_session_active"]:
            raise HTTPException(status_code=401, detail="Aktif panel oturumu yok.")

        token = create_access_token({
            "sub": str(target_user["id"]),
            "email": target_user["email"],
            "role_id": target_user["role_id"]
        })

        cursor.execute("SELECT name FROM roles WHERE id = %s", (target_user["role_id"],))
        role = cursor.fetchone()

        return {
            "access_token": token,
            "token_type": "bearer",
            "user_id": target_user["id"],
            "role_id": target_user["role_id"],
            "role_name": role["name"] if role else None,
            "first_name": target_user.get("first_name"),
            "last_name": target_user.get("last_name")
        }

    finally:
        cursor.close()
        conn.close()

@app.post("/auth/logout")
def logout(user: dict = Depends(get_current_user)):
    # Panel oturumunu kapatir - check_permission bu bayragi gorup Cline'in
    # o os_username uzerinden yaptigi yazma denemelerini reddeder (Cline'in
    # kendi 90-gunluk .auth_token'i gecerliligini korur, ama artik ise yaramaz).
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            "UPDATE users SET panel_session_active = false WHERE id = %s",
            (int(user["sub"]),)
        )
        conn.commit()
        return {"message": "Çıkış yapıldı."}
    finally:
        cursor.close()
        conn.close()

@app.get("/auth/session")
def get_session(user: dict = Depends(get_current_user)):
    # Cline'in kendi gomulu (EnterpriseAuthContext) giris ekrani bunu periyodik
    # yokluyor - panelden cikis yapildiginda (panel_session_active=false)
    # Cline'in arayuzu de otomatik olarak giris ekranina donsun diye.
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            "SELECT panel_session_active FROM users WHERE id = %s",
            (int(user["sub"]),)
        )
        row = cursor.fetchone()
        return {"active": bool(row and row["panel_session_active"])}
    finally:
        cursor.close()
        conn.close()

@app.post("/auth/request-code")
def request_code(request: RequestCodeRequest):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute(
            """
            SELECT u.id, r.name AS role_name
            FROM users u JOIN roles r ON r.id = u.role_id
            WHERE u.email = %s
            """,
            (request.email,)
        )
        user = cursor.fetchone()

        if not user:
            raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı.")

        code = generate_code()
        expires_at = datetime.utcnow() + timedelta(minutes=CODE_EXPIRY_MINUTES)

        cursor.execute(
            "INSERT INTO password_reset_codes (email, code, expires_at) VALUES (%s, %s, %s)",
            (request.email, code, expires_at)
        )
        conn.commit()

        try:
            send_verification_code(request.email, code)
        except Exception:
            raise HTTPException(status_code=502, detail="Doğrulama kodu gönderilemedi. Lütfen tekrar deneyin.")

        return {"message": "Doğrulama kodu e-postanıza gönderildi.", "role_name": user["role_name"]}

    finally:
        cursor.close()
        conn.close()

@app.post("/auth/set-password")
def set_password(request: SetPasswordRequest):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute(
            """
            SELECT u.id, r.name AS role_name
            FROM users u JOIN roles r ON r.id = u.role_id
            WHERE u.email = %s
            """,
            (request.email,)
        )
        user = cursor.fetchone()

        if not user:
            raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı.")

        cursor.execute(
            """
            SELECT id FROM password_reset_codes
            WHERE email = %s AND code = %s AND used = false AND expires_at > NOW()
            ORDER BY created_at DESC LIMIT 1
            """,
            (request.email, request.code)
        )
        valid_code = cursor.fetchone()

        if not valid_code:
            raise HTTPException(status_code=400, detail="Kod hatalı veya süresi dolmuş.")

        cursor.execute("UPDATE password_reset_codes SET used = true WHERE id = %s", (valid_code["id"],))

        hashed = hash_password(request.password)

        # Rol burada asla degistirilmiyor - manager kullaniciyi olustururken
        # (POST /users) zaten kesin bir rol atamis oluyor, bu uc yalnizca
        # sifre belirleme/sifirlama icin (bkz. faz1.md-oncesi "kendi rolunu
        # sec" akisinin kaldirilma gerekcesi - canli testte, bir manager'in
        # "guest" olarak olusturdugu bir kullanicinin rolu, bu kullanici ilk
        # girisinde rol secip sifresini belirledikten sonra sessizce "frontend"e
        # donmustu, cunku bu uc rol_id'yi ezip yaziyordu).
        cursor.execute(
            "UPDATE users SET password_hash = %s, is_password_set = true WHERE email = %s",
            (hashed, request.email)
        )

        conn.commit()

        return {"message": "Şifre başarıyla belirlendi."}

    finally:
        cursor.close()
        conn.close()

@app.get("/users")
def list_users(user: dict = Depends(require_manager)):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute(
            """
            SELECT u.id, u.email, u.first_name, u.last_name, r.name AS role_name
            FROM users u
            JOIN roles r ON r.id = u.role_id
            ORDER BY u.first_name, u.last_name
            """
        )
        return cursor.fetchall()

    finally:
        cursor.close()
        conn.close()

@app.get("/roles")
def list_roles(user: dict = Depends(require_manager)):
    # SELF_ASSIGNABLE_ROLES (roles/assignable) yalnizca kendi kendine kayit akisi
    # icindir (frontend/backend); manager panelden kullanici olustururken manager
    # dahil tum rolleri secebilmeli.
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT id, name FROM roles ORDER BY name")
        return cursor.fetchall()

    finally:
        cursor.close()
        conn.close()

@app.post("/roles")
def create_role(request: CreateRoleRequest, user: dict = Depends(require_manager)):
    # Yeni rol, mevcut projelerde otomatik hicbir role_file_patterns satiri
    # ALMAZ - create_project'teki 5 satirlik varsayilan yalnizca frontend/
    # backend/manager isimlerini biliyor. Manager bu rolu projelere Erisimler
    # panelinden (POST /projects/{id}/file-patterns) elle eklemeli - bu, bu
    # ozelligin butun amaci (otomatik degil, manuel erisim).
    name = request.name.strip().lower()
    if not name:
        raise HTTPException(status_code=400, detail="Rol adı boş olamaz.")

    conn = get_connection()
    cursor = conn.cursor()
    try:
        try:
            cursor.execute("INSERT INTO roles (name) VALUES (%s) RETURNING id, name", (name,))
        except psycopg2.errors.UniqueViolation:
            conn.rollback()
            raise HTTPException(status_code=400, detail=f"'{name}' rolü zaten var.")
        role = cursor.fetchone()
        conn.commit()
        return role
    finally:
        cursor.close()
        conn.close()

@app.delete("/roles/{role_id}")
def delete_role(role_id: int, user: dict = Depends(require_manager)):
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT id FROM roles WHERE id = %s", (role_id,))
        if not cursor.fetchone():
            raise HTTPException(status_code=404, detail="Rol bulunamadı.")

        try:
            # roles.id'ye referans veren users.role_id / role_file_patterns.role_id
            # ON DELETE CASCADE DEGIL (bilerek - bir rolu yanlislikla silmek
            # kullanicilari veya erisim kurallarini sessizce goturmemeli).
            cursor.execute("DELETE FROM roles WHERE id = %s", (role_id,))
        except psycopg2.errors.ForeignKeyViolation:
            conn.rollback()
            raise HTTPException(
                status_code=400,
                detail="Bu rol kullanımda (bu role sahip kullanıcılar ya da tanımlı erişim kuralları var) - "
                       "önce onları kaldırın ya da başka bir role taşıyın.",
            )
        conn.commit()
        return {"message": "Rol silindi."}
    finally:
        cursor.close()
        conn.close()

@app.post("/users")
def create_user(request: CreateUserRequest, user: dict = Depends(require_manager)):
    # sync_users.py'nin (users.json -> DB) panelden yapilan tek-kullanicilik esdegeri.
    # Sifre burada belirlenmiyor - is_password_set=false ile olusturulur, kullanici
    # kendi e-postasina gelen kodla /auth/set-password ile sifresini kendisi kurar
    # (mevcut "Hesap Olustur" akisiyla ayni yol).
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT id FROM roles WHERE name = %s", (request.role_name,))
        role = cursor.fetchone()
        if not role:
            raise HTTPException(status_code=400, detail="Geçersiz rol.")

        try:
            cursor.execute(
                """
                INSERT INTO users (email, password_hash, first_name, last_name, title, department, role_id, is_password_set)
                VALUES (%s, '', %s, %s, %s, %s, %s, false)
                RETURNING id, email, first_name, last_name
                """,
                (request.email, request.first_name, request.last_name, request.title, request.department, role["id"])
            )
        except psycopg2.errors.UniqueViolation:
            conn.rollback()
            raise HTTPException(status_code=400, detail=f"'{request.email}' e-postasıyla bir kullanıcı zaten var.")

        created = cursor.fetchone()
        conn.commit()
        return {**created, "role_name": request.role_name}

    finally:
        cursor.close()
        conn.close()

@app.delete("/users/{user_id}")
def delete_user(user_id: int, user: dict = Depends(require_manager)):
    if user_id == int(user["sub"]):
        raise HTTPException(status_code=400, detail="Kendi hesabınızı silemezsiniz.")

    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT id FROM users WHERE id = %s", (user_id,))
        if not cursor.fetchone():
            raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı.")

        # ai_audit_log.user_id CASCADE degil (audit gecmisi kalici olmali, delete_project
        # ile ayni ilke) - kullaniciyi silmeden once referansini NULL'a cekiyoruz.
        cursor.execute("UPDATE ai_audit_log SET user_id = NULL WHERE user_id = %s", (user_id,))
        # Proje uyeligi/izin talepleri kalici bir kayit degil - kullanici artik yoksa
        # bunlarin da bir anlami kalmiyor, silmeden once temizleniyor.
        cursor.execute("DELETE FROM project_members WHERE user_id = %s", (user_id,))
        cursor.execute("DELETE FROM permission_requests WHERE requested_by = %s", (user_id,))
        cursor.execute("UPDATE permission_requests SET reviewed_by = NULL WHERE reviewed_by = %s", (user_id,))

        try:
            cursor.execute("DELETE FROM users WHERE id = %s", (user_id,))
        except psycopg2.errors.ForeignKeyViolation:
            conn.rollback()
            raise HTTPException(
                status_code=400,
                detail="Bu kullanıcı bir veya daha fazla projenin oluşturucusu - önce o projeleri silin "
                       "ya da sahipliğini değiştirin.",
            )
        conn.commit()
        return {"message": "Kullanıcı silindi."}
    finally:
        cursor.close()
        conn.close()

@app.get("/projects")
def list_projects(user: dict = Depends(get_current_user)):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT name FROM roles WHERE id = %s", (user["role_id"],))
        role = cursor.fetchone()
        is_manager = bool(role) and role["name"] == "manager"

        # reference_projects, project_folders'la ayni sorguda dogrudan JOIN
        # EDILMIYOR - ikisi de p'ye gore cok-a-bir oldugundan (bir proje birden
        # fazla klasore VE birden fazla referansa sahip olabilir), tek sorguda
        # birlikte JOIN edilirlerse carpimsal (cross-join) sahte satirlar
        # olusur ve json_agg her ikisini de yanlis/tekrarli dondurur. Bunun
        # yerine bagimsiz bir korele alt-sorgu kullaniliyor.
        base_query = """
            SELECT p.id, p.name, p.created_by, p.created_at, p.workspace_path,
                   COALESCE(json_agg(
                       json_build_object('id', f.id, 'folder_name', f.folder_name, 'folder_path', f.folder_path)
                   ) FILTER (WHERE f.id IS NOT NULL), '[]') AS folders,
                   (
                       SELECT COALESCE(json_agg(json_build_object('id', rp.id, 'name', rp.name)), '[]')
                       FROM project_references pr
                       JOIN projects rp ON rp.id = pr.reference_project_id
                       WHERE pr.project_id = p.id
                   ) AS reference_projects
            FROM projects p
            LEFT JOIN project_folders f ON f.project_id = p.id
        """

        if is_manager:
            cursor.execute(
                base_query + " GROUP BY p.id ORDER BY p.created_at DESC"
            )
        else:
            cursor.execute(
                base_query
                + " JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = %s"
                + " GROUP BY p.id ORDER BY p.created_at DESC",
                (int(user["sub"]),)
            )

        projects = cursor.fetchall()

        # Her klasor icin GERCEK yazma yetkisini hesapla (rol kurallari + onayli
        # izin talepleri). Onceden panel bunu tamamen istemci tarafinda, yalnizca
        # role bakarak tahmin ediyordu ("rolun == klasor adi ? okuma/yazma :
        # sadece okuma") - bu yuzden bir izin talebi onaylandiktan sonra bile
        # etiket "sadece okuma" olarak kaliyordu (canli testte dogrulandi).
        user_id = int(user["sub"])

        for proj in projects:
            cursor.execute(
                "SELECT folder_path, can_read, can_write FROM role_file_patterns WHERE role_id = %s AND project_id = %s",
                (user["role_id"], proj["id"])
            )
            patterns = cursor.fetchall()

            cursor.execute(
                """
                SELECT file_path FROM permission_requests
                WHERE requested_by = %s AND project_id = %s
                  AND status = 'approved' AND expires_at > NOW()
                """,
                (user_id, proj["id"])
            )
            overrides = [_normalize_rel_path(r["file_path"]) for r in cursor.fetchall()]

            for folder in proj["folders"]:
                target = _normalize_rel_path(folder["folder_path"])

                best, best_len = None, -1
                for pattern in patterns:
                    prefix = "" if pattern["folder_path"] == "*" else _normalize_rel_path(pattern["folder_path"])
                    if _path_matches(target, prefix) and len(prefix) > best_len:
                        best, best_len = pattern, len(prefix)

                can_write = bool(best and best["can_write"])
                # Klasorun tamami icin onay verilmisse tam yazma; tek bir dosya
                # icin verilmisse klasor hala kisitli ama istisna oldugunu belirt.
                partial = False
                if not can_write:
                    for ov in overrides:
                        if _path_matches(target, ov):
                            can_write = True
                            break
                        if _path_matches(ov, target):
                            partial = True

                folder["can_write"] = can_write
                folder["has_exception"] = partial

        return projects

    finally:
        cursor.close()
        conn.close()

@app.post("/projects/import-upload")
async def upload_project_folder(
    folder_name: str = Form(...),
    files: list[UploadFile] = File(...),
    user: dict = Depends(require_manager),
):
    """Tarayicidan (masaustu/dosya gezgini) secilen bir klasoru workspace/ altina
    yukler. Browser guvenligi yuzunden JS'e secilen klasorun MUTLAK yolu HICBIR
    ZAMAN verilmiyor (webkitdirectory sadece dosya listesi + her dosyanin klasor
    KOKUNE goreli yolunu - webkitRelativePath - veriyor) - bu yuzden "mevcut
    klasoru ice aktar" akisi bir yol YAZDIRMAK yerine dosyalarin GERCEK
    ICERIGINI yukluyor (kullanicinin istegi: "masaustunden ya da dosya
    gezgininden secebileyim").

    Frontend her dosyayi FormData.append'in 3. argumaniyla (dosya adi yerine)
    file.webkitRelativePath ile gonderiyor (orn. "Cline-repo/src/index.ts") -
    ilk parca (secilen kok klasorun KENDI adi) atilip geri kalani folder_name
    altina yeniden birlestirilir.
    """
    safe_name = folder_name.strip()
    if not safe_name or "/" in safe_name or "\\" in safe_name or safe_name in (".", ".."):
        raise HTTPException(status_code=400, detail="Geçersiz klasör adı.")

    target_root = Path(WORKSPACE_ROOT, safe_name).resolve()
    if target_root.exists():
        raise HTTPException(status_code=400, detail=f"'{safe_name}' klasörü zaten var.")

    written = 0
    for upload in files:
        rel = PurePosixPath(upload.filename or "")
        parts = rel.parts[1:] if len(rel.parts) > 1 else rel.parts
        if not parts:
            continue
        dest = target_root.joinpath(*parts).resolve()
        # Path traversal koruma - dest'in gercekten target_root altinda kaldigini
        # dogrula (orn. dosya adinda ".." varsa disari cikabilirdi).
        if target_root not in dest.parents:
            continue
        dest.parent.mkdir(parents=True, exist_ok=True)
        content = await upload.read()
        dest.write_bytes(content)
        written += 1

    if written == 0:
        if target_root.exists():
            shutil.rmtree(target_root, ignore_errors=True)
        raise HTTPException(status_code=400, detail="Hiçbir dosya yüklenemedi.")

    return {"folder_name": safe_name, "files_written": written}

@app.post("/projects/plan-import")
def plan_project_import(request: PlanImportRequest, user: dict = Depends(require_manager)):
    # Hicbir dosyaya dokunmaz - sadece LLM'den siniflandirma onerisi doner.
    # Manager bunu panelde inceleyip/duzenleyip POST /projects'e
    # classification_decisions olarak geri gonderir (bkz. llm_organizer.py).
    candidate = Path(WORKSPACE_ROOT, request.source_path).resolve()
    if not candidate.is_dir():
        raise HTTPException(
            status_code=400,
            detail=f"'{request.source_path}' klasörü workspace içinde bulunamadı.",
        )
    return plan_classification(candidate)

@app.post("/projects")
def create_project(request: CreateProjectRequest, user: dict = Depends(require_manager)):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        # source_path verildiyse (mevcut klasoru ice aktarma - Yapilacaklar 2): fiziksel
        # yol request.name'den degil source_path'ten turer, boylece manager panelde
        # gorunecek adi (name) ile workspace'teki gercek klasor adini (source_path)
        # ayirabilir. source_path WORKSPACE_ROOT'a goreli, mutlak host yolu DEGIL -
        # bu surec (backend) o yollara zaten erisemez (bkz. _host_join docstring'i).
        path_segment = request.source_path if request.source_path else request.name

        organize_result = None
        if request.source_path:
            candidate = Path(WORKSPACE_ROOT, request.source_path).resolve()
            if not candidate.is_dir():
                raise HTTPException(
                    status_code=400,
                    detail=f"'{request.source_path}' klasoru workspace icinde bulunamadi.",
                )

            already_organized = (candidate / "FRONTEND").is_dir() and (candidate / "BACKEND").is_dir()
            if already_organized:
                organize_result = {"status": "already_organized", "moved": [], "unclassified": []}
            else:
                if not request.classification_decisions:
                    raise HTTPException(
                        status_code=400,
                        detail="Bu klasör henüz FRONTEND/BACKEND yapısında değil. "
                               "Önce POST /projects/plan-import ile bir sınıflandırma planı alınmalı.",
                    )
                apply_result = apply_classification(
                    candidate, [d.model_dump() for d in request.classification_decisions]
                )
                organize_result = {
                    "status": "organized",
                    "moved": apply_result["moved"],
                    "unclassified": [s["name"] for s in apply_result["skipped"]],
                }
                moved_names = [m["name"] for m in apply_result["moved"]]
                organize_result["path_issues"] = analyze_path_issues(candidate, moved_names)

        # container_path: bu surecin kendi dosya sistemi gorunumunde (mkdir icin).
        # workspace_path (DB'ye yazilan, host-native): ingestion/pipeline.py'deki
        # index_root, RAG bare-host sureci ve Remote-SSH URI'siyle birebir eslesmesi
        # gereken yol - aksi halde RAG filtresi sessizce bos sonuc doner (Faz 1) ya da
        # launch URI'si yanlis yola baglanir (Faz 3).
        container_path = Path(WORKSPACE_ROOT, path_segment).resolve()
        workspace_path = _host_join(HOST_WORKSPACE_ROOT, path_segment)

        based_on_project_ids = list(dict.fromkeys(request.based_on_project_ids or []))
        reference_projects = []
        if based_on_project_ids:
            cursor.execute(
                "SELECT id, name FROM projects WHERE id = ANY(%s)", (based_on_project_ids,)
            )
            found = {r["id"]: r["name"] for r in cursor.fetchall()}
            missing = [i for i in based_on_project_ids if i not in found]
            if missing:
                raise HTTPException(status_code=400, detail="Referans verilen proje bulunamadı.")
            reference_projects = [{"id": i, "name": found[i]} for i in based_on_project_ids]

        try:
            cursor.execute(
                """
                INSERT INTO projects (name, created_by, workspace_path)
                VALUES (%s, %s, %s)
                RETURNING id, name, created_by, created_at, workspace_path
                """,
                (request.name, int(user["sub"]), workspace_path)
            )
        except psycopg2.errors.UniqueViolation:
            conn.rollback()
            raise HTTPException(
                status_code=400,
                detail=f"'{request.name}' isminde bir proje zaten var."
            )
        project = cursor.fetchone()

        for ref_id in based_on_project_ids:
            cursor.execute(
                "INSERT INTO project_references (project_id, reference_project_id) VALUES (%s, %s)",
                (project["id"], ref_id)
            )

        folders = []
        for folder_name in ("FRONTEND", "BACKEND"):
            folder_path = f"{folder_name}/"
            cursor.execute(
                "INSERT INTO project_folders (project_id, folder_name, folder_path) VALUES (%s, %s, %s) RETURNING id, folder_name, folder_path",
                (project["id"], folder_name, folder_path)
            )
            folders.append(cursor.fetchone())

        cursor.execute("SELECT id, name FROM roles")
        roles_by_name = {r["name"]: r["id"] for r in cursor.fetchall()}

        role_patterns = []
        if "frontend" in roles_by_name:
            role_patterns.append((roles_by_name["frontend"], "FRONTEND/", True, True))
            role_patterns.append((roles_by_name["frontend"], "BACKEND/", True, False))
        if "backend" in roles_by_name:
            role_patterns.append((roles_by_name["backend"], "BACKEND/", True, True))
            role_patterns.append((roles_by_name["backend"], "FRONTEND/", True, False))
        if "manager" in roles_by_name:
            role_patterns.append((roles_by_name["manager"], "*", True, True))

        for role_id, folder_path, can_read, can_write in role_patterns:
            cursor.execute(
                "INSERT INTO role_file_patterns (role_id, project_id, folder_path, can_read, can_write) VALUES (%s, %s, %s, %s, %s)",
                (role_id, project["id"], folder_path, can_read, can_write)
            )

        conn.commit()

        # Fiziksel klasörleri de oluştur (best-effort; DB kaydı asıl kaynak).
        # container_path kullanılır — bu sürecin kendi dosya sistemi görünümü.
        try:
            os.makedirs(os.path.join(container_path, "FRONTEND"), exist_ok=True)
            os.makedirs(os.path.join(container_path, "BACKEND"), exist_ok=True)
        except OSError:
            pass

        response = {**project, "folders": folders, "reference_projects": reference_projects}
        if organize_result is not None:
            response["organize_result"] = organize_result
        return response

    finally:
        cursor.close()
        conn.close()

@app.delete("/projects/{project_id}")
def delete_project(project_id: int, user: dict = Depends(require_manager)):
    # Tam silme: DB kaydi (+ project_folders/role_file_patterns/permission_requests/
    # project_members - projects'e ON DELETE CASCADE ile bagli, database/init.sql),
    # Qdrant'taki chunk'lar (index_root'a bagli, projects'e degil - DB silme
    # bunlari kendiliginden temizlemiyordu, ayni isimle yeniden acilan bir proje
    # eski projenin oksuz chunk'larini miras aliyordu, canli testte yakalandi)
    # ve workspace/ altindaki fiziksel klasor. Kullanicinin acik istegiyle bilerek
    # geri alinamaz (ONCEKI davranis - sadece DB kaydini silmek - bircok "ayni
    # isimle temiz proje" testinde eski dosyalarin/chunk'larin sessizce geri
    # gelmesine yol acmisti).
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT id, workspace_path FROM projects WHERE id = %s", (project_id,))
        project = cursor.fetchone()
        if not project:
            raise HTTPException(status_code=404, detail="Proje bulunamadı.")

        # ai_audit_log.project_id CASCADE degil (audit gecmisi kalici olmali) -
        # projeyi silmeden once o projeye ait kayitlari project_id=NULL'a cekiyoruz,
        # aksi halde foreign key ihlaliyle DELETE basarisiz olurdu.
        cursor.execute("UPDATE ai_audit_log SET project_id = NULL WHERE project_id = %s", (project_id,))
        cursor.execute("DELETE FROM projects WHERE id = %s", (project_id,))
        conn.commit()

        warnings = []

        if project["workspace_path"]:
            # RAG (bare-host api_server.py) ayakta olmayabilir - bu adim best-effort,
            # basarisiz olsa bile proje/klasor silme islemini durdurmaz.
            try:
                resp = requests.delete(
                    f"{REINDEX_API_HOST}/index",
                    params={"workspace_path": project["workspace_path"]},
                    timeout=10,
                )
                if resp.status_code >= 400:
                    warnings.append(f"RAG chunk'lari silinemedi: {resp.text}")
            except requests.RequestException as exc:
                warnings.append(f"RAG chunk'lari silinemedi (api_server'a ulasilamadi): {exc}")

            local_path = _container_path_from_workspace(project["workspace_path"])
            try:
                shutil.rmtree(local_path, ignore_errors=False)
            except FileNotFoundError:
                pass
            except OSError as exc:
                warnings.append(f"Workspace klasörü silinemedi: {exc}")

        message = "Proje, RAG chunk'ları ve workspace klasörü tamamen silindi."
        if warnings:
            message = "Proje DB'den silindi, ama bazı temizlik adımları başarısız oldu: " + " | ".join(warnings)
        return {"message": message}

    finally:
        cursor.close()
        conn.close()

def _reference_reaches(cursor, start_id: int, target_id: int) -> bool:
    # start_id'den baslayip mevcut referans kenarlari boyunca ilerleyerek
    # target_id'ye ulasilabiliyor mu? (start_id -> target_id) kenari eklenmeden
    # ONCE cagrilir - eger zaten ulasilabiliyorsa, bu kenar bir dongu olusturur
    # (A -> B -> ... -> A). Coklu-referans grafinde "yukari tek zincir" artik
    # gecerli olmadigindan (bir projenin birden fazla referansi olabilir) BFS
    # kullaniliyor.
    visited = {start_id}
    queue = [start_id]
    while queue:
        current = queue.pop()
        if current == target_id:
            return True
        cursor.execute("SELECT reference_project_id FROM project_references WHERE project_id = %s", (current,))
        for row in cursor.fetchall():
            next_id = row["reference_project_id"]
            if next_id not in visited:
                visited.add(next_id)
                queue.append(next_id)
    return False

@app.post("/projects/{project_id}/references/{reference_project_id}")
def add_project_reference(project_id: int, reference_project_id: int, user: dict = Depends(require_manager)):
    # Canvas'ta bir proje kutusundan digerine kablo cekince cagrilir - mevcut
    # referanslari degistirmez, yeni bir tane EKLER (coklu referans).
    conn = get_connection()
    cursor = conn.cursor()
    try:
        if project_id == reference_project_id:
            raise HTTPException(status_code=400, detail="Bir proje kendisini referans alamaz.")

        cursor.execute("SELECT id FROM projects WHERE id = %s", (project_id,))
        if not cursor.fetchone():
            raise HTTPException(status_code=404, detail="Proje bulunamadı.")
        cursor.execute("SELECT id, name FROM projects WHERE id = %s", (reference_project_id,))
        reference = cursor.fetchone()
        if not reference:
            raise HTTPException(status_code=400, detail="Referans verilen proje bulunamadı.")

        if _reference_reaches(cursor, reference_project_id, project_id):
            raise HTTPException(
                status_code=400,
                detail="Bu bağlantı bir döngü oluşturur (A → B → ... → A).",
            )

        cursor.execute(
            "INSERT INTO project_references (project_id, reference_project_id) VALUES (%s, %s) "
            "ON CONFLICT DO NOTHING",
            (project_id, reference_project_id),
        )
        conn.commit()
        return {"id": reference["id"], "name": reference["name"]}
    finally:
        cursor.close()
        conn.close()

@app.delete("/projects/{project_id}/references/{reference_project_id}")
def remove_project_reference(project_id: int, reference_project_id: int, user: dict = Depends(require_manager)):
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            "DELETE FROM project_references WHERE project_id = %s AND reference_project_id = %s",
            (project_id, reference_project_id),
        )
        conn.commit()
        return {"message": "Referans kaldırıldı."}
    finally:
        cursor.close()
        conn.close()

@app.post("/projects/{project_id}/apply-path-fixes")
def apply_project_path_fixes(project_id: int, request: ApplyPathFixesRequest, user: dict = Depends(require_manager)):
    # Manager'in path_analyzer.analyze_path_issues onerilerinden secip onayladigi
    # alt kumeyi uygular (bkz. path_analyzer.py basligi - hicbir oneri buraya
    # gelmeden dosyaya YAZILMAZ, secim/onay panelde yapiliyor).
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT workspace_path FROM projects WHERE id = %s", (project_id,))
        project = cursor.fetchone()
        if not project or not project["workspace_path"]:
            raise HTTPException(status_code=404, detail="Proje bulunamadı.")
    finally:
        cursor.close()
        conn.close()

    container_path = _container_path_from_workspace(project["workspace_path"])
    if not container_path.is_dir():
        raise HTTPException(status_code=409, detail="Proje workspace klasörü bulunamadı.")

    results = apply_path_fixes(container_path, [f.model_dump() for f in request.fixes])
    return {"results": results}

def _get_project_for_reindex(cursor, project_id: int) -> dict:
    cursor.execute("SELECT id, name, workspace_path FROM projects WHERE id = %s", (project_id,))
    project = cursor.fetchone()
    if not project:
        raise HTTPException(status_code=404, detail="Proje bulunamadı.")
    if not project["workspace_path"]:
        raise HTTPException(status_code=409, detail="Bu proje için workspace_path ayarlanmamış.")
    return project

@app.post("/projects/{project_id}/reindex")
def reindex_project(project_id: int, user: dict = Depends(require_manager)):
    # Asil indeksleme bare-host rag-platform surecinde (api_server.py) calisir -
    # backend sadece tetikleyip aninda doner, ilerleme ayri bir uctan poll edilir
    # (bkz. GET /projects/{id}/reindex-status). Ayni host.docker.internal deseni
    # rag-platform/config.py'deki QDRANT_HOST/OLLAMA_LLM_HOST'ta da kullaniliyor.
    conn = get_connection()
    cursor = conn.cursor()
    try:
        project = _get_project_for_reindex(cursor, project_id)
    finally:
        cursor.close()
        conn.close()

    try:
        resp = requests.post(
            f"{REINDEX_API_HOST}/index",
            json={"project_name": project["name"], "workspace_path": project["workspace_path"]},
            timeout=10,
        )
    except requests.RequestException as exc:
        raise HTTPException(status_code=502, detail=f"rag-platform'a ulaşılamadı: {exc}")

    if resp.status_code == 409:
        raise HTTPException(status_code=409, detail="Bu proje için indeksleme zaten çalışıyor.")
    if not resp.ok:
        raise HTTPException(status_code=502, detail=f"İndeksleme başlatılamadı: {resp.text}")
    return resp.json()

@app.get("/projects/{project_id}/reindex-status")
def get_reindex_status(project_id: int, user: dict = Depends(require_manager)):
    conn = get_connection()
    cursor = conn.cursor()
    try:
        project = _get_project_for_reindex(cursor, project_id)
    finally:
        cursor.close()
        conn.close()

    try:
        resp = requests.get(f"{REINDEX_API_HOST}/index/{project['name']}/progress", timeout=10)
    except requests.RequestException as exc:
        raise HTTPException(status_code=502, detail=f"rag-platform'a ulaşılamadı: {exc}")
    if not resp.ok:
        raise HTTPException(status_code=502, detail=f"İlerleme alınamadı: {resp.text}")
    return resp.json()

@app.get("/projects/{project_id}/chunks")
def get_project_chunks(project_id: int, user: dict = Depends(require_manager)):
    conn = get_connection()
    cursor = conn.cursor()
    try:
        project = _get_project_for_reindex(cursor, project_id)
    finally:
        cursor.close()
        conn.close()

    try:
        resp = requests.get(
            f"{REINDEX_API_HOST}/index/{project['name']}/chunks",
            params={"workspace_path": project["workspace_path"]},
            timeout=15,
        )
    except requests.RequestException as exc:
        raise HTTPException(status_code=502, detail=f"rag-platform'a ulaşılamadı: {exc}")
    if not resp.ok:
        raise HTTPException(status_code=502, detail=f"Chunk'lar alınamadı: {resp.text}")
    return resp.json()

@app.get("/permission-requests/mine")
def list_my_permission_requests(user: dict = Depends(get_current_user)):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute(
            """
            SELECT pr.id, pr.project_id, p.name AS project_name, pr.file_path, pr.note,
                   pr.status, pr.reviewed_at, pr.expires_at, pr.created_at
            FROM permission_requests pr
            JOIN projects p ON p.id = pr.project_id
            WHERE pr.requested_by = %s ORDER BY pr.created_at DESC
            """,
            (int(user["sub"]),)
        )
        return cursor.fetchall()

    finally:
        cursor.close()
        conn.close()

@app.get("/permission-requests/pending")
def list_pending_permission_requests(user: dict = Depends(require_manager)):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute(
            """
            SELECT pr.id, pr.project_id, p.name AS project_name, pr.file_path, pr.note, pr.created_at,
                   u.id AS requested_by_id, u.first_name, u.last_name, u.email
            FROM permission_requests pr
            JOIN users u ON u.id = pr.requested_by
            JOIN projects p ON p.id = pr.project_id
            WHERE pr.status = 'pending'
            ORDER BY pr.created_at ASC
            """
        )
        return cursor.fetchall()

    finally:
        cursor.close()
        conn.close()

@app.post("/permission-requests")
def create_permission_request(request: CreatePermissionRequest, user: dict = Depends(get_current_user)):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute(
            "INSERT INTO permission_requests (project_id, requested_by, file_path, note) VALUES (%s, %s, %s, %s) RETURNING id",
            (request.project_id, int(user["sub"]), request.file_path, request.note)
        )
        conn.commit()
        return cursor.fetchone()

    finally:
        cursor.close()
        conn.close()

@app.post("/permission-requests/{request_id}/approve")
def approve_permission_request(request_id: int, request: ApprovePermissionRequest, user: dict = Depends(require_manager)):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        if request.duration == "custom":
            if not request.custom_date:
                raise HTTPException(status_code=400, detail="Özel tarih belirtilmedi.")
            expires_at = datetime.fromisoformat(request.custom_date)
        elif request.duration in DURATION_DAYS:
            expires_at = datetime.utcnow() + timedelta(days=DURATION_DAYS[request.duration])
        else:
            raise HTTPException(status_code=400, detail="Geçersiz süre seçimi.")

        cursor.execute(
            """
            UPDATE permission_requests
            SET status = 'approved', reviewed_by = %s, reviewed_at = NOW(), expires_at = %s
            WHERE id = %s AND status = 'pending'
            RETURNING id
            """,
            (int(user["sub"]), expires_at, request_id)
        )
        updated = cursor.fetchone()
        if not updated:
            raise HTTPException(status_code=404, detail="Talep bulunamadı ya da zaten işleme alınmış.")

        conn.commit()
        return {"message": "Erişim izni verildi."}

    finally:
        cursor.close()
        conn.close()

@app.post("/permission-requests/{request_id}/reject")
def reject_permission_request(request_id: int, user: dict = Depends(require_manager)):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute(
            """
            UPDATE permission_requests
            SET status = 'rejected', reviewed_by = %s, reviewed_at = NOW()
            WHERE id = %s AND status = 'pending'
            RETURNING id
            """,
            (int(user["sub"]), request_id)
        )
        updated = cursor.fetchone()
        if not updated:
            raise HTTPException(status_code=404, detail="Talep bulunamadı ya da zaten işleme alınmış.")

        conn.commit()
        return {"message": "Talep reddedildi."}

    finally:
        cursor.close()
        conn.close()

@app.post("/projects/{project_id}/members")
def add_project_member(project_id: int, request: AddProjectMemberRequest, user: dict = Depends(require_manager)):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT id FROM projects WHERE id = %s", (project_id,))
        if not cursor.fetchone():
            raise HTTPException(status_code=404, detail="Proje bulunamadı.")

        cursor.execute("SELECT id FROM users WHERE id = %s", (request.user_id,))
        if not cursor.fetchone():
            raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı.")

        cursor.execute(
            """
            INSERT INTO project_members (project_id, user_id) VALUES (%s, %s)
            ON CONFLICT (project_id, user_id) DO NOTHING
            RETURNING project_id, user_id, assigned_at
            """,
            (project_id, request.user_id)
        )
        member = cursor.fetchone()
        conn.commit()

        return member or {"message": "Kullanıcı zaten proje üyesi."}

    finally:
        cursor.close()
        conn.close()

@app.get("/projects/{project_id}/file-patterns")
def list_file_patterns(project_id: int, user: dict = Depends(require_manager)):
    # role_file_patterns: "kim hangi klasore erisebilir" bilgisinin tutuldugu
    # ayri tablo - create_project bunu rol basina otomatik/sabit 5 satirla
    # doldurur, burasi manager'in bunlari elle goruntuleyip duzenlemesini saglar.
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT id FROM projects WHERE id = %s", (project_id,))
        if not cursor.fetchone():
            raise HTTPException(status_code=404, detail="Proje bulunamadı.")

        cursor.execute(
            """
            SELECT rfp.id, rfp.role_id, r.name AS role_name, rfp.folder_path, rfp.can_read, rfp.can_write
            FROM role_file_patterns rfp
            JOIN roles r ON r.id = rfp.role_id
            WHERE rfp.project_id = %s
            ORDER BY r.name, rfp.folder_path
            """,
            (project_id,)
        )
        return cursor.fetchall()
    finally:
        cursor.close()
        conn.close()

@app.post("/projects/{project_id}/file-patterns")
def create_file_pattern(project_id: int, request: CreateFilePatternRequest, user: dict = Depends(require_manager)):
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute("SELECT id FROM projects WHERE id = %s", (project_id,))
        if not cursor.fetchone():
            raise HTTPException(status_code=404, detail="Proje bulunamadı.")

        cursor.execute("SELECT id FROM roles WHERE id = %s", (request.role_id,))
        if not cursor.fetchone():
            raise HTTPException(status_code=400, detail="Geçersiz rol.")

        cursor.execute(
            """
            INSERT INTO role_file_patterns (role_id, project_id, folder_path, can_read, can_write)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING id, role_id, folder_path, can_read, can_write
            """,
            (request.role_id, project_id, request.folder_path, request.can_read, request.can_write)
        )
        pattern = cursor.fetchone()
        conn.commit()

        cursor.execute("SELECT name FROM roles WHERE id = %s", (request.role_id,))
        pattern["role_name"] = cursor.fetchone()["name"]
        return pattern
    finally:
        cursor.close()
        conn.close()

@app.patch("/projects/{project_id}/file-patterns/{pattern_id}")
def update_file_pattern(
    project_id: int, pattern_id: int, request: UpdateFilePatternRequest, user: dict = Depends(require_manager)
):
    conn = get_connection()
    cursor = conn.cursor()
    try:
        updates = []
        params = []
        if request.can_read is not None:
            updates.append("can_read = %s")
            params.append(request.can_read)
        if request.can_write is not None:
            updates.append("can_write = %s")
            params.append(request.can_write)
        if not updates:
            raise HTTPException(status_code=400, detail="Güncellenecek bir alan belirtilmedi.")

        params.extend([pattern_id, project_id])
        cursor.execute(
            f"UPDATE role_file_patterns SET {', '.join(updates)} WHERE id = %s AND project_id = %s "
            "RETURNING id, role_id, folder_path, can_read, can_write",
            params
        )
        pattern = cursor.fetchone()
        if not pattern:
            raise HTTPException(status_code=404, detail="Kural bulunamadı.")
        conn.commit()
        return pattern
    finally:
        cursor.close()
        conn.close()

@app.delete("/projects/{project_id}/file-patterns/{pattern_id}")
def delete_file_pattern(project_id: int, pattern_id: int, user: dict = Depends(require_manager)):
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            "DELETE FROM role_file_patterns WHERE id = %s AND project_id = %s RETURNING id",
            (pattern_id, project_id)
        )
        deleted = cursor.fetchone()
        if not deleted:
            raise HTTPException(status_code=404, detail="Kural bulunamadı.")
        conn.commit()
        return {"message": "Kural silindi."}
    finally:
        cursor.close()
        conn.close()

@app.get("/projects/{project_id}/launch")
def launch_project(project_id: int, user: dict = Depends(get_current_user)):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT name FROM roles WHERE id = %s", (user["role_id"],))
        role = cursor.fetchone()
        is_manager = bool(role) and role["name"] == "manager"

        cursor.execute("SELECT id, name, workspace_path FROM projects WHERE id = %s", (project_id,))
        project = cursor.fetchone()
        if not project:
            raise HTTPException(status_code=404, detail="Proje bulunamadı.")
        if not project["workspace_path"]:
            raise HTTPException(status_code=409, detail="Bu proje için workspace_path ayarlanmamış.")

        if not is_manager:
            cursor.execute(
                "SELECT 1 FROM project_members WHERE project_id = %s AND user_id = %s",
                (project_id, int(user["sub"]))
            )
            if not cursor.fetchone():
                raise HTTPException(status_code=403, detail="Bu projenin üyesi değilsiniz.")

        if not SSH_HOST:
            raise HTTPException(
                status_code=500,
                detail="Sunucu SSH_HOST yapılandırılmamış (backend .env / docker-compose)."
            )

        # os_username yalnizca gercek uzak SSH baglantisinda kullanilir (asagida
        # ssh_target/hex_host uretimi icin). Tek makine (SSH_HOST=localhost) durumunda
        # hicbir SSH baglantisi kurulmuyor, dogrudan yerel vscode://file/ URI'si
        # uretiliyor - bu yuzden os_username o durumda anlamsiz bir zorunluluktu
        # (tek gelistirici/tek makine kurulumunda her hesap icin ayri ayri
        # provizyon edilmesi gerekiyordu, canli kullanimda gereksiz surtunme
        # yaratti).
        os_username = None
        if SSH_HOST not in ("localhost", "127.0.0.1"):
            cursor.execute("SELECT os_username FROM users WHERE id = %s", (int(user["sub"]),))
            os_username = cursor.fetchone()["os_username"]
            if not os_username:
                raise HTTPException(
                    status_code=409,
                    detail="SSH erişiminiz henüz kurulmadı. Yöneticinize bildirin."
                )

    finally:
        cursor.close()
        conn.close()

    from provisioning import provision_workspace
    try:
        provision_workspace(project_id, int(user["sub"]))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Workspace provizyonu başarısız: {exc}")

    remote_path = project["workspace_path"].replace("\\", "/")

    # Tek makine (localhost) durumunda doğrudan yerel VS Code klasör açım URI'si (vscode://file/...) üretilir.
    # Uzak Linux sunucusu ortamında ise hex-encoded Remote-SSH URI'si kullanılır.
    if SSH_HOST in ("localhost", "127.0.0.1"):
        vscode_uri = f"vscode://file/{remote_path}"
    else:
        ssh_target = f"{os_username}@{SSH_HOST}"
        hex_host = ssh_target.encode("utf-8").hex()
        vscode_uri = f"vscode-remote://ssh-remote+{hex_host}/{remote_path}"

    return {
        "vscode_uri": vscode_uri,
        "ssh_host": SSH_HOST,
        "ssh_user": os_username,
        "remote_path": project["workspace_path"],
    }

@app.get("/audit")
def get_audit_log(
    user_id: Optional[int] = None,
    project_id: Optional[int] = None,
    limit: int = 100,
    _: dict = Depends(require_manager)
):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        conditions = []
        params = []
        if user_id is not None:
            conditions.append("user_id = %s")
            params.append(user_id)
        if project_id is not None:
            conditions.append("project_id = %s")
            params.append(project_id)

        where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
        params.append(min(limit, 1000))

        cursor.execute(
            f"SELECT * FROM ai_audit_log {where_clause} ORDER BY ts DESC LIMIT %s",
            params
        )
        return cursor.fetchall()

    finally:
        cursor.close()
        conn.close()

# Not: bu uçların gerçek çağrıcısı artık Faz 2'nin hook script'leri (bkz.
# hook-scripts/PreToolUse.*, backend/provisioning.py) - mevcut JWT (get_current_user)
# ile korunuyor, provisioning.py'nin mint ettiği 90 günlük uzun ömürlü token'la çağrılıyor.
@app.post("/internal/permissions/check")
def check_permission(request: PermissionCheckRequest, user: dict = Depends(get_current_user)):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        # KIMLIK KAYNAGI: istemcinin gonderdigi os_username DEGIL, imzali JWT.
        #
        # Onceki hali (os_username ile arama) iki ayri hataya yol aciyordu:
        #  1) Panel girisi tamamen goz ardi ediliyordu. Tek OS hesabi olan bir
        #     makinede $env:USERNAME her zaman ayni (or. "ASUS"), yani o satira
        #     hangi rol atanmissa Cline hep o rolle davraniyordu. Panelden
        #     frontend olarak giren biri, os_username'i backend/manager rolune
        #     eslenmis bir kullaniciysa BACKEND/ altina yazabiliyordu - canli
        #     testte dogrulanan bug tam olarak buydu.
        #  2) os_username istek govdesinde duz metin - herkes baskasinin
        #     kullanici adini gonderip onun yetkilerini alabilirdi.
        #
        # provisioning.provision_workspace() zaten projeyi panelden ACAN
        # kullaniciya ozel bir token uretip .clinerules/hooks/.auth_token'a
        # yaziyor (bkz. GET /projects/{id}/launch). Dolayisiyla bu token,
        # "panelde giris yapmis kullanici" kimliginin ta kendisi.
        cursor.execute(
            "SELECT id, role_id, os_username, panel_session_active FROM users WHERE id = %s",
            (int(user["sub"]),)
        )
        target_user = cursor.fetchone()
        if not target_user:
            return {"allowed": False, "reason": "Kullanıcı bulunamadı."}

        if not target_user["panel_session_active"]:
            return {"allowed": False, "reason": "Panel oturumu kapalı - önce panelden giriş yapın."}

        cursor.execute(
            "SELECT id, workspace_path FROM projects WHERE name = %s", (request.project_name,)
        )
        project = cursor.fetchone()
        if not project:
            return {"allowed": False, "reason": "Proje bulunamadı."}

        # Hook'un gonderdigi ham yolu kanonik hale getir (ters bolu / "./" / mutlak yol).
        rel_path = _normalize_rel_path(request.file_path, project["workspace_path"])

        # role_file_patterns: en uzun eşleşen prefix kazanır; "*" en düşük öncelikli genel kural.
        cursor.execute(
            "SELECT folder_path, can_read, can_write FROM role_file_patterns WHERE role_id = %s AND project_id = %s",
            (target_user["role_id"], project["id"])
        )
        patterns = cursor.fetchall()

        best_match, best_len = None, -1
        for pattern in patterns:
            prefix = "" if pattern["folder_path"] == "*" else _normalize_rel_path(pattern["folder_path"])
            if _path_matches(rel_path, prefix) and len(prefix) > best_len:
                best_match, best_len = pattern, len(prefix)

        allowed = False
        if best_match:
            allowed = best_match["can_write"] if request.mode == "write" else best_match["can_read"]

        if not allowed:
            # Onayli, suresi dolmamis izin talepleri - PREFIX eslesmesi (role_file_patterns
            # ile ayni mantik). Talep "BACKEND" (klasor) olarak girildiyse "BACKEND/main.py"
            # yazmasini da kapsamali.
            cursor.execute(
                """
                SELECT file_path FROM permission_requests
                WHERE requested_by = %s AND project_id = %s
                  AND status = 'approved' AND expires_at > NOW()
                """,
                (target_user["id"], project["id"])
            )
            for row in cursor.fetchall():
                if _path_matches(rel_path, _normalize_rel_path(row["file_path"])):
                    allowed = True
                    break

        return {"allowed": allowed}

    finally:
        cursor.close()
        conn.close()

@app.get("/internal/workspace-acl")
def get_workspace_acl(project_name: str, user: dict = Depends(get_current_user)):
    """Panelde giris yapmis kullanicinin bu projedeki yazma haritasini doner.

    Tuketicisi: hook-scripts/apply_acl.ps1 (host tarafinda calisir) - donen
    haritayi NTFS ACL'e (icacls) cevirir. Hook'un kendisi bir tool cagrisini
    fiziksel olarak durduramadigi icin (Cline 4.0.12'de PreToolUse ya tum gorevi
    oldurur ya da hicbir sey yapmaz, bkz. PreToolUse.ps1 basligi) asil engelleme
    isletim sistemi izinlerine birakiliyor - faz2.md'nin "OS asil duvar" ilkesi.

    Kimlik check_permission ile ayni sekilde JWT'den cozulur, os_username'den DEGIL.
    """
    conn = get_connection()
    cursor = conn.cursor()
    try:
        cursor.execute(
            "SELECT id, role_id, panel_session_active FROM users WHERE id = %s",
            (int(user["sub"]),)
        )
        target_user = cursor.fetchone()
        if not target_user:
            raise HTTPException(status_code=404, detail="Kullanıcı bulunamadı.")
        if not target_user["panel_session_active"]:
            raise HTTPException(status_code=409, detail="Panel oturumu kapalı.")

        cursor.execute(
            "SELECT id, workspace_path FROM projects WHERE name = %s",
            (project_name,)
        )
        project = cursor.fetchone()
        if not project:
            raise HTTPException(status_code=404, detail="Proje bulunamadı.")

        cursor.execute(
            """
            SELECT rp.name FROM project_references pr
            JOIN projects rp ON rp.id = pr.reference_project_id
            WHERE pr.project_id = %s
            ORDER BY rp.name
            """,
            (project["id"],)
        )
        reference_project_names = [r["name"] for r in cursor.fetchall()]

        cursor.execute(
            "SELECT folder_path, can_read, can_write FROM role_file_patterns WHERE role_id = %s AND project_id = %s",
            (target_user["role_id"], project["id"])
        )
        patterns = cursor.fetchall()

        # "*" (manager) varsa tum klasorler yazilabilir - script hicbir deny birakmaz.
        wildcard_write = any(p["folder_path"] == "*" and p["can_write"] for p in patterns)

        folders = [
            {"folder_path": p["folder_path"], "can_write": bool(p["can_write"])}
            for p in patterns if p["folder_path"] != "*"
        ]

        # Onayli, suresi dolmamis izin talepleri - dosya bazinda yazma geri verilir.
        cursor.execute(
            """
            SELECT file_path FROM permission_requests
            WHERE requested_by = %s AND project_id = %s
              AND status = 'approved' AND expires_at > NOW()
            """,
            (target_user["id"], project["id"])
        )
        overrides = [r["file_path"] for r in cursor.fetchall()]

        return {
            "project_name": project_name,
            "workspace_path": project["workspace_path"],
            "wildcard_write": wildcard_write,
            "folders": folders,
            "write_overrides": overrides,
            "reference_project_names": reference_project_names,
        }
    finally:
        cursor.close()
        conn.close()

@app.post("/internal/audit")
def record_audit_event(request: AuditEventRequest, user: dict = Depends(get_current_user)):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        # Caginin gercek kimligini (hook'un mint edilmis token'i) varsayilan yap -
        # hook script'leri user_id'yi ayrica göndermiyor, JWT'den zaten biliniyor.
        user_id = request.user_id if request.user_id is not None else int(user["sub"])

        project_id = request.project_id
        if project_id is None and request.project_name:
            cursor.execute("SELECT id FROM projects WHERE name = %s", (request.project_name,))
            row = cursor.fetchone()
            project_id = row["id"] if row else None

        cursor.execute(
            """
            INSERT INTO ai_audit_log
                (user_id, project_id, event_type, tool_name, file_path, query_text, result, detail, latency_ms)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING id
            """,
            (
                user_id, project_id, request.event_type, request.tool_name,
                request.file_path, request.query_text, request.result,
                json.dumps(request.detail) if request.detail is not None else None,
                request.latency_ms
            )
        )
        conn.commit()
        return cursor.fetchone()

    finally:
        cursor.close()
        conn.close()

@app.get("/health")
def health():
    return {"status": "ok"}