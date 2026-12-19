# FirstGear Driving School Management System — Backend

Production-grade modular monolith backend for **FirstGear Driving School (Pune, India)** built with **FastAPI**, **PostgreSQL 16**, **SQLAlchemy 2.x (sync)**, **Alembic**, **Pydantic v2**, **PyJWT**, and **Argon2 (`pwdlib`)**.

## Business Scale & Domain Coverage

- **Operating Hours**: 06:00 AM – 08:00 PM IST (`Asia/Kolkata`), morning & evening shifts.
- **Fleet & Staff**: Dual-control cars, scooters, simulators, instructor qualifications, gender preference matching, maintenance, breakdowns, fuel logs, traffic fine driver attribution, and vehicle operating cost summaries.
- **Complete Learner Lifecycle**:
  `Enquiry -> Trial Lesson -> Conversion -> Document Verification & E-Sign -> Course Enrolment -> GST Invoice & Partial/Full Payment -> Payment-Gated Activation & Credit Grants -> Concurrency-Safe Lesson Booking -> Lesson Completion & Skill Progress -> Theory Practice Tests -> Learner's Licence (30-day rule, 6-month expiry) -> RTO Test (Practised Vehicle Continuity) -> Final Driving Licence -> Review & Owner Analytics`
- **Financial & Payroll Controls**:
  - Decimal-precision monetary math (`Numeric(12, 2)`).
  - Configurable GST rates; government RTO fees kept non-taxable and separated from school service fees.
  - Idempotent payment/refund processing and overpayment guards.
  - Automated instructor payroll computed strictly from completed unbilled lessons (`booking_id` uniqueness prevents double payout).
- **Concurrency & Data Integrity**:
  - PostgreSQL `btree_gist` GiST exclusion constraints (`EXCLUDE USING gist`) on `tstzrange(start_time, end_time, '[)')` prevent overlapping active bookings for the same instructor, vehicle, or learner while allowing adjacent lessons.
  - PostgreSQL `AFTER INSERT OR UPDATE` trigger on `credit_ledger` guarantees non-negative credit balances at the database level.
  - Immutable commercial snapshots on `enrollments`, `enrollment_components`, `invoice_line_items`, and `instructor_payrolls`.
  - Durable `notification_outbox` with retryable delivery and immutable `audit_logs`.

## Setup & Installation

### 1. Environment Configuration

Copy `.env.example` to `.env` and fill in database credentials and a strong `SECRET_KEY`:

```powershell
Copy-Item .env.example .env
```

Key configuration variables (see `.env.example` for full list):
- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `TEST_DB_NAME`
- `SECRET_KEY`, `ALGORITHM`, `ACCESS_TOKEN_EXPIRE_MINUTES`
- `BUSINESS_TIMEZONE=Asia/Kolkata`
- `OPERATING_START_HOUR=6`, `OPERATING_END_HOUR=20`
- `CANCELLATION_CUTOFF_HOURS=3`, `REMINDER_LEAD_HOURS=24`
- `EXTRA_LESSON_PRICE=450.00`
- `MIN_ACTIVATION_PAYMENT_PERCENT=50.00`
- `DEFAULT_TAX_RATE_PERCENT=18.00`

### 2. Install Python Dependencies

```powershell
.\env\Scripts\python.exe -m pip install -r requirements.txt
```

### 3. Apply Database Migrations

```powershell
.\env\Scripts\alembic.exe upgrade head
```

Verify migration state:

```powershell
.\env\Scripts\alembic.exe current
.\env\Scripts\alembic.exe check
```

### 4. Seed Initial Admin, Courses & Reference Data

Create initial admin user (interactive):

```powershell
.\env\Scripts\python.exe -m app.cli.create_admin
```

Seed the 4 FirstGear courses (idempotent):

```powershell
.\env\Scripts\python.exe -m app.cli.seed_courses
```

Seed courses + driving skills + theory question bank + demo instructors/shifts/vehicles (idempotent):

```powershell
.\env\Scripts\python.exe -m app.cli.seed_data
```

## Running the Server

```powershell
.\env\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8000 --reload
```

- Health check: `GET http://localhost:8000/health`
- DB check: `GET http://localhost:8000/db-check`
- OpenAPI docs: `http://localhost:8000/docs`

## Running Tests

Tests run against an isolated PostgreSQL database (`TEST_DB_NAME=driving_school_test_db`), execute the full Alembic migration chain from `<base>` to `head`, and truncate tables cleanly between test cases:

```powershell
.\env\Scripts\pytest.exe -v
```

## Frontend ERP (`frontend/`)

React 19 + TypeScript + Vite + Tailwind CSS v4 ERP client covering all 5 role portals (`ADMIN` Owner/Admin, `RECEPTIONIST`, `INSTRUCTOR`, `STUDENT`, and `PARENT`).

### Frontend Setup

```powershell
cd frontend
Copy-Item .env.example .env
npm install
```

- `VITE_API_BASE_URL=http://127.0.0.1:8000` (with Vite `/api` proxy enabled in development)

### Start Backend + Frontend Together

Terminal 1 (Backend on port `8000`):

```powershell
.\env\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000 --reload
```

Terminal 2 (Frontend on port `5173`):

```powershell
cd frontend
npm run dev
```

Production TypeScript check & build:

```powershell
cd frontend
npm run build
```
