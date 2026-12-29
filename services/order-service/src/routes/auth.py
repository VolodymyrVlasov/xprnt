import logging
import secrets
from functools import lru_cache

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.dependencies import get_db, get_otp_service
from src.models.reference import Roles
from src.models.user import Users
from src.repository.company import company_repo
from src.repository.user import user_repo
from src.schemas.auth import (
    GoogleAuthUrlResponse,
    GoogleCallbackResponse,
    LoginRequest,
    RegisterRequest,
    SMSSendCodeRequest,
    SMSVerifyRequest,
    SMSVerifyResponse,
    TokenResponse,
)
from src.schemas.staff import LinkAccept, LinkInput, LinkPerson
from src.services.access import (
    REFRESH_COOKIE,
    check_lock,
    close_sessions,
    drop_link,
    employee_by_link,
    forget_failures,
    full_name,
    issue_tokens,
    session_of,
    set_password,
    sign_in,
    utcnow,
    wrong_password,
)
from src.services import modules
from src.services.auth import hash_password, verify_password, verify_token
from src.utils.phone import normalize_phone

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["auth"])

_DEFAULT_ROLE = "client"


@lru_cache
def _nobody() -> str:
    """A hash no password fits, for e-mails without an account."""
    return hash_password(secrets.token_urlsafe(16))


