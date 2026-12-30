import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.database import AsyncSessionLocal
from src.models.reference import Roles, Teams
from src.models.staff import Branches, Employees
from src.models.user import Users
from src.services.access import STAFF_ROLES, link_token
from src.services.contracts import seed_templates
from src.services.modules import seed_programs
from src.services.office import seed_reasons
from src.services.people import make_missing_cards, write_card
from src.services.rooms import seed_rooms

logger = logging.getLogger(__name__)


async def seed_reference_data() -> None:
    async with AsyncSessionLocal() as db:
        await _seed_roles(db)
        await _seed_teams(db)
        await seed_reasons(db)
        await seed_programs(db)
        await seed_rooms(db)
        await seed_templates(db)


async def seed_staff() -> None:
    """A branch to work in, a card in «Працівники» for every user with a staff role, and the way in for the first admin."""
    async with AsyncSessionLocal() as db:
        branch = await _seed_branch(db)
        await _seed_employee_cards(db, branch)
        await first_admin_link(db)


# ── helpers ────────────────────────────────────────────────────────────────

async def _seed_roles(db: AsyncSession) -> None:
    for role_name in ["admin", "manager", "prepress", "postpress", "client"]:
        result = await db.execute(select(Roles).where(Roles.role == role_name))
        if not result.scalar_one_or_none():
            db.add(Roles(role=role_name))
            logger.info("Seeded role: %s", role_name)
    await db.commit()


async def _seed_teams(db: AsyncSession) -> None:
    for name in ["Препрес", "Постпрес", "Менеджери"]:
        result = await db.execute(select(Teams).where(Teams.name == name))
        if not result.scalar_one_or_none():
            db.add(Teams(name=name))
            logger.info("Seeded team: %s", name)
    await db.commit()


async def _seed_branch(db: AsyncSession) -> Branches:
    branch = (await db.execute(select(Branches).order_by(Branches.created_at).limit(1))).scalar_one_or_none()
    if not branch:
        # the address and phones are entered in «Філії»
        hours = {"days": [1, 2, 3, 4, 5], "start": "10:00", "end": "19:00", "lunchStart": "13:00", "lunchMinutes": 0}
        branch = Branches(name="Основна філія", hours=hours)
        db.add(branch)
        await db.commit()
        logger.info("Seeded the first branch")
    return branch


async def _seed_employee_cards(db: AsyncSession, branch: Branches) -> None:
    found = await db.execute(
        select(Users.id, Roles.role)
        .join(Roles, Users.role_id == Roles.id)
        .outerjoin(Employees, Employees.id == Users.id)
        .where(Roles.role.in_(STAFF_ROLES), Employees.id.is_(None))
    )
    for user_id, role in found.all():
        title = {"admin": "Адміністратор", "manager": "Менеджер"}.get(role, "Друкар")
        db.add(Employees(id=user_id, title=title, branch_id=branch.id))
    await db.commit()
    await make_missing_cards(db)


async def first_admin_link(db: AsyncSession, email: str = "") -> None:
    """While no admin has a password, writes a one-time link to the log. The password itself is never in the code.

    With an e-mail (python -m src.admin_link EMAIL) — for that admin, also when the password is lost.
    """
    admins = select(Employees).join(Users, Users.id == Employees.id).join(Roles, Roles.id == Users.role_id)
    admins = admins.where(Roles.role == "admin", Users.is_active).order_by(Employees.created_at)
    everybody = list((await db.execute(admins)).scalars())
    if email:
        e = next((x for x in everybody if (x.user.email or "").lower() == email.strip().lower()), None)
        if not e:
            logger.warning("No active admin with this e-mail")
            return
    elif any(x.user.hashed_password for x in everybody):
        return
    else:
        wanted = settings.ADMIN_EMAIL.strip().lower()
        e = everybody[0] if everybody else None
        if not e and not wanted:
            logger.warning("There is no admin: set ADMIN_EMAIL and restart")
            return
        if not e:
            branch = await _seed_branch(db)
            role_id = (await db.execute(select(Roles.id).where(Roles.role == "admin"))).scalar_one()
            user = Users(email=wanted, name="Адміністратор", lastname="", role_id=role_id)
            db.add(user)
            await db.flush()
            e = Employees(id=user.id, title="Адміністратор", branch_id=branch.id)
            db.add(e)
            await db.flush()
            await db.refresh(e, ["user"])
            await write_card(db, None, e, e.user)
        elif wanted and e.user.email != wanted:
            was = {"phone": e.user.phone1 or "", "email": e.user.email or "", "telegram": e.user.telegram or ""}
            e.user.email = wanted
            await write_card(db, None, e, e.user, was)
    token = link_token(e)
    await db.commit()
    # print: the log level of the server hides info
    print(f"Sign-in link of the admin {e.user.email}: {settings.ADMIN_URL}/set-password#{token}", flush=True)
