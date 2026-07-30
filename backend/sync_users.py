import json
import os
from database import get_connection
from auth import hash_password
from dotenv import load_dotenv

load_dotenv()

def sync_users():
    with open("users.json", "r", encoding="utf-8") as f:
        users = json.load(f)

    conn = get_connection()
    cursor = conn.cursor()

    try:
        for user in users:
            # Rol id'sini bul
            cursor.execute("SELECT id FROM roles WHERE name = %s", (user["role"],))
            role = cursor.fetchone()

            if not role:
                print(f"Rol bulunamadı: {user['role']}, atlanıyor...")
                continue

            # Kullanıcı zaten var mı kontrol et
            cursor.execute("SELECT id FROM users WHERE email = %s", (user["email"],))
            existing = cursor.fetchone()

            if existing:
                # Güncelle
                cursor.execute("""
                    UPDATE users SET
                        first_name = %s,
                        last_name = %s,
                        title = %s,
                        department = %s,
                        role_id = %s
                    WHERE email = %s
                """, (
                    user["first_name"],
                    user["last_name"],
                    user["title"],
                    user["department"],
                    role["id"],
                    user["email"]
                ))
                print(f"Güncellendi: {user['email']}")
            else:
                # Yeni ekle
                cursor.execute("""
                    INSERT INTO users (email, password_hash, first_name, last_name, title, department, role_id, is_password_set)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, false)
                """, (
                    user["email"],
                    "",
                    user["first_name"],
                    user["last_name"],
                    user["title"],
                    user["department"],
                    role["id"]
                ))
                print(f"Eklendi: {user['email']}")

        conn.commit()
        print("Senkronizasyon tamamlandı.")

    except Exception as e:
        conn.rollback()
        print(f"Hata: {e}")
    finally:
        cursor.close()
        conn.close()

if __name__ == "__main__":
    sync_users()