async def _get_or_create_default_role(db: AsyncSession) -> Roles:
    result = await db.execute(select(Roles).where(Roles.role == _DEFAULT_ROLE))
    role = result.scalar_one_or_none()
    if not role:
        role = Roles(role=_DEFAULT_ROLE)
        db.add(role)
        await db.commit()
        await db.refresh(role)
    return role


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def register(data: RegisterRequest, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    existing = await user_repo.get_by_email(db, data.email)
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Email already registered")

    company_name = data.company_name or f"{data.name} {data.lastname}".strip()
    company = await company_repo.get_by_edrpou(db, data.company_edrpou)
    if not company:
        company = await company_repo.create(
            db, {"edrpou_code": data.company_edrpou, "name": company_name}
        )

    role = await _get_or_create_default_role(db)

    user = await user_repo.create(
        db,
        {
            "email": data.email,
            "hashed_password": hash_password(data.password),
            "name": data.name,
            "lastname": data.lastname,
            "phone1": data.phone1,
            "company_id": company.id,
            "role_id": role.id,
        },
    )

    await company_repo.update(db, company, {"contact_user_id": user.id})

    access_token = await sign_in(db, user, request, response)
    return TokenResponse(access_token=access_token)


@router.post("/login", response_model=TokenResponse)
async def login(data: LoginRequest, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    redis = request.app.state.redis
    await check_lock(redis, data.email)
    user = await user_repo.get_by_email(db, data.email)
    # the same work for an unknown e-mail: neither the answer nor its time tells who has an account
    known = bool(user and user.hashed_password)
    if not verify_password(data.password, user.hashed_password if known else _nobody()) or not known:
        raise await wrong_password(redis, data.email)
    await forget_failures(redis, data.email)
    return TokenResponse(access_token=await sign_in(db, user, request, response))


@router.post("/refresh", response_model=TokenResponse)
async def refresh(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    token = request.cookies.get(REFRESH_COOKIE)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token missing")

    session = await session_of(db, verify_token(token, token_type="refresh"))
    user = await user_repo.get(db, session.user_id) if session else None
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session closed")
    session.seen_at = utcnow()
    await db.commit()
    return TokenResponse(access_token=issue_tokens(user, session.id, response))


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    token = request.cookies.get(REFRESH_COOKIE)
    if token:
        try:
            session = await session_of(db, verify_token(token, token_type="refresh"))
        except HTTPException:
            session = None
        if session:
            await db.delete(session)
            await db.commit()
    response.delete_cookie(REFRESH_COOKIE)


# ── First password by a link ──────────────────────────────────────────────────

@router.post("/link/check", response_model=LinkPerson)
async def link_check(data: LinkInput, db: AsyncSession = Depends(get_db)):
    user = (await employee_by_link(db, data.token)).user
    return LinkPerson(name=full_name(user), email=user.email or "")


@router.post("/link/accept", response_model=TokenResponse)
async def link_accept(data: LinkAccept, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    employee = await employee_by_link(db, data.token)
    user = employee.user
    set_password(user, data.password)
    drop_link(employee)
    await close_sessions(db, user.id)
    if user.email:
        await forget_failures(request.app.state.redis, user.email)
    return TokenResponse(access_token=await sign_in(db, user, request, response))


# ── SMS OTP ───────────────────────────────────────────────────────────────────

@router.post("/sms/send-code")
async def sms_send_code(
    data: SMSSendCodeRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    sms_service = await modules.sms_service(db)
    if not sms_service:
        raise HTTPException(status.HTTP_409_CONFLICT, "Вхід за кодом із SMS вимкнено")
    phone = normalize_phone(data.phone)
    otp_service = get_otp_service(request)
    code = await otp_service.generate_and_store(phone)
    result: dict = {"message": "Code sent", "expires_in": settings.OTP_EXPIRE_MINUTES * 60}
    # every SMS is paid for: a stranger's number gets none, and the answer does not tell it.
    # The site lets new clients in by SMS later, with its own limit on the number of messages.
    if not await user_repo.get_by_phone(db, phone):
        return result
    if not await sms_service.send_otp(phone, code):
        await otp_service.delete(phone)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "SMS не надіслано")
    if settings.ENV == "dev":
        result["dev_code"] = code
    return result


@router.post("/sms/verify", response_model=SMSVerifyResponse)
async def sms_verify(
    data: SMSVerifyRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    phone = normalize_phone(data.phone)
    otp_service = get_otp_service(request)

    valid = await otp_service.verify(phone, data.code)
    if not valid:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid code")

    user = await user_repo.get_by_phone(db, phone)
    is_new_user = False

    if not user:
        if not data.name or not data.lastname:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="New user registration required: provide name and lastname",
            )
        role = await _get_or_create_default_role(db)
        company_name = f"{data.name} {data.lastname}".strip()
        edrpou = phone.replace("+", "")[-8:]
        company = await company_repo.create(db, {"name": company_name, "edrpou_code": edrpou})
        user = await user_repo.create(
            db,
            {
                "phone1": phone,
                "name": data.name,
                "lastname": data.lastname,
                "email": f"sms.{phone.replace('+', '')}@xprnt.local",
                "auth_provider": "sms",
                "phone_verified": True,
                "role_id": role.id,
                "company_id": company.id,
            },
        )
        await company_repo.update(db, company, {"contact_user_id": user.id})
        is_new_user = True
    else:
        await user_repo.update(db, user, {"phone_verified": True})

    access_token = await sign_in(db, user, request, response)
    return SMSVerifyResponse(access_token=access_token, is_new_user=is_new_user)


# ── Google OAuth ──────────────────────────────────────────────────────────────

@router.get("/google", response_model=GoogleAuthUrlResponse)
async def google_auth_init(request: Request, panel: bool = False, db: AsyncSession = Depends(get_db)):
    """`panel` — for employees: Google returns to the admin panel, and an unknown person gets no account."""
    google_auth = await modules.google_service(db, panel)
    if not google_auth:
        raise HTTPException(status.HTTP_409_CONFLICT, "Вхід через Google вимкнено")
    state = secrets.token_urlsafe(32)
    redis = request.app.state.redis
    await redis.set(f"oauth_state:{state}", "panel" if panel else "site", ex=600)

    auth_url = google_auth.get_auth_url(state)
    return GoogleAuthUrlResponse(auth_url=auth_url)


@router.get("/google/callback", response_model=GoogleCallbackResponse)
async def google_auth_callback(
    code: str,
    state: str,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    redis = request.app.state.redis
    state_key = f"oauth_state:{state}"
    started = await redis.getdel(state_key)
    if not started:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Почніть вхід ще раз")
    panel = started == "panel"

    google_auth = await modules.google_service(db, panel)
    if not google_auth:
        raise HTTPException(status.HTTP_409_CONFLICT, "Вхід через Google вимкнено")
    try:
        tokens = await google_auth.exchange_code(code)
        user_info = await google_auth.get_user_info(tokens["access_token"])
    except Exception as exc:
        logger.error("Google OAuth error: %s", type(exc).__name__)
        raise HTTPException(status_code=status.HTTP_502_BAD_GATEWAY, detail="Google не підтвердив вхід")

    google_id: str = user_info["sub"]
    email: str = user_info.get("email", "")
    given_name: str = user_info.get("given_name", "")
    family_name: str = user_info.get("family_name", "")

    user = await user_repo.get_by_google_id(db, google_id)
    is_new_user = False

    # an account is joined only by an e-mail that Google has confirmed
    if not user and email and user_info.get("email_verified") in (True, "true"):
        user = await user_repo.get_by_email(db, email)
        if user:
            # Link Google account to existing email-registered user
            await user_repo.update(db, user, {"google_id": google_id})

    if not user and panel:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Працівника з таким e-mail немає")

    if not user:
        role = await _get_or_create_default_role(db)
        company_name = f"{given_name} {family_name}".strip() or email
        edrpou = google_id[-8:] if len(google_id) >= 8 else secrets.token_hex(4)
        company = await company_repo.create(db, {"name": company_name, "edrpou_code": edrpou})
        user = await user_repo.create(
            db,
            {
                "email": email or f"google.{google_id}@xprnt.local",
                "name": given_name or "Google",
                "lastname": family_name or "User",
                "google_id": google_id,
                "auth_provider": "google",
                "phone_verified": False,
                "role_id": role.id,
                "company_id": company.id,
            },
        )
        await company_repo.update(db, company, {"contact_user_id": user.id})
        is_new_user = True

    access_token = await sign_in(db, user, request, response)
    return GoogleCallbackResponse(access_token=access_token, is_new_user=is_new_user)
