"""Isolated in-memory SQLite dialect and schema builder matching FirstGear PostgreSQL semantics."""

from datetime import datetime, timezone
import operator
import sqlite3

from sqlalchemy import MetaData, create_engine
from sqlalchemy.dialects.postgresql import ExcludeConstraint
from sqlalchemy.dialects.sqlite.base import (
    DATETIME as SQLITE_DATETIME,
    SQLiteCompiler,
    SQLiteDDLCompiler,
    SQLiteTypeCompiler,
)
from sqlalchemy.dialects.sqlite.pysqlite import SQLiteDialect_pysqlite
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool
from sqlalchemy.sql import elements
import sqlalchemy.types as sqltypes

from app.db.base import Base
from app.db import models as _all_models  # noqa: F401


class DemoTypeCompiler(SQLiteTypeCompiler):
    """Compile PostgreSQL JSONB columns to SQLite JSON."""

    def visit_JSONB(self, type_, **kw):
        return "JSON"


class DemoSQLiteCompiler(SQLiteCompiler):
    """Compile PostgreSQL now() and extract(epoch from a - b) expressions cleanly in SQLite."""

    def visit_now_func(self, fn, **kw):
        return "STRFTIME('%Y-%m-%d %H:%M:%f000', 'now')"

    def visit_extract(self, extract, **kw):
        if (
            extract.field == "epoch"
            and isinstance(extract.expr, elements.BinaryExpression)
            and extract.expr.operator is operator.sub
        ):
            lhs = self.process(extract.expr.left, **kw)
            rhs = self.process(extract.expr.right, **kw)
            return f"((julianday({lhs}) - julianday({rhs})) * 86400.0)"
        return super().visit_extract(extract, **kw)


class DemoDDLCompiler(SQLiteDDLCompiler):
    """Compile server_default=func.now() in CREATE TABLE DDL cleanly in SQLite."""

    def visit_now_func(self, fn, **kw):
        return "(STRFTIME('%Y-%m-%d %H:%M:%f000', 'now'))"


class DemoDATETIME(SQLITE_DATETIME):
    """Preserve UTC timezone awareness across SQLite bind and result processing."""

    def bind_processor(self, dialect):
        base = super().bind_processor(dialect)

        def process(value):
            if isinstance(value, datetime) and value.tzinfo is not None:
                value = value.astimezone(timezone.utc).replace(tzinfo=None)
            return base(value)

        return process

    def result_processor(self, dialect, coltype):
        base = super().result_processor(dialect, coltype)

        def process(value):
            res = base(value)
            if res is not None and self.timezone and res.tzinfo is None:
                return res.replace(tzinfo=timezone.utc)
            return res

        return process


class DemoSQLiteDialect(SQLiteDialect_pysqlite):
    """SQLite dialect tailored for isolated FirstGear demo sessions."""

    supports_statement_cache = True
    type_compiler_cls = DemoTypeCompiler
    statement_compiler = DemoSQLiteCompiler
    ddl_compiler = DemoDDLCompiler
    colspecs = {
        **SQLiteDialect_pysqlite.colspecs,
        sqltypes.DateTime: DemoDATETIME,
        SQLITE_DATETIME: DemoDATETIME,
    }


def _build_demo_metadata() -> MetaData:
    demo_meta = MetaData()
    for tbl in Base.metadata.sorted_tables:
        t_copy = tbl.to_metadata(demo_meta)
        for constraint in list(t_copy.constraints):
            if isinstance(constraint, ExcludeConstraint):
                t_copy.constraints.remove(constraint)
        for idx in t_copy.indexes:
            pg_where = idx.dialect_options.get("postgresql", {}).get("where")
            if pg_where is not None:
                idx.dialect_options["sqlite"]["where"] = pg_where
    return demo_meta


_DEMO_METADATA: MetaData | None = None

