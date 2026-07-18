from datetime import datetime, timedelta, timezone
from typing import Literal

from jose import JWTError, jwt

from .config import settings

Role = Literal["admin", "developer"]


def create_token(user_id: str, role: Role, expires_minutes: int = 60) -> str:
    payload = {
        "sub": user_id,
        "role": role,
        "exp": datetime.now(timezone.utc) + timedelta(minutes=expires_minutes),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def verify_token(token: str) -> dict:
    """Raises jose.JWTError if the token is invalid or expired."""
    return jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])


def require_role(token: str, allowed: tuple[Role, ...]) -> dict:
    claims = verify_token(token)
    if claims.get("role") not in allowed:
        raise PermissionError(f"role '{claims.get('role')}' not in {allowed}")
    return claims
