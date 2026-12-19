from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import create_access_token, hash_password, verify_password
from app.modules.audit.service import record_audit
from app.modules.identity.models import User, UserRole
from app.modules.identity.schemas import AdminUserCreate, RegisterRequest


PUBLIC_REGISTRATION_ROLES = {UserRole.STUDENT, UserRole.PARENT}


def authenticate_user(db: Session, *, email: str, password: str) -> tuple[User, str]:
    normalized = email.strip().lower()
    user = db.scalar(select(User).where(func.lower(User.email) == normalized))

    if not user or not verify_password(password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    if not user.is_active:
        raise HTTPException(status_code=403, detail="Account is inactive")

    token = create_access_token(user.id, role=user.role.value)
    return user, token


def register_public_user(db: Session, data: RegisterRequest) -> User:
    if data.role not in PUBLIC_REGISTRATION_ROLES:
        raise HTTPException(
            status_code=403,
            detail="Self-registration is restricted to student and parent accounts",
        )

    normalized_email = str(data.email).strip().lower()
    existing = db.scalar(select(User).where(func.lower(User.email) == normalized_email))
    if existing:
        raise HTTPException(status_code=409, detail="Email is already registered")

    user = User(
        email=normalized_email,
        password_hash=hash_password(data.password),
        full_name=data.full_name.strip() if data.full_name else None,
        phone=data.phone.strip() if data.phone else None,
        role=data.role,
        is_active=True,
    )

    try:
        db.add(user)
        db.flush()
        record_audit(
            db,
            actor_user=user,
            action="USER_SELF_REGISTERED",
            entity_type="user",
            entity_id=user.id,
            new_values={"email": user.email, "role": user.role.value},
        )
        db.commit()
        db.refresh(user)
        return user
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Email is already registered")


def create_user_by_admin(
    db: Session, data: AdminUserCreate, actor_user: User
) -> User:
    normalized_email = str(data.email).strip().lower()
    existing = db.scalar(select(User).where(func.lower(User.email) == normalized_email))
    if existing:
        raise HTTPException(status_code=409, detail="Email is already registered")

    user = User(
        email=normalized_email,
        password_hash=hash_password(data.password),
        full_name=data.full_name.strip() if data.full_name else None,
        phone=data.phone.strip() if data.phone else None,
        role=data.role,
        is_active=data.is_active,
    )

    try:
        db.add(user)
        db.flush()
        record_audit(
            db,
            actor_user=actor_user,
            action="USER_CREATED_BY_ADMIN",
            entity_type="user",
            entity_id=user.id,
            new_values={
                "email": user.email,
                "role": user.role.value,
                "is_active": user.is_active,
            },
        )
        db.commit()
        db.refresh(user)
        return user
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Email is already registered")


def _active_admin_count(db: Session, exclude_user_id: int) -> int:
    return int(
        db.scalar(
            select(func.count(User.id)).where(
                User.role == UserRole.ADMIN,
                User.is_active.is_(True),
                User.id != exclude_user_id,
            )
        )
        or 0
    )


def update_user_role(
    db: Session, *, target_user_id: int, new_role: UserRole, actor_user: User
) -> User:
    user = db.scalar(select(User).where(User.id == target_user_id).with_for_update())
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if user.role == UserRole.ADMIN and new_role != UserRole.ADMIN:
        if _active_admin_count(db, user.id) == 0:
            raise HTTPException(
                status_code=409,
                detail="Cannot demote the last active admin account",
            )

    prev_role = user.role
    user.role = new_role
    record_audit(
        db,
        actor_user=actor_user,
        action="USER_ROLE_CHANGED",
        entity_type="user",
        entity_id=user.id,
        previous_values={"role": prev_role.value},
        new_values={"role": new_role.value},
    )
    db.commit()
    db.refresh(user)
    return user


def update_user_status(
    db: Session, *, target_user_id: int, is_active: bool, actor_user: User
) -> User:
    user = db.scalar(select(User).where(User.id == target_user_id).with_for_update())
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if not is_active and user.id == actor_user.id:
        raise HTTPException(status_code=409, detail="Cannot deactivate your own account")

    if not is_active and user.role == UserRole.ADMIN:
        if _active_admin_count(db, user.id) == 0:
            raise HTTPException(
                status_code=409,
                detail="Cannot deactivate the last active admin account",
            )

    prev_active = user.is_active
    user.is_active = is_active
    record_audit(
        db,
        actor_user=actor_user,
        action="USER_STATUS_CHANGED",
        entity_type="user",
        entity_id=user.id,
        previous_values={"is_active": prev_active},
        new_values={"is_active": is_active},
    )
    db.commit()
    db.refresh(user)
    return user


def change_own_password(
    db: Session, *, user: User, current_password: str, new_password: str
) -> None:
    locked = db.scalar(select(User).where(User.id == user.id).with_for_update())
    if not locked or not verify_password(current_password, locked.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")

    locked.password_hash = hash_password(new_password)
    record_audit(
        db,
        actor_user=locked,
        action="USER_PASSWORD_CHANGED",
        entity_type="user",
        entity_id=locked.id,
    )
    db.commit()
