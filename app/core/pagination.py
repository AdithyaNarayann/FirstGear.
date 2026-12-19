from sqlalchemy import Select, func, select
from sqlalchemy.orm import Session


def paginate_query(
    db: Session,
    query: Select,
    *,
    page: int,
    page_size: int,
) -> tuple[int, list]:
    """Execute count and paginated items query cleanly without duplicate boilerplate."""
    total = db.scalar(
        select(func.count()).select_from(query.order_by(None).subquery())
    ) or 0
    items = db.scalars(
        query.offset((page - 1) * page_size).limit(page_size)
    ).all()
    return int(total), list(items)
