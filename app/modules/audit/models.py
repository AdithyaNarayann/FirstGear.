from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class AuditLog(Base):
    """Immutable audit log of sensitive and business-critical operations."""

    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(primary_key=True)

    actor_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    actor_role: Mapped[str | None] = mapped_column(String(30), nullable=True)

    action: Mapped[str] = mapped_column(String(80), nullable=False, index=True)

    entity_type: Mapped[str] = mapped_column(String(80), nullable=False, index=True)

    entity_id: Mapped[str] = mapped_column(String(80), nullable=False, index=True)

    previous_values: Mapped[dict | None] = mapped_column(JSONB, nullable=True)

    new_values: Mapped[dict | None] = mapped_column(JSONB, nullable=True)

    metadata_json: Mapped[dict | None] = mapped_column(JSONB, nullable=True)

    request_id: Mapped[str | None] = mapped_column(
        String(64), nullable=True, index=True
    )

    ip_address: Mapped[str | None] = mapped_column(String(64), nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
        index=True,
    )
