from fastapi import APIRouter

from app.modules.identity.router import router as identity_router
from app.modules.admissions.router import router as admissions_router

api_router = APIRouter()

api_router.include_router(
    admissions_router,
    prefix="/enquiries",
    tags=["Enquiries"]
)

api_router.include_router(
    identity_router,
    prefix="/auth",
    tags=["Authentication"]
)