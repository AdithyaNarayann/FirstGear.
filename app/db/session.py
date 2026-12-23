from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
from app.core.context import demo_session_ctx


engine = create_engine(
    settings.database_url,
    pool_pre_ping=True
)


@event.listens_for(engine, "before_cursor_execute")
def _guard_against_demo_postgres_access(
    conn, cursor, statement, parameters, context, executemany
):
    if demo_session_ctx.get() is not None:
        raise RuntimeError(
            "Safety guard blocked PostgreSQL query execution inside an active demo session."
        )

SessionLocal = sessionmaker(
    bind=engine,
    autocommit=False,
    autoflush=False
)


def get_db():
    db = SessionLocal()

    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()