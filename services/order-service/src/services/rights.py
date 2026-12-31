"""«Права доступу»: what every role may do. The admin always may everything.

The defaults are in rights_default.json, compared with lib/permissions.ts by a test of admin-v2; the table keeps only
what the admin has changed.
"""
import json
from pathlib import Path

from fastapi import Depends, HTTPException, status
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_current_user, get_db
from src.models.staff import RoleRights
from src.models.user import Users
from src.services.access import role_of, roles_of

_DEFAULT = json.loads((Path(__file__).parent.parent / "rights_default.json").read_text())
KEYS = frozenset(_DEFAULT["keys"])
ADMIN_ONLY = frozenset(_DEFAULT["adminOnly"])
ROLES = tuple(_DEFAULT["sections"])


def default_right(role: str, key: str) -> bool:
    return key in _DEFAULT["sections"].get(role, ()) or key in _DEFAULT["others"].get(role, ())


async def changed_rights(db: AsyncSession, user: Users) -> dict[str, bool]:
    """What differs from the defaults of the roles of a person taken together; the panel applies it to its menu."""
    roles = [r for r in roles_of(user) if r in ROLES]
    rows = await db.execute(select(RoleRights).where(RoleRights.role.in_(roles)))
    changed = {(r.role, r.key): r.allowed for r in rows.scalars()}
    out = {}
    for key in {k for _, k in changed}:
        now = any(changed.get((r, key), default_right(r, key)) for r in roles)
        if now != any(default_right(r, key) for r in roles):
            out[key] = now
    return out


async def has_right(db: AsyncSession, user: Users, key: str) -> bool:
    if role_of(user) == "admin":
        return True
    if key in ADMIN_ONLY:
        return False
    for role in roles_of(user):
        if role in ROLES:
            row = await db.get(RoleRights, (role, key))
            if row.allowed if row else default_right(role, key):
                return True
    return False


def require_right(key: str):
    """Access to a section by the table of rights: use it for every endpoint of the section."""

    async def check(user: Users = Depends(get_current_user), db: AsyncSession = Depends(get_db)) -> Users:
        if not await has_right(db, user, key):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Немає доступу до розділу")
        return user

    return check


async def matrix(db: AsyncSession) -> dict[str, bool]:
    """`section:role` → allowed, only what is changed."""
    rows = await db.execute(select(RoleRights))
    return {f"{r.key}:{r.role}": r.allowed for r in rows.scalars()}


async def save_matrix(db: AsyncSession, values: dict[str, bool]) -> None:
    """Replaces the whole table; an empty one is «Скинути до стандартних»."""
    rows = []
    for name, allowed in values.items():
        key, _, role = name.rpartition(":")
        if key not in KEYS or role not in ROLES:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Невідоме право: {name}")
        if key in ADMIN_ONLY and allowed:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Це право має лише адміністратор")
        if allowed != default_right(role, key):
            rows.append(RoleRights(role=role, key=key, allowed=allowed))
    await db.execute(delete(RoleRights))
    db.add_all(rows)
    await db.commit()
