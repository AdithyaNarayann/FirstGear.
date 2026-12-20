from fastapi import APIRouter

from app.modules.admissions.router import router as admissions_router
from app.modules.analytics.router import router as analytics_router
from app.modules.assessments.router import router as assessments_router
from app.modules.audit.router import router as audit_router
from app.modules.courses.enrollment_router import router as enrollments_router
from app.modules.courses.router import router as courses_router
from app.modules.documents.router import router as documents_router
from app.modules.finance.router import router as finance_router
from app.modules.fleet.router import router as fleet_router
from app.modules.identity.router import (
    router as identity_router,
    users_router,
)
from app.modules.instructors.router import router as instructors_router
from app.modules.lessons.router import router as lessons_router
from app.modules.licensing.router import router as licensing_router
from app.modules.notifications.router import router as notifications_router
from app.modules.payroll.router import router as payroll_router
from app.modules.scheduling.router import router as scheduling_router
from app.modules.settings.router import router as settings_router
from app.modules.students.router import router as students_router
from app.api.search_router import router as search_router

api_router = APIRouter()

api_router.include_router(
    identity_router, prefix="/auth", tags=["Authentication"]
)
api_router.include_router(
    users_router, prefix="/users", tags=["Users"]
)
api_router.include_router(
    admissions_router, prefix="/enquiries", tags=["Enquiries"]
)
api_router.include_router(
    students_router, prefix="/students", tags=["Students"]
)
api_router.include_router(
    courses_router, prefix="/courses", tags=["Courses"]
)
api_router.include_router(
    enrollments_router, prefix="/enrollments", tags=["Enrolments"]
)
api_router.include_router(
    instructors_router, prefix="/instructors", tags=["Instructors"]
)
api_router.include_router(
    fleet_router, prefix="/fleet", tags=["Fleet & Vehicle Expenses"]
)
api_router.include_router(
    scheduling_router, prefix="/scheduling", tags=["Shifts & Scheduling"]
)
api_router.include_router(
    lessons_router, prefix="/lessons", tags=["Lessons & Progress"]
)
api_router.include_router(
    assessments_router, prefix="/assessments", tags=["Theory & Practice Tests"]
)
api_router.include_router(
    licensing_router, prefix="/licensing", tags=["Licensing & RTO"]
)
api_router.include_router(
    documents_router, prefix="/documents", tags=["Documents"]
)
api_router.include_router(
    finance_router, prefix="/finance", tags=["Finance & Invoices"]
)
api_router.include_router(
    payroll_router, prefix="/payroll", tags=["Instructor Payroll"]
)
api_router.include_router(
    notifications_router, prefix="/notifications", tags=["Notifications"]
)
api_router.include_router(
    analytics_router, prefix="/analytics", tags=["Analytics & Dashboard"]
)
api_router.include_router(
    audit_router, prefix="/audit-logs", tags=["Audit Logs"]
)
api_router.include_router(
    settings_router, prefix="/settings", tags=["School Settings"]
)
api_router.include_router(
    search_router, prefix="/search", tags=["Search"]
)
