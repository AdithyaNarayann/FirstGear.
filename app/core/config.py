from decimal import Decimal
from zoneinfo import ZoneInfo

from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL


class Settings(BaseSettings):
    DB_HOST: str
    DB_PORT: int = 5432
    DB_NAME: str
    DB_USER: str
    DB_PASSWORD: str
    TEST_DB_NAME: str = "driving_school_test_db"

    SECRET_KEY: str
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30

    BUSINESS_TIMEZONE: str = "Asia/Kolkata"
    OPERATING_START_HOUR: int = 6
    OPERATING_END_HOUR: int = 20
    CANCELLATION_CUTOFF_HOURS: int = 3
    REMINDER_LEAD_HOURS: int = 24
    PICKUP_BUFFER_MINUTES: int = 15
    MIN_AGE_TWO_WHEELER: int = 16
    MIN_AGE_CAR: int = 18

    EXTRA_LESSON_PRICE: Decimal = Decimal("450.00")
    MIN_ACTIVATION_PAYMENT_PERCENT: Decimal = Decimal("50.00")
    DEFAULT_TAX_RATE_PERCENT: Decimal = Decimal("18.00")
    CAR_LICENCE_INCLUDED_GOVT_FEE: Decimal = Decimal("1000.00")

    DOCUMENT_STORAGE_DIR: str = "storage/documents"
    MAX_UPLOAD_SIZE_BYTES: int = 5 * 1024 * 1024

    CORS_ORIGINS: list[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",

        # Production frontend
        "https://firstgear-frontend.onrender.com",
    ]
    NOTIFICATION_PROVIDER: str = "logging"
    SMTP_HOST: str | None = None
    SMTP_PORT: int = 587
    SMTP_USER: str | None = None
    SMTP_PASSWORD: str | None = None
    SMTP_FROM_EMAIL: str = "no-reply@firstgear.local"
    SMTP_USE_TLS: bool = True

    TWILIO_ACCOUNT_SID: str | None = None
    TWILIO_AUTH_TOKEN: str | None = None
    TWILIO_SMS_FROM: str | None = None
    TWILIO_WHATSAPP_FROM: str | None = None
    WEBHOOK_NOTIFICATION_URL: str | None = None
    ENABLE_EMBEDDED_WORKER: bool = False
    WORKER_POLL_INTERVAL_SECONDS: int = 30

    LOGIN_RATE_LIMIT_MAX_ATTEMPTS: int = 60
    LOGIN_RATE_LIMIT_WINDOW_SECONDS: int = 60

    DEMO_ISOLATION_ENABLED: bool = True
    DEMO_SESSION_TTL_SECONDS: int = 1800
    DEMO_MAX_ACTIVE_SESSIONS: int = 100
    DEMO_CLEANUP_INTERVAL_SECONDS: int = 60

    model_config = SettingsConfigDict(
        env_file=".env",
        extra="ignore",
    )

    @property
    def business_tz(self) -> ZoneInfo:
        return ZoneInfo(self.BUSINESS_TIMEZONE)

    @property
    def database_url(self) -> URL:
        return URL.create(
            drivername="postgresql+psycopg",
            username=self.DB_USER,
            password=self.DB_PASSWORD,
            host=self.DB_HOST,
            port=self.DB_PORT,
            database=self.DB_NAME,
        )

    @property
    def test_database_url(self) -> URL:
        return URL.create(
            drivername="postgresql+psycopg",
            username=self.DB_USER,
            password=self.DB_PASSWORD,
            host=self.DB_HOST,
            port=self.DB_PORT,
            database=self.TEST_DB_NAME,
        )


settings = Settings()
