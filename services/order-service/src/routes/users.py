import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.dependencies import get_current_user, get_db, require_role
from src.models.staff import Employees, UserSessions
from src.models.user import Users
from src.repository.user import user_repo
from src.schemas.user import MeResponse, UserResponse, UserUpdate
from src.schemas.staff import PasswordInput, ProfileInput, SessionRow, UserAccess
from src.services.access import STAFF_ROLES, close_sessions, open_sessions, roles_of, set_password
from src.services import people
from src.services.auth import verify_password
from src.services.rights import changed_rights
from src.services.staff import bad, check_contacts, clean_contacts, conflict
from src.services.user import update_user

router = APIRouter(prefix="/users", tags=["users"])


def _main(u: Users) -> dict[str, str]:
    """What the card of an employee has from the sign-in, before a change."""
    return {"phone": u.phone1 or "", "email": u.email or "", "telegram": people._telegram(u.telegram or "")}


async def _me(db: AsyncSession, me: Users) -> MeResponse:
    out = MeResponse.model_validate(me)
    out.rights, out.roles = await changed_rights(db, me), roles_of(me)
    return out


@router.get("/me", response_model=MeResponse)
async def get_me(db: AsyncSession = Depends(get_db), current_user: Users = Depends(get_current_user)):
    return await _me(db, current_user)


@router.put("/me", response_model=MeResponse)
async def update_me(data: ProfileInput, db: AsyncSession = Depends(get_db), me: Users = Depends(get_current_user)):
    email, phone = clean_contacts(data.email, data.phone)
    if not data.name or not data.lastname:
        raise bad("Вкажіть імʼя й прізвище")
    if not email:
        raise bad("Перевірте e-mail")
    await check_contacts(db, me.id, email, phone)
    e = await db.get(Employees, me.id)
    main = _main(me)
    me.name, me.lastname, me.email, me.phone1 = data.name, data.lastname, email, phone or None
    me.telegram = data.telegram or None
    try:
        if e:
            await people.write_card(db, me, e, me, main)
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise conflict("Такий e-mail уже використовується")
    return await _me(db, me)


async def _access(db: AsyncSession, me: Users, current: uuid.UUID) -> UserAccess:
    # the city of a session needs an address book of IP addresses, so it stays empty
    return UserAccess(
        password_at=me.password_changed_at,
        sessions=[
            SessionRow(id=s.id, device=s.device, at=s.seen_at, current=s.id == current)
            for s in await open_sessions(db, me.id)
        ],
    )


@router.get("/me/access", response_model=UserAccess)
async def my_access(request: Request, db: AsyncSession = Depends(get_db), me: Users = Depends(get_current_user)):
    return await _access(db, me, request.state.session_id)


@router.post("/me/password", response_model=UserAccess)
async def change_password(
    data: PasswordInput, request: Request, db: AsyncSession = Depends(get_db), me: Users = Depends(get_current_user)
):
    """Other sessions are closed: the old password may be known to somebody."""
    if not me.hashed_password or not verify_password(data.current, me.hashed_password):
        raise bad("Поточний пароль неправильний")
    if data.next == data.current:
        raise bad("Новий пароль збігається з поточним")
    set_password(me, data.next)
    await close_sessions(db, me.id, keep=request.state.session_id)
    await db.commit()
    return await _access(db, me, request.state.session_id)


@router.delete("/me/sessions/{session_id}", response_model=UserAccess)
async def close_session(
    session_id: uuid.UUID, request: Request, db: AsyncSession = Depends(get_db), me: Users = Depends(get_current_user)
):
    if session_id == request.state.session_id:
        raise conflict("Це поточний сеанс")
    session = await db.get(UserSessions, session_id)
    if session and session.user_id == me.id:
        await db.delete(session)
        await db.commit()
    return await _access(db, me, request.state.session_id)


@router.get("/", response_model=list[UserResponse])
async def list_users(
    skip: int = 0,
    limit: int = 20,
    db: AsyncSession = Depends(get_db),
    _: Users = Depends(require_role("manager", "admin")),
):
    return await user_repo.get_all(db, skip=skip, limit=limit)


@router.get("/{user_id}", response_model=UserResponse)
async def get_user(
    user_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: Users = Depends(get_current_user),
):
    if current_user.id != user_id:
        role_name = current_user.role.role if current_user.role else ""
        if role_name not in ("manager", "admin"):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    user = await user_repo.get(db, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found")
    return user


@router.put("/{user_id}", response_model=UserResponse)
async def update_user_route(
    user_id: uuid.UUID,
    data: UserUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: Users = Depends(get_current_user),
):
    if current_user.id != user_id:
        role_name = current_user.role.role if current_user.role else ""
        target = await user_repo.get(db, user_id)
        # employees are edited in «Працівники», only by the admin
        staff = bool(target and target.role and target.role.role in STAFF_ROLES)
        if role_name != "admin" and (role_name != "manager" or staff):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    if data.phone1:
        # a phone is a login: nobody may take the one of another person
        _, data.phone1 = clean_contacts("", data.phone1)
        await check_contacts(db, user_id, "", data.phone1)
    e = await db.get(Employees, user_id)
    main = _main(e.user) if e else None
    user = await update_user(db, user_id, data)
    if e:
        await people.write_card(db, current_user, e, user, main)
        await db.commit()
    return user
