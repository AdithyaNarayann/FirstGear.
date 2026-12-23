<div align="center">
  <img src="docs/assets/banner.svg" alt="FirstGear" width="100%" />

  <p>
    <strong>Because "I thought you booked the Swift" is not a scheduling strategy.</strong><br />
    A full-stack driving school ERP built with FastAPI, PostgreSQL 16, and React 19.
  </p>

  <p>
    <a href="#the-ride">The Ride</a> ·
    <a href="#why-it-behaves">Why It Behaves</a> ·
    <a href="#start-the-engine">Start the Engine</a> ·
    <a href="#check-the-brakes">Check the Brakes</a> ·
    <a href="demo-output/FirstGear_Final_Reviewer_Demo.mp4">Watch Demo</a>
  </p>
</div>

<br />

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Zero Double-Bookings</strong><br />
      PostgreSQL GiST locks physically refuse to put two learners in the same car at once, while still letting back-to-back lessons touch cleanly.
    </td>
    <td width="50%" valign="top">
      <strong>Credits That Don't Cheat</strong><br />
      GST invoices keep government RTO fees tax-free, credits wait for the payment gate, and a database trigger stops balances at zero.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Fluent in Indian RTO</strong><br />
      Handles age gates, 30-day Learner's Licence waits, 6-month expiries, retest cooldowns, and test-day practised-vehicle continuity.
    </td>
    <td width="50%" valign="top">
      <strong>Fleet &amp; Payroll Sanity</strong><br />
      Breakdowns flag affected rides, traffic fines track down whoever was driving that hour, and payroll never pays twice for a lesson.
    </td>
  </tr>
</table>

## The Ride

```mermaid
flowchart LR
    A["1 · Lead & Trial"] --> B["2 · KYC & E-Sign"]
    B --> C["3 · Pay 50%+ · Unlock Credits"]
    C --> D["4 · Book & Drive"]
    D --> E["5 · Theory & 30d LL"]
    E --> F["6 · RTO Test · Licence"]

    classDef step fill:#1C1B1A,stroke:#3A3835,color:#FAF9F7
    classDef gate fill:#2E1C18,stroke:#D94E34,color:#FAF9F7
    classDef goal fill:#162920,stroke:#2E8B57,color:#FAF9F7
    class A,B,D,E step
    class C gate
    class F goal
```

<p align="center">
  <em>No lessons before payment, no RTO tests on day 29, and no arguing over who holds the keys.</em>
</p>

## Why It Behaves

| Guardrail | What It Prevents |
| :--- | :--- |
| **GiST Range Locks** | Two receptionists promising the same car and instructor at 7:00 AM. |
| **Credit DB Trigger** | Sneaky race conditions squeezing lesson #21 out of a 20-lesson pack. |
| **Price Snapshots** | Changing today's fees from rewriting yesterday's GST invoices or payroll. |
| **Locked File Vault** | Uploaded IDs sitting in public folders; every file is SHA-256 checked behind JWT auth. |
| **Advisory-Locked Outbox** | Multiple API workers sending the same reminder SMS three times in a row. |

## Start the Engine

**Needs:** `Python 3.12+` · `PostgreSQL 16 (btree_gist)` · `Node.js 20+`

```bash
# 1. Database & env (add "http://127.0.0.1:5173" to CORS_ORIGINS in .env)
createdb -U postgres driving_school_db
cp .env.example .env

# 2. Backend, migrations & demo data
python -m venv env
# Activate -> Windows: .\env\Scripts\activate | macOS/Linux: source env/bin/activate
pip install -r requirements.txt
alembic upgrade head
python -m app.cli.seed_demo_data

# 3. Frontend
cd frontend && cp .env.example .env && npm install
```

```bash
# Launch (separate terminals)
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload   # API    -> :8000
cd frontend && npm run dev                                   # UI     -> :5173
python -m app.cli.notification_worker                        # Worker -> optional
```

| Surface | Address | Notes |
| :--- | :--- | :--- |
| **ERP Cockpit** | [`http://127.0.0.1:5173`](http://127.0.0.1:5173) | All 5 portals (Admin, Reception, Instructor, Student, Parent) |
| **Swagger Docs** | [`http://127.0.0.1:8000/docs`](http://127.0.0.1:8000/docs) | Interactive `/api/v1` API explorer |
| **Health Probes** | `http://127.0.0.1:8000/health` | Plus `/db-check` when Postgres feels shy |

<details>
<summary>Starting clean without demo data?</summary>

```bash
python -m app.cli.seed_data        # reference data + sample staff/fleet (or `seed_courses` for packages only)
python -m app.cli.create_admin     # interactive admin setup (password >= 12 chars)
```

Pass `--reset` to `python -m app.cli.seed_demo_data --reset` anytime in dev to wipe operational demo tables and re-seed fresh.

</details>

## Check the Brakes

```bash
pytest -v                      # recreates TEST_DB_NAME automatically and runs every migration
cd frontend && npm run build   # TypeScript check + production Vite bundle
```

---

<div align="center">
  <a href=".env.example">Config Template</a> ·
  <a href="docs/API_REFERENCE.md">API Reference</a> ·
  <a href="docs/DATABASE_ARCHITECTURE.md">Database Architecture</a> ·
  <a href="docs/E2E_WORKFLOW.md">29-Step Walkthrough</a> ·
  <a href="demo-output/FirstGear_Final_Reviewer_Demo.mp4">Demo Video</a>
</div>