_SQLITE_TRIGGERS = [
    """
    CREATE TRIGGER IF NOT EXISTS trg_credit_ledger_nonnegative_ins
    AFTER INSERT ON credit_ledger
    BEGIN
        SELECT RAISE(ABORT, 'Credit balance cannot be negative')
        WHERE COALESCE(
            (SELECT SUM(delta) FROM credit_ledger WHERE enrollment_component_id = NEW.enrollment_component_id),
            0
        ) < 0;
    END;
    """,
    """
    CREATE TRIGGER IF NOT EXISTS trg_credit_ledger_nonnegative_upd
    AFTER UPDATE ON credit_ledger
    BEGIN
        SELECT RAISE(ABORT, 'Credit balance cannot be negative')
        WHERE COALESCE(
            (SELECT SUM(delta) FROM credit_ledger WHERE enrollment_component_id = NEW.enrollment_component_id),
            0
        ) < 0;
    END;
    """,
    *[
        f"""
        CREATE TRIGGER IF NOT EXISTS trg_lesson_booking_resource_integrity_{op.lower()}
        BEFORE {op} ON lesson_bookings
        WHEN NEW.status IN ('scheduled', 'rescheduled', 'in_progress')
        BEGIN
            SELECT RAISE(ABORT, 'Booking conflict: exclusion violation (instructor)')
            WHERE NEW.instructor_id IS NOT NULL
              AND NEW.classroom_id IS NULL
              AND EXISTS (
                  SELECT 1 FROM lesson_bookings lb
                  WHERE lb.id IS NOT NEW.id
                    AND lb.instructor_id = NEW.instructor_id
                    AND lb.status IN ('scheduled', 'rescheduled', 'in_progress')
                    AND lb.effective_start_time < NEW.end_time
                    AND lb.end_time > NEW.effective_start_time
              );

            SELECT RAISE(ABORT, 'Booking conflict: exclusion violation (instructor classroom)')
            WHERE NEW.instructor_id IS NOT NULL
              AND NEW.classroom_id IS NOT NULL
              AND EXISTS (
                  SELECT 1 FROM lesson_bookings lb
                  WHERE lb.id IS NOT NEW.id
                    AND lb.instructor_id = NEW.instructor_id
                    AND lb.status IN ('scheduled', 'rescheduled', 'in_progress')
                    AND lb.effective_start_time < NEW.end_time
                    AND lb.end_time > NEW.effective_start_time
                    AND NOT (
                        lb.classroom_id IS NEW.classroom_id
                        AND lb.session_type = NEW.session_type
                        AND lb.start_time = NEW.start_time
                        AND lb.end_time = NEW.end_time
                    )
              );

            SELECT RAISE(ABORT, 'Booking conflict: exclusion violation (vehicle)')
            WHERE NEW.vehicle_id IS NOT NULL
              AND EXISTS (
                  SELECT 1 FROM lesson_bookings lb
                  WHERE lb.id IS NOT NEW.id
                    AND lb.vehicle_id = NEW.vehicle_id
                    AND lb.status IN ('scheduled', 'rescheduled', 'in_progress')
                    AND lb.effective_start_time < NEW.end_time
                    AND lb.end_time > NEW.effective_start_time
              );

            SELECT RAISE(ABORT, 'Booking conflict: exclusion violation (student)')
            WHERE NEW.student_id IS NOT NULL
              AND EXISTS (
                  SELECT 1 FROM lesson_bookings lb
                  WHERE lb.id IS NOT NEW.id
                    AND lb.student_id = NEW.student_id
                    AND lb.status IN ('scheduled', 'rescheduled', 'in_progress')
                    AND lb.start_time < NEW.end_time
                    AND lb.end_time > NEW.start_time
              );

            SELECT RAISE(ABORT, 'Booking conflict: exclusion violation (classroom session)')
            WHERE NEW.classroom_id IS NOT NULL
              AND EXISTS (
                  SELECT 1 FROM lesson_bookings lb
                  WHERE lb.id IS NOT NEW.id
                    AND lb.classroom_id = NEW.classroom_id
                    AND lb.status IN ('scheduled', 'rescheduled', 'in_progress')
                    AND lb.start_time < NEW.end_time
                    AND lb.end_time > NEW.start_time
                    AND (
                        lb.session_type IS NOT NEW.session_type
                        OR lb.start_time IS NOT NEW.start_time
                        OR lb.end_time IS NOT NEW.end_time
                        OR lb.instructor_id IS NOT NEW.instructor_id
                    )
              );

            SELECT RAISE(ABORT, 'Booking conflict: exclusion violation (classroom capacity)')
            WHERE NEW.classroom_id IS NOT NULL
              AND (
                  SELECT COUNT(*) FROM lesson_bookings lb
                  WHERE lb.id IS NOT NEW.id
                    AND lb.classroom_id = NEW.classroom_id
                    AND lb.status IN ('scheduled', 'rescheduled', 'in_progress')
                    AND lb.start_time < NEW.end_time
                    AND lb.end_time > NEW.start_time
              ) + 1 > COALESCE((SELECT capacity FROM classrooms WHERE id = NEW.classroom_id), 0);
        END;
        """
        for op in ("INSERT", "UPDATE")
    ],
]


def create_demo_sqlite_db(
    serialized_bytes: bytes | None = None,
) -> tuple[sqlite3.Connection, Engine, sessionmaker[Session]]:
    """Create an isolated in-memory SQLite connection, SQLAlchemy Engine, and sessionmaker."""
    global _DEMO_METADATA
    conn = sqlite3.connect(":memory:", check_same_thread=False)
    if serialized_bytes is not None:
        conn.deserialize(serialized_bytes)
    conn.execute("PRAGMA foreign_keys = ON")

    engine = create_engine(
        "sqlite://",
        creator=lambda: conn,
        poolclass=StaticPool,
    )
    engine.dialect = DemoSQLiteDialect()

    if serialized_bytes is None:
        if _DEMO_METADATA is None:
            _DEMO_METADATA = _build_demo_metadata()
        _DEMO_METADATA.create_all(engine)
        for stmt in _SQLITE_TRIGGERS:
            conn.execute(stmt)
        conn.commit()

    session_factory = sessionmaker(
        bind=engine,
        autocommit=False,
        autoflush=False,
    )
    return conn, engine, session_factory
