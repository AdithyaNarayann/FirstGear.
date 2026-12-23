import os
from pathlib import Path
import tempfile

import psycopg
import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app.core.config import settings

# Isolate test database before importing app components that bind sessions
os.environ["DB_NAME"] = settings.TEST_DB_NAME
_tmp_storage = tempfile.mkdtemp(prefix="firstgear_test_docs_")
settings.DOCUMENT_STORAGE_DIR = _tmp_storage
settings.DB_NAME = settings.TEST_DB_NAME
# Existing suite verifies real PostgreSQL flows using seeded demo-style accounts.
# Isolated demo mode is explicitly tested in tests/test_demo_session_isolation.py.
settings.DEMO_ISOLATION_ENABLED = False

from app.core.rate_limit import login_rate_limiter  # noqa: E402
from app.core.security import hash_password  # noqa: E402
from app.db.session import get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.modules.identity.models import User, UserRole  # noqa: E402


def _ensure_clean_test_database() -> None:
    admin_url = (
        f"host={settings.DB_HOST} port={settings.DB_PORT} "
        f"dbname=postgres user={settings.DB_USER} password={settings.DB_PASSWORD}"
    )
    with psycopg.connect(admin_url, autocommit=True) as conn:
        conn.execute(
            f"""
            SELECT pg_terminate_backend(pid)
            FROM pg_stat_activity
            WHERE datname = '{settings.TEST_DB_NAME}' AND pid <> pg_backend_pid()
            """
        )
        conn.execute(f'DROP DATABASE IF EXISTS "{settings.TEST_DB_NAME}"')
        conn.execute(f'CREATE DATABASE "{settings.TEST_DB_NAME}"')


@pytest.fixture(scope="session")
def test_engine():
    _ensure_clean_test_database()
    test_url = settings.test_database_url.render_as_string(hide_password=False)

    alembic_cfg = Config(str(Path(__file__).resolve().parent.parent / "alembic.ini"))
    alembic_cfg.set_main_option("sqlalchemy.url", test_url)
    command.upgrade(alembic_cfg, "head")

    engine = create_engine(test_url, pool_pre_ping=True, pool_size=10, max_overflow=20)
    yield engine
    engine.dispose()


@pytest.fixture(scope="session")
def TestSessionLocal(test_engine):
    return sessionmaker(bind=test_engine, autocommit=False, autoflush=False)


@pytest.fixture(autouse=True)
def clean_db_and_overrides(test_engine, TestSessionLocal):
    login_rate_limiter.reset()

    with test_engine.begin() as conn:
        tables = [
            row[0]
            for row in conn.execute(
                text(
                    "SELECT tablename FROM pg_tables "
                    "WHERE schemaname = 'public' AND tablename != 'alembic_version'"
                )
            ).fetchall()
        ]
        if tables:
            joined = ", ".join(f'"{t}"' for t in tables)
            conn.execute(text(f"TRUNCATE TABLE {joined} RESTART IDENTITY CASCADE"))

    # Seed an admin user + core reference data (courses, skills, questions, classrooms)
    from decimal import Decimal

    from app.cli.seed_courses import COURSES
    from app.cli.seed_data import (
        DEMO_CLASSROOMS,
        DRIVING_SKILLS,
        QUESTION_CATEGORIES,
        SAMPLE_QUESTIONS,
    )
    from app.modules.assessments.models import Question, QuestionCategory
    from app.modules.courses.models import Course, CourseComponent
    from app.modules.lessons.models import DrivingSkill
    from app.modules.scheduling.models import Classroom

    db = TestSessionLocal()
    try:
        admin = User(
            email="admin@firstgear.com",
            password_hash=hash_password("AdminPass@12345"),
            full_name="Test Admin",
            phone="9000000001",
            role=UserRole.ADMIN,
            is_active=True,
        )
        receptionist = User(
            email="reception@firstgear.com",
            password_hash=hash_password("Reception@12345"),
            full_name="Test Receptionist",
            phone="9000000002",
            role=UserRole.RECEPTIONIST,
            is_active=True,
        )
        db.add_all([admin, receptionist])

        for item in COURSES:
            c = Course(
                code=item["code"],
                name=item["name"],
                description=item["description"],
                price=item["price"],
                included_govt_fee_amount=item.get(
                    "included_govt_fee_amount", Decimal("0.00")
                ),
                currency="INR",
                pricing_model=item["pricing_model"],
                is_active=True,
            )
            db.add(c)
            db.flush()
            for comp in item["components"]:
                db.add(CourseComponent(course_id=c.id, **comp))

        for cdata in DEMO_CLASSROOMS:
            db.add(Classroom(**cdata, is_active=True))

        for code, name, cat in DRIVING_SKILLS:
            db.add(DrivingSkill(code=code, name=name, category=cat, is_active=True))

        cat_map = {}
        for code, name, desc in QUESTION_CATEGORIES:
            qc = QuestionCategory(code=code, name=name, description=desc, is_active=True)
            db.add(qc)
            db.flush()
            cat_map[code] = qc

        for qd in SAMPLE_QUESTIONS:
            db.add(
                Question(
                    category_id=cat_map[qd["category_code"]].id,
                    prompt=qd["prompt"],
                    options=qd["options"],
                    correct_option=qd["correct_option"],
                    explanation=qd["explanation"],
                    difficulty=qd["difficulty"],
                    is_active=True,
                )
            )
        db.commit()
    finally:
        db.close()

    def override_get_db():
        db = TestSessionLocal()
        try:
            yield db
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    yield TestSessionLocal
    app.dependency_overrides.clear()


@pytest.fixture()
def client(clean_db_and_overrides):
    with TestClient(app) as c:
        yield c


def auth_headers(client: TestClient, email: str, password: str) -> dict[str, str]:
    resp = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
    )
    assert resp.status_code == 200, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}
