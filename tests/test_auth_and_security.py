from datetime import datetime, timedelta, timezone
import jwt

from app.core.config import settings
from tests.conftest import auth_headers


def test_auth_registration_login_and_token_validation(client):
    # Public self-registration works for student and parent
    r = client.post(
        "/api/v1/auth/register",
        json={
            "email": "Learner1@Example.com",
            "password": "StrongPassword@123",
            "full_name": "Aarav Deshmukh",
            "phone": "9822111222",
            "role": "student",
        },
    )
    assert r.status_code == 201, r.text
    assert r.json()["email"] == "learner1@example.com"
    assert "password_hash" not in r.json()

    # Duplicate email rejected (case-insensitive)
    dup = client.post(
        "/api/v1/auth/register",
        json={
            "email": "learner1@example.com",
            "password": "StrongPassword@123",
            "role": "student",
        },
    )
    assert dup.status_code == 409

    # Privilege escalation blocked on public registration
    for role in ("admin", "receptionist", "instructor"):
        esc = client.post(
            "/api/v1/auth/register",
            json={
                "email": f"{role}@example.com",
                "password": "StrongPassword@123",
                "role": role,
            },
        )
        assert esc.status_code == 403

    # Invalid password rejected with 401
    bad_login = client.post(
        "/api/v1/auth/login",
        json={"email": "learner1@example.com", "password": "WrongPassword"},
    )
    assert bad_login.status_code == 401

    # Valid login returns JWT
    headers = auth_headers(client, "learner1@example.com", "StrongPassword@123")
    me = client.get("/api/v1/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["role"] == "student"

    # Unauthenticated request returns 401
    assert client.get("/api/v1/auth/me").status_code == 401
    assert client.get("/api/v1/students/").status_code == 401

    # Invalid token returns 401
    assert (
        client.get(
            "/api/v1/auth/me",
            headers={"Authorization": "Bearer invalid.jwt.token"},
        ).status_code
        == 401
    )

    # Expired token returns 401
    expired_payload = {
        "sub": str(r.json()["id"]),
        "exp": datetime.now(timezone.utc) - timedelta(minutes=5),
    }
    expired_token = jwt.encode(
        expired_payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM
    )
    assert (
        client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {expired_token}"},
        ).status_code
        == 401
    )

    # Deactivating user blocks both protected requests and login
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    deact = client.patch(
        f"/api/v1/users/{r.json()['id']}/status",
        json={"is_active": False},
        headers=admin_hdrs,
    )
    assert deact.status_code == 200
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401
    inactive_login = client.post(
        "/api/v1/auth/login",
        json={"email": "learner1@example.com", "password": "StrongPassword@123"},
    )
    assert inactive_login.status_code == 403


