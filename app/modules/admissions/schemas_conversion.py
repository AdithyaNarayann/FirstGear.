from pydantic import BaseModel

from app.modules.students.models import GenderPreference


class StudentConversionRequest(BaseModel):
    address: str | None = None
    pickup_address: str | None = None
    requires_pickup: bool | None = None
    preferred_instructor_gender: GenderPreference | None = None
    emergency_contact_name: str | None = None
    emergency_contact_phone: str | None = None
