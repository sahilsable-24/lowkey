from typing import Annotated

from fastapi import Cookie, Depends, HTTPException, status

from app.db import SessionDep
from app.models import User
from app.security import ACCESS_COOKIE, read_access_token


async def get_current_user(
    session: SessionDep,
    token: Annotated[str | None, Cookie(alias=ACCESS_COOKIE)] = None,
) -> User:
    """Add to any route that needs a logged-in user."""
    user_id = read_access_token(token) if token else None
    # Look the user up every time, so a deleted account is locked out at once.
    user = await session.get(User, user_id) if user_id else None
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Please log in.")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]