def test_role_and_resource_level_authorization_no_idor(client):
    admin_hdrs = auth_headers(client, "admin@firstgear.com", "AdminPass@12345")
    rec_hdrs = auth_headers(client, "reception@firstgear.com", "Reception@12345")

    # Receptionist cannot perform admin-only operations
    assert (
        client.post(
            "/api/v1/users/",
            json={
                "email": "newadmin@firstgear.com",
                "password": "Password@123",
                "role": "admin",
            },
            headers=rec_hdrs,
        ).status_code
        == 403
    )
    assert (
        client.get("/api/v1/analytics/dashboard", headers=rec_hdrs).status_code
        == 403
    )
    assert (
        client.get("/api/v1/finance/reconciliation", headers=rec_hdrs).status_code
        == 403
    )

    # Create 2 student users + profiles, 1 parent user, 1 instructor user
    s1_u = client.post(
        "/api/v1/auth/register",
        json={
            "email": "s1@test.com",
            "password": "Password@123",
            "role": "student",
        },
    ).json()
    s2_u = client.post(
        "/api/v1/auth/register",
        json={
            "email": "s2@test.com",
            "password": "Password@123",
            "role": "student",
        },
    ).json()
    p_u = client.post(
        "/api/v1/auth/register",
        json={
            "email": "parent1@test.com",
            "password": "Password@123",
            "role": "parent",
        },
    ).json()
    inst = client.post(
        "/api/v1/instructors/",
        json={
            "email": "inst1@firstgear.com",
            "password": "Password@123",
            "full_name": "Sunita Rao",
            "phone": "9800001111",
            "gender": "female",
            "licence_number": "MH12-INS-100",
            "licence_expiry": "2032-01-01",
            "experience_years": 5,
            "joining_date": "2023-01-01",
            "compensation_model": "hourly",
            "compensation_rate": "350.00",
            "vehicle_categories": ["dual_control_car"],
        },
        headers=admin_hdrs,
    ).json()

    s1 = client.post(
        "/api/v1/students/",
        json={
            "full_name": "Student One",
            "phone": "9811100001",
            "email": "s1@test.com",
            "date_of_birth": "2002-05-10",
        },
        headers=rec_hdrs,
    ).json()
    s2 = client.post(
        "/api/v1/students/",
        json={
            "full_name": "Student Two",
            "phone": "9811100002",
            "email": "s2@test.com",
            "date_of_birth": "2001-06-15",
        },
        headers=rec_hdrs,
    ).json()

    client.post(
        f"/api/v1/students/{s1['id']}/account",
        json={"user_id": s1_u["id"]},
        headers=admin_hdrs,
    )
    client.post(
        f"/api/v1/students/{s2['id']}/account",
        json={"user_id": s2_u["id"]},
        headers=admin_hdrs,
    )

    # Link parent ONLY to s1, initially with can_view_progress=False
    g_resp = client.post(
        f"/api/v1/students/{s1['id']}/guardians",
        json={
            "full_name": "Parent One",
            "phone": "9811100099",
            "email": "parent1@test.com",
            "relationship_type": "father",
            "parent_user_id": p_u["id"],
            "is_primary": True,
            "can_view_progress": False,
        },
        headers=rec_hdrs,
    )
    assert g_resp.status_code == 201, g_resp.text

    s1_hdrs = auth_headers(client, "s1@test.com", "Password@123")
    p_hdrs = auth_headers(client, "parent1@test.com", "Password@123")
    inst_hdrs = auth_headers(client, "inst1@firstgear.com", "Password@123")

    # Student 1 can view own profile, cannot view Student 2
    assert (
        client.get(f"/api/v1/students/{s1['id']}", headers=s1_hdrs).status_code
        == 200
    )
    assert (
        client.get(f"/api/v1/students/{s2['id']}", headers=s1_hdrs).status_code
        == 404
    )

    # Parent can view linked s1 profile, cannot view unlinked s2
    assert (
        client.get(f"/api/v1/students/{s1['id']}", headers=p_hdrs).status_code
        == 200
    )
    assert (
        client.get(f"/api/v1/students/{s2['id']}", headers=p_hdrs).status_code
        == 404
    )

    # Parent with can_view_progress=False CANNOT view s1 progress (403)
    assert (
        client.get(
            f"/api/v1/lessons/students/{s1['id']}/progress", headers=p_hdrs
        ).status_code
        == 403
    )

    # Enable can_view_progress -> now parent CAN view s1 progress
    assert (
        client.patch(
            f"/api/v1/students/{s1['id']}/guardians/{g_resp.json()['guardian_id']}",
            json={"can_view_progress": True},
            headers=rec_hdrs,
        ).status_code
        == 200
    )
    assert (
        client.get(
            f"/api/v1/lessons/students/{s1['id']}/progress", headers=p_hdrs
        ).status_code
        == 200
    )

    # Instructor cannot access unrelated sensitive finance / analytics endpoints
    assert (
        client.get("/api/v1/finance/invoices", headers=inst_hdrs).status_code
        == 403
    )
    assert (
        client.get("/api/v1/analytics/dashboard", headers=inst_hdrs).status_code
        == 403
    )


def test_password_strength_rules_enforced(client):
    weak_passwords = [
        "Short@1",         # < 8 chars
        "alllowercase@1",  # missing uppercase
        "ALLUPPERCASE@1",  # missing lowercase
        "NoDigitsHere@",   # missing digit
        "NoSpecial123",    # missing special char
        "Has Space@123",   # whitespace forbidden
    ]
    for bad_pw in weak_passwords:
        r = client.post(
            "/api/v1/auth/register",
            json={
                "email": "weakpw@firstgear.com",
                "password": bad_pw,
                "full_name": "Weak Password",
                "role": "student",
            },
        )
        assert r.status_code == 422, f"Expected 422 for {bad_pw!r}, got {r.status_code}"

    # Valid strong password succeeds
    ok = client.post(
        "/api/v1/auth/register",
        json={
            "email": "strongpw@firstgear.com",
            "password": "ValidPass@2026",
            "full_name": "Strong Learner",
            "role": "student",
        },
    )
    assert ok.status_code == 201
    hdrs = auth_headers(client, "strongpw@firstgear.com", "ValidPass@2026")

    # Password change also enforces strength rules
    weak_change = client.post(
        "/api/v1/auth/change-password",
        json={"current_password": "ValidPass@2026", "new_password": "weak"},
        headers=hdrs,
    )
    assert weak_change.status_code == 422

