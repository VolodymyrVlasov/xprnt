"""Sign-in: sessions, the lock after wrong passwords, the one-time link that lets an employee set a password."""
import re
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any, Iterable, Optional

from fastapi import HTTPException, Request, Response, status
from jose import JWTError, jwt
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.models.staff import Employees, UserSessions
from src.models.user import Users
from src.schemas.staff import Access
from src.services.auth import create_access_token, create_refresh_token, hash_password

REFRESH_COOKIE = "refresh_token"
MIN_PASSWORD = 8
STAFF_ROLES = ("admin", "manager", "prepress", "postpress")
LINK_DEAD = "Посилання більше не діє"


def utcnow() -> datetime:
    return datetime.now(tz=timezone.utc)


def aware(at: datetime) -> datetime:
    """SQLite of the tests returns times without a zone."""
    return at if at.tzinfo else at.replace(tzinfo=timezone.utc)


# who writes down what nobody has asked for: a payment from the service, a receipt repeated at night
SYSTEM: Any = SimpleNamespace(id=None, name="Система", lastname="", role=None, extra_roles=[])


def role_of(user: Users) -> str:
    """The highest right of a person: the admin, then the manager, prepress, postpress."""
    return user.role.role if user.role else ""


def roles_of(user: Users) -> list[str]:
    """Every right of a person, the highest first. What a person may do is what any of them allows."""
    return sort_roles([role_of(user), *(user.extra_roles or [])])


def sort_roles(roles: Iterable[str]) -> list[str]:
    known = {*roles}
    return [r for r in STAFF_ROLES if r in known] or [*known]


def full_name(user: Users) -> str:
    return f"{user.name} {user.lastname or ''}".strip()


# ---------------------------------------------------------------- sessions

def device_of(user_agent: str) -> str:
    browsers = (("Edg/", "Edge"), ("OPR/", "Opera"), ("Firefox/", "Firefox"), ("Chrome/", "Chrome"), ("CriOS/", "Chrome"), ("Safari/", "Safari"))
    systems = (("iPhone", "iPhone"), ("iPad", "iPad"), ("Android", "Android"), ("Windows", "Windows"), ("Mac OS X", "macOS"), ("Linux", "Linux"))
    found = [next((name for mark, name in names if mark in user_agent), "") for names in (browsers, systems)]
    return ", ".join(x for x in found if x) or "Невідомий пристрій"


def set_refresh_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=REFRESH_COOKIE,
        value=token,
        httponly=True,
        samesite="lax",
        max_age=settings.JWT_REFRESH_TOKEN_EXPIRE_DAYS * 86400,
    )


def issue_tokens(user: Users, session_id: uuid.UUID, response: Response) -> str:
    data = {"sub": str(user.id), "role": role_of(user), "sid": str(session_id)}
    set_refresh_cookie(response, create_refresh_token(data))
    return create_access_token(data)


async def sign_in(db: AsyncSession, user: Users, request: Request, response: Response) -> str:
    """The only way to get tokens: every method of login ends here."""
    if not user.is_active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Вхід вимкнено")
    session = UserSessions(user_id=user.id, device=device_of(request.headers.get("user-agent", "")))
    user.last_login_at = utcnow()
    db.add(session)
    await db.commit()
    await db.refresh(user)
    return issue_tokens(user, session.id, response)


async def session_of(db: AsyncSession, payload: dict) -> Optional[UserSessions]:
    """The live session of a token; None — closed, or the token is older than the sessions."""
    try:
        sid, user_id = uuid.UUID(payload.get("sid") or ""), uuid.UUID(payload.get("sub") or "")
    except ValueError:
        return None
    found = await db.execute(select(UserSessions).where(UserSessions.id == sid, UserSessions.user_id == user_id))
    return found.scalar_one_or_none()


async def close_sessions(db: AsyncSession, user_id: uuid.UUID, keep: Optional[uuid.UUID] = None) -> None:
    """Without commit."""
    q = delete(UserSessions).where(UserSessions.user_id == user_id)
    await db.execute(q if keep is None else q.where(UserSessions.id != keep))


