from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user, require_roles
from app.db.session import get_db
from app.modules.identity.models import User, UserRole
from app.modules.settings.schemas import SchoolSettingsResponse, SchoolSettingsUpdate
from app.modules.settings.service import get_school_settings, update_school_settings

router = APIRouter()


@router.get("/school", response_model=SchoolSettingsResponse)
def read_school_settings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return get_school_settings(db)


@router.patch("/school", response_model=SchoolSettingsResponse)
def patch_school_settings(
    payload: SchoolSettingsUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return update_school_settings(db, payload, actor=current_user)
