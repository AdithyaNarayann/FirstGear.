from pydantic import BaseModel

from app.modules.students.models import GenderPreference


class StudentConversionRequest(BaseModel):
    address: str | None = None
    pickup_address: str | None = None
    requires_pickup: bool = False
    preferred_instructor_gender: GenderPreference = GenderPreference.ANY
    emergency_contact_name: str | None = None
    emergency_contact_phone: str | None = None
