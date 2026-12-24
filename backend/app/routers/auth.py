from fastapi import APIRouter, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.config import get_settings
from app.db import SessionDep
from app.models import User
from app.schemas import LoginRequest, RegisterRequest, UserPrivate
from app.security import (
    ACCESS_COOKIE,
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


@router.post("/register", status_code=status.HTTP_201_CREATED)
async def register(data: RegisterRequest, session: SessionDep) -> UserPrivate:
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
    data: LoginRequest, response: Response, session: SessionDep
) -> UserPrivate:
    identifier = data.identifier.lower()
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

    settings = get_settings()
    response.set_cookie(
        ACCESS_COOKIE,
        create_access_token(user.id),
        max_age=settings.access_token_minutes * 60,
        httponly=True,
        secure=settings.env == "production",  # local development is plain HTTP
        samesite="lax",
    )
    return UserPrivate.model_validate(user)
