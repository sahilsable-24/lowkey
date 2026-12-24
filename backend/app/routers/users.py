from fastapi import APIRouter

from app.core.db import SessionDep
from app.dependencies import CurrentUser
from app.models import UserKeys
from app.schemas.accounts import MyKeys, UserPrivate

router = APIRouter(tags=["users"])


@router.get("/me")
async def me(user: CurrentUser) -> UserPrivate:
    return UserPrivate.model_validate(user)


@router.get("/me/keys")
async def my_keys(user: CurrentUser, session: SessionDep) -> MyKeys:
    return MyKeys.model_validate(await session.get_one(UserKeys, user.id))