async def open_sessions(db: AsyncSession, user_id: uuid.UUID) -> list[UserSessions]:
    since = utcnow() - timedelta(days=settings.JWT_REFRESH_TOKEN_EXPIRE_DAYS)
    found = await db.execute(
        select(UserSessions)
        .where(UserSessions.user_id == user_id, UserSessions.seen_at > since)
        .order_by(UserSessions.seen_at.desc())
    )
    return list(found.scalars().all())


# ---------------------------------------------------------------- wrong passwords

def _fail_key(email: str) -> str:
    return f"login_fail:{email.strip().lower()}"


def _locked() -> HTTPException:
    return HTTPException(
        status.HTTP_429_TOO_MANY_REQUESTS, f"Вхід заблоковано на {settings.LOGIN_LOCK_MINUTES} хв."
    )


async def check_lock(redis, email: str) -> None:
    if int(await redis.get(_fail_key(email)) or 0) >= settings.LOGIN_MAX_ATTEMPTS:
        raise _locked()


async def wrong_password(redis, email: str) -> HTTPException:
    """Counts the failure and returns the error to raise. The same for an unknown e-mail."""
    key = _fail_key(email)
    n = await redis.incr(key)
    await redis.expire(key, settings.LOGIN_LOCK_MINUTES * 60)
    left = settings.LOGIN_MAX_ATTEMPTS - n
    if left <= 0:
        return _locked()
    word = "спроба" if left == 1 else "спроби"
    return HTTPException(
        status.HTTP_401_UNAUTHORIZED,
        f"Залишилось {left} {word}, потім вхід заблокується на {settings.LOGIN_LOCK_MINUTES} хв.",
    )


async def forget_failures(redis, email: str) -> None:
    await redis.delete(_fail_key(email))


# ---------------------------------------------------------------- password and its link

def set_password(user: Users, password: str) -> None:
    if len(password) < MIN_PASSWORD:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Пароль: щонайменше {MIN_PASSWORD} знаків")
    # bcrypt reads only 72 bytes and would silently ignore the rest
    if len(password.encode()) > 72:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Пароль задовгий")
    user.hashed_password = hash_password(password)
    user.password_changed_at = utcnow()


def link_token(employee: Employees) -> str:
    """The link for a person without a password: the same one while it is valid. Without commit."""
    if not employee.link_nonce or aware(employee.link_until) <= utcnow():
        employee.link_nonce = secrets.token_urlsafe(24)
        employee.link_until = utcnow() + timedelta(days=settings.ACCESS_LINK_DAYS)
    return jwt.encode(
        {"sub": str(employee.id), "n": employee.link_nonce, "type": "link", "exp": aware(employee.link_until)},
        settings.JWT_SECRET,
        algorithm=settings.JWT_ALGORITHM,
    )


def drop_link(employee: Employees) -> None:
    employee.link_nonce = employee.link_until = None


async def employee_by_link(db: AsyncSession, token: str) -> Employees:
    dead = HTTPException(status.HTTP_410_GONE, LINK_DEAD)
    try:
        data = jwt.decode(token, settings.JWT_SECRET, algorithms=[settings.JWT_ALGORITHM])
        employee_id = uuid.UUID(data.get("sub") or "")
    except (JWTError, ValueError):
        raise dead
    found = await db.execute(select(Employees).where(Employees.id == employee_id).with_for_update(of=Employees))
    e = found.scalar_one_or_none()
    if data.get("type") != "link" or not e or not e.link_nonce or not e.user.is_active:
        raise dead
    if not secrets.compare_digest(e.link_nonce, str(data.get("n"))):
        raise dead
    return e


def access_of(e: Employees) -> Access:
    u = e.user
    state = "active" if u.hashed_password else "reset" if u.password_changed_at else "new"
    return Access(
        enabled=u.is_active,
        state=state,
        last_login_at=u.last_login_at and aware(u.last_login_at),
        link_until=e.link_until and aware(e.link_until),
        changed_at=e.access_changed_at and aware(e.access_changed_at),
        changed_by=e.access_changed_by,
    )


def email_valid(s: str) -> bool:
    return bool(re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", s))
