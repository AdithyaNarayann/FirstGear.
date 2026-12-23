<div align="center">
  <img src="docs/assets/banner.svg" alt="FirstGear" width="100%" />

  <p>
    <strong>Because a driving school should not run on sticky notes and crossed fingers.</strong><br />
    Enquiries, scheduling, fleet, GST billing, payroll, and RTO licensing in one place.
  </p>

  <p>
    <a href="#the-problem">The Story</a> ·
    <a href="#built-not-to-break">Built Not to Break</a> ·
    <a href="#demo-environment">Demo Environment</a> ·
    <a href="#run-it">Run It</a> ·
    <a href="demo-output/FirstGear_Final_Reviewer_Demo.mp4">Demo Video</a>
  </p>
</div>

## The Problem

Running a driving school looks easy until Tuesday at 7:00 AM.

Two receptionists promise the same Swift to two learners. Nobody remembers whether Aarav paid his second installment or has three rides left. A traffic challan arrives from last Thursday with no clue who held the keys, and an instructor swears he taught four extra lessons that are not in the register.

**FirstGear turns that mess into one connected pipeline where the next step only unlocks when the previous one checks out.**

<table>
  <tr>
    <td width="33%" valign="top">
      <strong>1. Walk In</strong><br /><br />
      A prospect takes a trial drive, verifies KYC, signs on screen, and gets a GST invoice with government RTO fees kept tax-free. Paying at least half unlocks lesson credits automatically.
    </td>
    <td width="33%" valign="top">
      <strong>2. Drive &amp; Track</strong><br /><br />
      Slot booking only shows instructors on shift, cars out of maintenance, and real pickup buffers. Every completed ride logs skill ratings across instructors and spends one credit.
    </td>
    <td width="33%" valign="top">
      <strong>3. Licence &amp; Payday</strong><br /><br />
      Thirty days after a Learner's Licence, FirstGear reserves the actual car they practised in for test day, pins stray traffic fines to the active ride, and pays staff per completed lesson.
    </td>
  </tr>
</table>

<br />

```mermaid
flowchart LR
    A["Enquiry & Trial"] --> B["KYC & GST Invoice"]
    B --> C["50%+ Paid: Credits"]
    C --> D["Conflict-Free Rides"]
    D --> E["Theory & 30-Day LL"]
    E --> F["RTO Test & Licence"]

    classDef step fill:#1C1B1A,stroke:#3A3835,color:#FAF9F7
    classDef gate fill:#2E1C18,stroke:#D94E34,color:#FAF9F7
    classDef goal fill:#162920,stroke:#2E8B57,color:#FAF9F7
    class A,B,D,E step
    class C gate
    class F goal
```

## Built Not to Break

Most software assumes polite users clicking one button at a time. Driving schools do not run like that.

| What Usually Goes Wrong | What FirstGear Does Instead |
| :--- | :--- |
| Two people click "Book 7:00 AM" in the same millisecond | PostgreSQL GiST locks physically refuse overlapping car, instructor, or student slots. |
| Someone tries to sneak ride #21 out of a 20-ride pack | A database trigger locks the credit ledger and stops balances from ever dipping below zero. |
| You raise course fees and old receipts quietly mutate | Enrolments, GST invoices, and payroll snapshot prices at purchase so yesterday never shifts. |
| Multiple workers wake up and spam the same reminder SMS | An advisory-locked outbox lets only one worker send reminders while KYC files stay behind JWT auth. |

## Demo Environment

FirstGear includes an intentional, isolated demonstration architecture (`DEMO_ISOLATION_ENABLED=true`) so reviewers and evaluators can actively operate the platform without altering permanent application data.

When a reviewer signs in with a designated demo account, the backend creates a disposable, session-scoped workspace initialized from an in-memory canonical snapshot of the demo dataset (`CanonicalDemoSnapshot`). Within that session, the reviewer interacts with real API endpoints, validations, constraints, and role-based permissions across the application just as they would in normal usage. Uploaded files stay in a session-scoped in-memory blob store (`DemoMemoryStorageBackend`), and demo notification triggers use non-external logging (`LoggingNotificationProvider`) so demo exploration produces no disk or external messaging side effects.

### Temporary Data Isolation

All Create, Read, Update, and Delete (CRUD) operations performed during a demo session execute against that session's temporary data environment rather than permanently mutating PostgreSQL records:

