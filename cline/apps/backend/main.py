from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from database import get_connection
from auth import verify_password, create_access_token, hash_password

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
            token = create_access_token({
                "sub": str(user["id"]),
                "email": user["email"],
                "role_id": user["role_id"]
            })
            return {
                "access_token": token,
                "token_type": "bearer",
                "role_id": user["role_id"],
                "is_password_set": False
            }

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
            "role_id": user["role_id"],
            "is_password_set": True
        }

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

        hashed = hash_password(request.password)

        cursor.execute(
            "UPDATE users SET password_hash = %s, is_password_set = true WHERE email = %s",
            (hashed, request.email)
        )
        conn.commit()

        return {"message": "Şifre başarıyla belirlendi."}

    finally:
        cursor.close()
        conn.close()

@app.get("/health")
def health():
    return {"status": "ok"}
