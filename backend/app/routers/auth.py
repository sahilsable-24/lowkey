import uuid
from typing import Annotated

from fastapi import (
    APIRouter,
    Cookie,
    Header,
    HTTPException,
    Request,
    Response,
    status,
)
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app import rate_limit, refresh_tokens
from app.config import get_settings
from app.db import SessionDep
from app.models import User
from app.schemas import LoginRequest, RegisterRequest, UserPrivate
from app.security import (
    ACCESS_COOKIE,
    REFRESH_COOKIE,
    create_access_token,
    hash_password,
    verify_password,
)

router = APIRouter(prefix="/auth", tags=["auth"])

# Unique constraint name in Postgres -> message for the user.
_TAKEN = {
    "uq_users_username_lower": "That username is already taken.",
    "users_email_key": "That email is already registered.",
}


UserAgent = Annotated[str | None, Header()]


def _set_login_cookies(
    response: Response, user_id: uuid.UUID, refresh_token: str
) -> None:
    settings = get_settings()
    for name, value, max_age in (
        (
            ACCESS_COOKIE,
            create_access_token(user_id),
            settings.access_token_minutes * 60,
        ),
        (REFRESH_COOKIE, refresh_token, settings.refresh_token_days * 24 * 60 * 60),
    ):
        response.set_cookie(
            name,
            value,
            max_age=max_age,
            httponly=True,
            secure=settings.env == "production",  # local development is plain HTTP
            samesite="lax",
        )


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(
    data: RegisterRequest, request: Request, session: SessionDep
) -> UserPrivate:
    await rate_limit.hit(
        rate_limit.REGISTER_ADDRESS, rate_limit.client_address(request)
    )
    user = User(
        username=data.username,
        email=data.email,
        display_name=data.display_name,
        password_hash=await hash_password(data.password.get_secret_value()),
    )
    session.add(user)
    try:
        # The database decides on duplicates, so simultaneous sign-ups can't both win.
        await session.commit()
    except IntegrityError as exc:
        constraint = getattr(exc.orig.__cause__, "constraint_name", None)
        if constraint not in _TAKEN:
            raise
        raise HTTPException(status.HTTP_409_CONFLICT, _TAKEN[constraint]) from None
    return UserPrivate.model_validate(user)


@router.post("/login")
async def login(
    data: LoginRequest,
    request: Request,
    response: Response,
    session: SessionDep,
    user_agent: UserAgent = None,
) -> UserPrivate:
    identifier = data.identifier.lower()
    address = rate_limit.client_address(request)
    # Per account *and* address first, so a few guesses by a stranger don't affect the
    # owner. Attempts refused here don't count towards the limits below.
    await rate_limit.hit(rate_limit.LOGIN_ACCOUNT, identifier, address)
    await rate_limit.hit(rate_limit.LOGIN_ADDRESS, address)
    await rate_limit.hit(rate_limit.LOGIN_ACCOUNT_TOTAL, identifier)

    # Usernames can't contain "@", so this is unambiguous.
    column = User.email if "@" in identifier else func.lower(User.username)
    user = await session.scalar(select(User).where(column == identifier))

    password_ok = await verify_password(
        data.password.get_secret_value(), user.password_hash if user else None
    )
    if user is None or not password_ok:
        # Same answer for both cases, so this can't reveal who has an account.
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED, "Wrong username, email or password."
        )

    # Only wrong passwords count towards the limits.
    await rate_limit.reset(rate_limit.LOGIN_ACCOUNT, identifier, address)
    await rate_limit.forgive(rate_limit.LOGIN_ADDRESS, address)
    # Not reset: the owner logging in must not hand a guesser a fresh set of attempts.
    await rate_limit.forgive(rate_limit.LOGIN_ACCOUNT_TOTAL, identifier)

    refresh_token = await refresh_tokens.issue(session, user.id, user_agent)
    await session.commit()
    _set_login_cookies(response, user.id, refresh_token)
    return UserPrivate.model_validate(user)


@router.post("/refresh")
async def refresh(
    response: Response,
    session: SessionDep,
    token: Annotated[str | None, Cookie(alias=REFRESH_COOKIE)] = None,
    user_agent: UserAgent = None,
) -> UserPrivate:
    if not token:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Please log in.")
    try:
        user, new_token = await refresh_tokens.rotate(session, token, user_agent)
    except refresh_tokens.InvalidRefreshToken:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Please log in.") from None
    except refresh_tokens.AlreadyRefreshed:
        # The client should simply retry its original request.
        raise HTTPException(status.HTTP_409_CONFLICT, "Already refreshed.") from None
    _set_login_cookies(response, user.id, new_token)
    return UserPrivate.model_validate(user)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    response: Response,
    session: SessionDep,
    token: Annotated[str | None, Cookie(alias=REFRESH_COOKIE)] = None,
) -> None:
    """Log out this device. Always succeeds, even if already logged out."""
    if token:
        await refresh_tokens.cancel_login(session, token)
    for name in (ACCESS_COOKIE, REFRESH_COOKIE):
        response.delete_cookie(
            name,
            httponly=True,
            secure=get_settings().env == "production",
            samesite="lax",
        )