- **Independent reviewer sessions:** Each demo login issues a signed JWT containing a unique session identifier (`sid`) backed by its own isolated in-memory SQLite connection and document store (`DemoSession`), with per-session request serialization.
- **Session-consistent state:** Changes made during a demo session persist across pages and subsequent API requests for that reviewer.
- **Cross-reviewer isolation:** Modifications, creations, or deletions made by one reviewer are never visible to and cannot affect other reviewers.
- **Reset on refresh:** Client-side route navigation keeps the current session intact, whereas a full browser refresh invokes `POST /api/v1/auth/demo-refresh` during app initialization (`AuthProvider`), retiring the previous session and issuing a fresh session loaded with the original demo dataset.
- **Automatic cleanup:** Temporary session state is discarded on explicit logout (`POST /api/v1/auth/logout`), after inactivity expiration (`DEMO_SESSION_TTL_SECONDS`, default `1800`s) via background cleanup, when active sessions hit the configured cap (`DEMO_MAX_ACTIVE_SESSIONS`), or upon backend restart.

### Database Architecture

FirstGear maintains a strict runtime boundary between persistent production storage and disposable demo sessions without modifying the PostgreSQL schema or provisioning a separate external database:

- **Persistent storage unchanged:** PostgreSQL (Supabase in deployment) remains the application's persistent database; its schema and existing persistent records are untouched by demo CRUD operations.
- **Real user workflows preserved:** Non-demo user login, registration, and CRUD operations continue executing directly against PostgreSQL through `get_db` / `open_real_db_for_request`.
- **Session-aware dependency routing & safety guard:** Domain routers depend on `get_active_db`, which routes authenticated demo tokens to the active `DemoSession` and rejects expired or invalid demo tokens with HTTP `401` so demo requests cannot fall through to PostgreSQL. A `before_cursor_execute` listener on the PostgreSQL engine also blocks queries whenever a demo session context (`demo_session_ctx`) is active.
- **Deployment assumption:** Because isolated demo stores live in backend process memory (`DemoSessionManager`), deployments with `DEMO_ISOLATION_ENABLED=true` run with a single worker (`--workers 1`).

### Why This Design?

Treating the demo environment as an isolated, disposable layer lets evaluators:

- Explore all available application modules using realistic seeded records.
- Test full CRUD workflows end to end while preserving role-based restrictions and business rules.
- Experience realistic scheduling, billing, licensing, and progress flows with a clean initial state.
- Experiment freely and reset back to the baseline dataset on browser refresh without risking persistent database integrity.

## Run It

Requires Python `3.12+`, PostgreSQL `16` with `btree_gist`, and Node.js `20+`.

Create the database, copy `.env.example` to `.env`, configure `DB_*` and `SECRET_KEY`, and include `"http://127.0.0.1:5173"` in `CORS_ORIGINS`:

```bash
createdb -U postgres driving_school_db
cp .env.example .env
```

Create a virtual environment, activate it (`.\env\Scripts\activate` on Windows or `source env/bin/activate` on macOS/Linux), then install dependencies, run migrations, and load the demo dataset:

```bash
python -m venv env
```

```bash
pip install -r requirements.txt
alembic upgrade head
python -m app.cli.seed_demo_data
```

Install the frontend, then run the API and UI in separate terminals (optionally run `python -m app.cli.notification_worker` in a third terminal for queued reminder delivery):

```bash
cd frontend && cp .env.example .env && npm install
npm run dev
```

```bash
uvicorn app.main:app
```

Verify the full backend suite (which recreates `TEST_DB_NAME` and runs all migrations automatically) and the frontend production bundle:

```bash
pytest -v
cd frontend && npm run build
```

<table align="center">
  <tr>
    <td valign="top">
      <strong>Local Surfaces</strong><br /><br />
      <strong>ERP Client</strong> · <a href="http://127.0.0.1:5173">http://127.0.0.1:5173</a><br />
      <strong>Swagger API</strong> · <a href="http://127.0.0.1:8000/docs">http://127.0.0.1:8000/docs</a><br />
      <strong>Health Probes</strong> · <code>/health</code> and <code>/db-check</code><br />
      <strong>Config Template</strong> · <a href=".env.example">.env.example</a>
    </td>
    <td valign="top">
      <strong>Further Reading</strong><br /><br />
      <strong>API Index</strong> · <a href="docs/API_REFERENCE.md">docs/API_REFERENCE.md</a><br />
      <strong>Database Schema</strong> · <a href="docs/DATABASE_ARCHITECTURE.md">docs/DATABASE_ARCHITECTURE.md</a><br />
      <strong>29-Step Lifecycle</strong> · <a href="docs/E2E_WORKFLOW.md">docs/E2E_WORKFLOW.md</a><br />
      <strong>Walkthrough</strong> · <a href="demo-output/FirstGear_Final_Reviewer_Demo.mp4">Demo Video</a>
    </td>
  </tr>
</table>
