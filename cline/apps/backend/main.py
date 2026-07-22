import os
from datetime import datetime, timedelta
from fastapi import FastAPI, HTTPException, Header, Depends
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional
from database import get_connection
from auth import verify_password, create_access_token, hash_password, decode_token
from email_service import generate_code, send_verification_code

SELF_ASSIGNABLE_ROLES = {"frontend", "backend"}
CODE_EXPIRY_MINUTES = 10
WORKSPACE_ROOT = os.getenv("WORKSPACE_ROOT", "./workspace")
DURATION_DAYS = {"1_day": 1, "1_week": 7, "1_month": 30}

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
    role: Optional[str] = None

class RequestCodeRequest(BaseModel):
    email: str

class CreateProjectRequest(BaseModel):
    name: str

class CreatePermissionRequest(BaseModel):
    project_id: int
    file_path: str
    note: Optional[str] = None

class ApprovePermissionRequest(BaseModel):
    duration: str  # "1_day" | "1_week" | "1_month" | "custom"
    custom_date: Optional[str] = None  # ISO date (YYYY-MM-DD), sadece duration == "custom" iken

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

        cursor.execute("SELECT name FROM roles WHERE id = %s", (user["role_id"],))
        role = cursor.fetchone()

        return {
            "access_token": token,
            "token_type": "bearer",
            "role_id": user["role_id"],
            "role_name": role["name"] if role else None,
            "first_name": user.get("first_name"),
            "last_name": user.get("last_name")
        }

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

        if request.role is not None and user["role_name"] == "manager":
            # Mevcut rolü zaten manager olan bir hesabın rolü bu uçtan asla değiştirilemez.
            raise HTTPException(status_code=400, detail="Bu hesabın rolü değiştirilemez.")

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

        if request.role is not None:
            if request.role not in SELF_ASSIGNABLE_ROLES:
                raise HTTPException(status_code=400, detail="Geçersiz rol seçimi.")

            cursor.execute("SELECT id FROM roles WHERE name = %s", (request.role,))
            role = cursor.fetchone()
            if not role:
                raise HTTPException(status_code=400, detail="Geçersiz rol seçimi.")

            cursor.execute(
                "UPDATE users SET password_hash = %s, is_password_set = true, role_id = %s WHERE email = %s",
                (hashed, role["id"], request.email)
            )
        else:
            cursor.execute(
                "UPDATE users SET password_hash = %s, is_password_set = true WHERE email = %s",
                (hashed, request.email)
            )

        conn.commit()

        return {"message": "Şifre başarıyla belirlendi."}

    finally:
        cursor.close()
        conn.close()

@app.get("/roles/assignable")
def get_assignable_roles():
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute(
            "SELECT id, name FROM roles WHERE name = ANY(%s) ORDER BY name",
            (list(SELF_ASSIGNABLE_ROLES),)
        )
        roles = cursor.fetchall()
        return roles

    finally:
        cursor.close()
        conn.close()

@app.get("/projects")
def list_projects(user: dict = Depends(get_current_user)):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute(
            """
            SELECT p.id, p.name, p.created_by, p.created_at,
                   COALESCE(json_agg(
                       json_build_object('id', f.id, 'folder_name', f.folder_name, 'folder_path', f.folder_path)
                   ) FILTER (WHERE f.id IS NOT NULL), '[]') AS folders
            FROM projects p
            LEFT JOIN project_folders f ON f.project_id = p.id
            GROUP BY p.id
            ORDER BY p.created_at DESC
            """
        )
        return cursor.fetchall()

    finally:
        cursor.close()
        conn.close()

@app.post("/projects")
def create_project(request: CreateProjectRequest, user: dict = Depends(require_manager)):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute(
            "INSERT INTO projects (name, created_by) VALUES (%s, %s) RETURNING id, name, created_by, created_at",
            (request.name, int(user["sub"]))
        )
        project = cursor.fetchone()

        folders = []
        for folder_name in ("FRONTEND", "BACKEND"):
            folder_path = f"{folder_name}/"
            cursor.execute(
                "INSERT INTO project_folders (project_id, folder_name, folder_path) VALUES (%s, %s, %s) RETURNING id, folder_name, folder_path",
                (project["id"], folder_name, folder_path)
            )
            folders.append(cursor.fetchone())

        conn.commit()

        # Fiziksel klasörleri de oluştur (best-effort; DB kaydı asıl kaynak)
        try:
            project_dir = os.path.join(WORKSPACE_ROOT, request.name)
            os.makedirs(os.path.join(project_dir, "FRONTEND"), exist_ok=True)
            os.makedirs(os.path.join(project_dir, "BACKEND"), exist_ok=True)
        except OSError:
            pass

        return {**project, "folders": folders}

    finally:
        cursor.close()
        conn.close()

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

@app.get("/health")
def health():
    return {"status": "ok"}
