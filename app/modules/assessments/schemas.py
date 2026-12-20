from datetime import datetime
from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.modules.assessments.models import (
    QuestionDifficulty,
    TestAttemptStatus,
)


class QuestionOption(BaseModel):
    key: str = Field(min_length=1, max_length=10)
    text: str = Field(min_length=1, max_length=500)


class QuestionCategoryCreate(BaseModel):
    code: str = Field(min_length=2, max_length=50)
    name: str = Field(min_length=2, max_length=120)
    description: str | None = None


class QuestionCategoryResponse(BaseModel):
    id: int
    code: str
    name: str
    description: str | None
    is_active: bool

    model_config = ConfigDict(from_attributes=True)


class QuestionCreate(BaseModel):
    category_id: int
    prompt: str = Field(min_length=5, max_length=2000)
    options: list[QuestionOption] = Field(min_length=2, max_length=6)
    correct_option: str = Field(min_length=1, max_length=10)
    explanation: str | None = None
    difficulty: QuestionDifficulty = QuestionDifficulty.MEDIUM

    @model_validator(mode="after")
    def validate_correct_option_in_options(self):
        keys = {opt.key.strip().upper() for opt in self.options}
        if len(keys) != len(self.options):
            raise ValueError("Option keys must be unique")
        if self.correct_option.strip().upper() not in keys:
            raise ValueError("correct_option must match one of the option keys")
        return self


class QuestionUpdate(BaseModel):
    prompt: str | None = Field(default=None, min_length=5, max_length=2000)
    options: list[QuestionOption] | None = Field(default=None, min_length=2, max_length=6)
    correct_option: str | None = Field(default=None, min_length=1, max_length=10)
    explanation: str | None = None
    difficulty: QuestionDifficulty | None = None
    is_active: bool | None = None


class QuestionAdminResponse(BaseModel):
    id: int
    category_id: int
    prompt: str
    options: list[QuestionOption]
    correct_option: str
    explanation: str | None
    difficulty: QuestionDifficulty
    is_active: bool

    model_config = ConfigDict(from_attributes=True)


class QuestionLearnerView(BaseModel):
    """Public/learner question view: intentionally omits correct_option and explanation."""

    id: int
    category_id: int
    prompt: str
    options: list[QuestionOption]
    difficulty: QuestionDifficulty

    model_config = ConfigDict(from_attributes=True)


class AttemptCreateRequest(BaseModel):
    student_id: int | None = None
    category_id: int | None = None
    question_count: int = Field(default=10, ge=1, le=50)
    pass_percentage: Decimal = Field(default=Decimal("70.00"), gt=0, le=100)


class AttemptStartResponse(BaseModel):
    attempt_id: int
    student_id: int
    category_id: int | None
    total_questions: int
    pass_percentage: Decimal
    status: TestAttemptStatus
    started_at: datetime
    questions: list[QuestionLearnerView]


class AnswerInput(BaseModel):
    question_id: int
    selected_option: str = Field(min_length=1, max_length=10)


class AttemptSubmitRequest(BaseModel):
    answers: list[AnswerInput] = Field(min_length=1)


class GradedAnswerDetail(BaseModel):
    question_id: int
    prompt: str
    selected_option: str | None
    correct_option: str
    is_correct: bool
    explanation: str | None


class AttemptResultResponse(BaseModel):
    attempt_id: int
    student_id: int
    category_id: int | None
    total_questions: int
    pass_percentage: Decimal
    score_count: int | None
    score_percentage: Decimal | None
    passed: bool | None
    status: TestAttemptStatus
    started_at: datetime
    submitted_at: datetime | None
    breakdown: list[GradedAnswerDetail] = []


class ReadinessResponse(BaseModel):
    student_id: int
    theory_attempts_count: int
    theory_passed_count: int
    latest_theory_score_percent: Decimal | None
    best_theory_score_percent: Decimal | None
    practical_evaluations_count: int
    practical_average_rating: float | None
    is_ready_for_learners_test: bool
    is_ready_for_driving_test: bool
    readiness_notes: list[str]


class ReadinessCohortEntry(ReadinessResponse):
    student_name: str
    student_phone: str
    licence_status: str
