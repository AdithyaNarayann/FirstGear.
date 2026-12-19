from datetime import date, datetime
from decimal import Decimal
import enum
from typing import Any

from sqlalchemy.orm import Session

from app.core.context import client_ip_ctx, request_id_ctx
from app.modules.audit.models import AuditLog


def _serialize_value(value: Any) -> Any:
    if value is None or isinstance(value, (str, int, float, bool)):
        return value
    if isinstance(value, enum.Enum):
        return value.value
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, dict):
        return {str(k): _serialize_value(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [_serialize_value(v) for v in value]
    return str(value)


def record_audit(
    db: Session,
    *,
    action: str,
    entity_type: str,
    entity_id: int | str,
    actor_user_id: int | None = None,
    actor_role: str | None = None,
    actor_user: Any | None = None,
    previous_values: dict | None = None,
    new_values: dict | None = None,
    metadata: dict | None = None,
) -> AuditLog:
    """Append an audit entry inside the active transaction."""
    if actor_user is not None:
        actor_user_id = getattr(actor_user, "id", actor_user_id)
        role = getattr(actor_user, "role", None)
        actor_role = role.value if isinstance(role, enum.Enum) else (str(role) if role else actor_role)

    entry = AuditLog(
        actor_user_id=actor_user_id,
        actor_role=actor_role,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        previous_values=_serialize_value(previous_values) if previous_values is not None else None,
        new_values=_serialize_value(new_values) if new_values is not None else None,
        metadata_json=_serialize_value(metadata) if metadata is not None else None,
        request_id=request_id_ctx.get(),
        ip_address=client_ip_ctx.get(),
    )
    db.add(entry)
    return entry
