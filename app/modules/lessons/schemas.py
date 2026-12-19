from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from app.modules.lessons.models import ReviewStatus


class DrivingSkillCreate(BaseModel):
    code: str = Field(min_length=2, max_length=50)
    name: str = Field(min_length=2, max_length=120)
    category: str = Field(min_length=2, max_length=60)
    description: str | None = None


class DrivingSkillResponse(BaseModel):
    id: int
    code: str
    name: str
    category: str
    description: str | None
    is_active: bool

    model_config = ConfigDict(from_attributes=True)


class SkillRatingInput(BaseModel):
    skill_id: int
    rating: int = Field(ge=1, le=5)
    notes: str | None = None
    weak_area_flagged: bool = False


class LessonCompleteRequest(BaseModel):
    overall_rating: int = Field(ge=1, le=5)
    summary_notes: str = Field(min_length=2, max_length=3000)
    weak_areas: str | None = None
    improvement_areas: str | None = None
    recommended_next_practice: str | None = None
    skills_practised: list[SkillRatingInput] = Field(min_length=1)


class SkillProgressRecordResponse(BaseModel):
    id: int
    evaluation_id: int
    booking_id: int
    student_id: int
    instructor_id: int
    skill_id: int
    skill_code: str | None = None
    skill_name: str | None = None
    rating: int
    notes: str | None
    weak_area_flagged: bool
    recorded_at: datetime


class LessonEvaluationResponse(BaseModel):
    id: int
    booking_id: int
    student_id: int
    instructor_id: int
    overall_rating: int
    summary_notes: str
    weak_areas: str | None
    improvement_areas: str | None
    recommended_next_practice: str | None
    recorded_at: datetime
    skills: list[SkillProgressRecordResponse] = []

    model_config = ConfigDict(from_attributes=True)


class CourseReviewSubmitRequest(BaseModel):
    rating: int = Field(ge=1, le=5)
    comment: str | None = Field(default=None, max_length=2000)


class CourseReviewResponse(BaseModel):
    id: int
    student_id: int
    enrollment_id: int | None
    rating: int | None
    comment: str | None
    status: ReviewStatus
    requested_at: datetime
    submitted_at: datetime | None

    model_config = ConfigDict(from_attributes=True)
