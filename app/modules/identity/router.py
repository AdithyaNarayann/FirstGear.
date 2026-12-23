from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.security import HTTPAuthorizationCredentials
import jwt
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.context import demo_session_ctx
from app.core.dependencies import (
    bearer_scheme,
    get_active_db,
    get_current_user,
    open_real_db_for_request,
    require_roles,
)
from app.core.pagination import paginate_query
from app.core.rate_limit import enforce_login_rate_limit
from app.core.security import create_access_token, decode_access_token
from app.demo.manager import demo_session_manager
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
):
    enforce_login_rate_limit(request, str(data.email))
    if settings.DEMO_ISOLATION_ENABLED and demo_session_manager.is_demo_email(
        str(data.email)
    ):
        demo_user = demo_session_manager.authenticate_demo_user(
            email=str(data.email),
            password=data.password,
        )
        session = demo_session_manager.create_session_for_user(demo_user)
        token = create_access_token(
            user_id=demo_user.id,
            role=demo_user.role.value,
            is_demo=True,
            demo_session_id=session.session_id,
            demo_email=demo_user.email,
        )
        return TokenResponse(
            access_token=token,
            user_id=demo_user.id,
            email=demo_user.email,
            role=demo_user.role,
            is_demo=True,
            demo_session_id=session.session_id,
        )

    with open_real_db_for_request(request) as db:
        user, token = authenticate_user(
            db, email=str(data.email), password=data.password
        )
        return TokenResponse(
            access_token=token,
            user_id=user.id,
            email=user.email,
            role=user.role,
            is_demo=False,
        )


@router.post("/demo-refresh", response_model=TokenResponse)
def refresh_demo_session(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
):
    """Discard the current demo session and issue a fresh canonical demo session."""
    if not settings.DEMO_ISOLATION_ENABLED:
        raise HTTPException(status_code=401, detail="Demo isolation is disabled")
    if credentials is None:
        raise HTTPException(status_code=401, detail="Authentication required")

    try:
        payload = decode_access_token(credentials.credentials)
        user_id = int(payload["sub"])
    except (jwt.InvalidTokenError, KeyError, ValueError, TypeError):
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    if payload.get("is_demo") is not True:
        raise HTTPException(status_code=401, detail="Not a demo session token")

    old_sid = payload.get("sid")
    token_email = payload.get("demo_email")
    existing = demo_session_manager.acquire_session(
        old_sid if isinstance(old_sid, str) else None
    )
    if existing is None or existing.user_id != user_id:
        if existing is not None:
            demo_session_manager.release_session(existing)
        raise HTTPException(status_code=401, detail="Demo session expired or invalid")

    session_email = existing.email
    demo_session_manager.release_session(existing)

    if token_email and str(token_email).lower() != session_email.lower():
        raise HTTPException(status_code=401, detail="Demo session expired or invalid")

    canonical_user = demo_session_manager.get_canonical_user(session_email)
    if canonical_user is None:
        raise HTTPException(status_code=401, detail="Demo account unavailable")

    demo_session_manager.close_session(old_sid)
    new_session = demo_session_manager.create_session_for_user(canonical_user)
    new_token = create_access_token(
        user_id=canonical_user.id,
        role=canonical_user.role.value,
        is_demo=True,
        demo_session_id=new_session.session_id,
        demo_email=canonical_user.email,
    )
    return TokenResponse(
        access_token=new_token,
        user_id=canonical_user.id,
        email=canonical_user.email,
        role=canonical_user.role,
        is_demo=True,
        demo_session_id=new_session.session_id,
    )


@router.post("/logout", status_code=status.HTTP_200_OK)
def logout(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
):
    if credentials is not None and settings.DEMO_ISOLATION_ENABLED:
        try:
            payload = decode_access_token(credentials.credentials)
            if payload.get("is_demo") is True and isinstance(payload.get("sid"), str):
                demo_session_manager.close_session(payload["sid"])
        except jwt.InvalidTokenError:
            pass
    return {"message": "Logged out"}


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
)
def register(
    data: RegisterRequest,
    db: Session = Depends(get_active_db),
):
    if (
        settings.DEMO_ISOLATION_ENABLED
        and demo_session_ctx.get() is None
        and demo_session_manager.is_demo_email(str(data.email))
    ):
        raise HTTPException(status_code=409, detail="Email is already registered")
    return register_public_user(db, data)


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user


@router.post("/change-password", status_code=status.HTTP_200_OK)
def change_password(
    data: PasswordChangeRequest,
    db: Session = Depends(get_active_db),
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
    db: Session = Depends(get_active_db),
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
    db: Session = Depends(get_active_db),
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
    db: Session = Depends(get_active_db),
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
    db: Session = Depends(get_active_db),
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
    db: Session = Depends(get_active_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN)),
):
    return update_user_status(
        db,
        target_user_id=user_id,
        is_active=data.is_active,
        actor_user=current_user,
    )
