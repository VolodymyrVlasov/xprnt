from datetime import timedelta
from typing import AsyncGenerator, Optional

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import AsyncSessionLocal
from src.models.user import Users
from src.repository.user import user_repo
from src.services.access import aware, session_of, utcnow
from src.services.auth import verify_token

security = HTTPBearer()
security_optional = HTTPBearer(auto_error=False)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session


async def _authenticate(token: str, request: Request, db: AsyncSession) -> Users:
    """The session and the switch of the person are checked on every request, so access closes at once."""
    session = await session_of(db, verify_token(token, token_type="access"))
    user = await user_repo.get(db, session.user_id) if session else None
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session closed")
    if utcnow() - aware(session.seen_at) > timedelta(minutes=5):
        session.seen_at = utcnow()
        await db.commit()
    request.state.session_id = session.id
    return user


async def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: AsyncSession = Depends(get_db),
) -> Users:
    return await _authenticate(credentials.credentials, request, db)


async def get_current_user_optional(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security_optional),
    db: AsyncSession = Depends(get_db),
) -> Optional[Users]:
    if not credentials:
        return None
    try:
        return await _authenticate(credentials.credentials, request, db)
    except HTTPException:
        return None


def require_role(*roles: str):
    """Dependency factory that enforces role-based access."""

    async def check(current_user: Users = Depends(get_current_user)) -> Users:
        role_name = current_user.role.role if current_user.role else ""
        if role_name not in roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Required role: {roles}. Your role: {role_name}",
            )
        return current_user

    return check


# ── App-state service accessors ───────────────────────────────────────────────

def get_redis(request: Request):
    return request.app.state.redis


def get_sms_service(request: Request):
    return request.app.state.sms_service


def get_otp_service(request: Request):
    return request.app.state.otp_service


def get_google_auth_service(request: Request):
    return request.app.state.google_auth
