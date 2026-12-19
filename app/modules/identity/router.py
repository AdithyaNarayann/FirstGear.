from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user, require_roles
from app.core.pagination import paginate_query
from app.core.rate_limit import enforce_login_rate_limit
from app.db.session import get_db
from app.modules.identity.models import User, UserRole
from app.modules.identity.schemas import (
    AdminUserCreate,
    LoginRequest,
    PasswordChangeRequest,
    RegisterRequest,
    TokenResponse,
    UserListResponse,
    UserResponse,
    UserRoleUpdate,
    UserStatusUpdate,
)
from app.modules.identity.service import (
    authenticate_user,
    change_own_password,
    create_user_by_admin,
    register_public_user,
    update_user_role,
    update_user_status,
)

router = APIRouter()
users_router = APIRouter()


@router.post("/login", response_model=TokenResponse)
def login(
    request: Request,
    data: LoginRequest,
    db: Session = Depends(get_db),
):
    enforce_login_rate_limit(request, str(data.email))
    user, token = authenticate_user(
        db, email=str(data.email), password=data.password
    )
    return TokenResponse(
        access_token=token,
        user_id=user.id,
        email=user.email,
        role=user.role,
    )


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
)
def register(
    data: RegisterRequest,
    db: Session = Depends(get_db),
):
    return register_public_user(db, data)


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user


@router.post("/change-password", status_code=status.HTTP_200_OK)
def change_password(
    data: PasswordChangeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    change_own_password(
        db,
        user=current_user,
        current_password=data.current_password,
        new_password=data.new_password,
    )
    return {"message": "Password updated successfully"}


# --------------------------------------------------
# ADMIN USER MANAGEMENT (/api/v1/users)
# --------------------------------------------------


@users_router.post(
    "/",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_user(
    data: AdminUserCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return create_user_by_admin(db, data, current_user)


@users_router.get("/", response_model=UserListResponse)
def list_users(
    q: str | None = Query(default=None, max_length=100),
    role: UserRole | None = None,
    is_active: bool | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    query = select(User)
    if q and q.strip():
        search = f"%{q.strip()}%"
        query = query.where(
            or_(
                User.email.ilike(search),
                User.full_name.ilike(search),
                User.phone.ilike(search),
            )
        )
    if role is not None:
        query = query.where(User.role == role)
    if is_active is not None:
        query = query.where(User.is_active.is_(is_active))

    query = query.order_by(User.created_at.desc(), User.id.desc())
    total, items = paginate_query(db, query, page=page, page_size=page_size)
    return {"total": total, "page": page, "page_size": page_size, "items": items}


@users_router.get("/{user_id}", response_model=UserResponse)
def get_user(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    user = db.get(User, user_id)
    if not user:
        raise HTTPException(404, "User not found")
    return user


@users_router.patch("/{user_id}/role", response_model=UserResponse)
def patch_user_role(
    user_id: int,
    data: UserRoleUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return update_user_role(
        db,
        target_user_id=user_id,
        new_role=data.role,
        actor_user=current_user,
    )


@users_router.patch("/{user_id}/status", response_model=UserResponse)
def patch_user_status(
    user_id: int,
    data: UserStatusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return update_user_status(
        db,
        target_user_id=user_id,
        is_active=data.is_active,
        actor_user=current_user,
    )
