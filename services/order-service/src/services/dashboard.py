"""The dashboard of a person: which widgets, how wide and in which order."""
from sqlalchemy.ext.asyncio import AsyncSession

from src.models.analytics import DashboardViews
from src.models.user import Users
from src.schemas.analytics import Layout, Widget
from src.services.access import role_of
from src.services.staff import bad

_WORKER = (("schedule", 2), ("schedule_week", 1), ("attention", 3))
# Dashboard-Admin, Dashboard-Prepress
DEFAULT = {
    "admin": (("finance", 3), ("revenue", 2), ("top", 1), ("channels", 1), ("schedule", 2), ("attention", 2), ("orders", 1)),
    "manager": (("attention", 2), ("orders", 1)),
    "prepress": _WORKER,
    "postpress": _WORKER,
}


def default_layout(role: str) -> Layout:
    return Layout(widgets=[Widget(id=i, w=w, order=n, hidden=False) for n, (i, w) in enumerate(DEFAULT.get(role, ()))])


async def layout(db: AsyncSession, user: Users) -> Layout:
    row = await db.get(DashboardViews, user.id)
    return Layout(widgets=row.widgets) if row else default_layout(role_of(user))


async def save_layout(db: AsyncSession, user: Users, b: Layout) -> Layout:
    if len({w.id for w in b.widgets}) != len(b.widgets):
        raise bad("Віджети не можуть повторюватись")
    await db.merge(DashboardViews(user_id=user.id, widgets=[w.model_dump() for w in b.widgets]))
    await db.commit()
    return b


async def reset_layout(db: AsyncSession, user: Users) -> Layout:
    if row := await db.get(DashboardViews, user.id):
        await db.delete(row)
        await db.commit()
    return default_layout(role_of(user))
