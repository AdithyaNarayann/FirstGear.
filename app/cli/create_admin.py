from getpass import getpass

from sqlalchemy import select

from app.db.session import SessionLocal
from app.core.security import hash_password
from app.modules.identity.models import User, UserRole


def main():
    db = SessionLocal()

    try:
        existing_admin = db.scalar(
            select(User).where(User.role == UserRole.ADMIN)
        )

        if existing_admin:
            print("An admin already exists.")
            return

        email = input("Admin email: ").strip().lower()
        password = getpass("Admin password: ")
        confirm = getpass("Confirm password: ")

        if password != confirm:
            print("Passwords do not match.")
            return

        if len(password) < 12:
            print("Password must contain at least 12 characters.")
            return

        existing_user = db.scalar(
            select(User).where(User.email == email)
        )

        if existing_user:
            print("This email is already registered.")
            return

        admin = User(
            email=email,
            password_hash=hash_password(password),
            role=UserRole.ADMIN
        )

        db.add(admin)
        db.commit()

        print("Initial admin created successfully.")

    except Exception:
        db.rollback()
        raise

    finally:
        db.close()


if __name__ == "__main__":
    main()