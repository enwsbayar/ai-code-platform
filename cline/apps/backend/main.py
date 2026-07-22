from datetime import datetime, timedelta
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from typing import Optional
from database import get_connection
from auth import verify_password, create_access_token, hash_password
from email_service import generate_code, send_verification_code

SELF_ASSIGNABLE_ROLES = {"frontend", "backend"}
CODE_EXPIRY_MINUTES = 10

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

@app.post("/auth/login")
def login(request: LoginRequest):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute(
            "SELECT id, email, password_hash, role_id, is_password_set FROM users WHERE email = %s",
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

        return {
            "access_token": token,
            "token_type": "bearer",
            "role_id": user["role_id"]
        }

    finally:
        cursor.close()
        conn.close()

@app.post("/auth/request-code")
def request_code(request: RequestCodeRequest):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute("SELECT id FROM users WHERE email = %s", (request.email,))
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

        return {"message": "Doğrulama kodu e-postanıza gönderildi."}

    finally:
        cursor.close()
        conn.close()

@app.post("/auth/set-password")
def set_password(request: SetPasswordRequest):
    conn = get_connection()
    cursor = conn.cursor()

    try:
        cursor.execute(
            "SELECT id FROM users WHERE email = %s",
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

@app.get("/health")
def health():
    return {"status": "ok"}
