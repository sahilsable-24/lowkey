from fastapi import APIRouter

from app.dependencies import CurrentUser
from app.schemas import UserPrivate

router = APIRouter(tags=["users"])


@router.get("/me")
async def me(user: CurrentUser) -> UserPrivate:
    return UserPrivate.model_validate(user)
