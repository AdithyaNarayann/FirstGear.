<div align="center">
  <img src="docs/assets/banner.svg" alt="FirstGear" width="100%" />

  <p>
    <strong>A full-stack driving school ERP for places still running on notebooks, WhatsApp threads, and guesswork.</strong>
  </p>

  <p>
    <a href="#the-problem">The Story</a> ·
    <a href="#built-not-to-break">Built Not to Break</a> ·
    <a href="#run-it">Run It</a> ·
    <a href="demo-output/FirstGear_Final_Reviewer_Demo.mp4">Demo Video</a>
  </p>
</div>

## The Problem

Running a driving school looks easy until Tuesday at 7:00 AM.

Two receptionists promise the same Swift to two learners. Nobody knows whether Aarav paid his second installment or has three rides left. A traffic challan arrives from last Thursday with no clue who held the keys, and an instructor swears he taught four extra lessons that aren't in the register.

**FirstGear replaces the guesswork with one connected flow — where every step enforces the next.**

<table>
  <tr>
    <td width="33%" valign="top">
      <strong>1. Walk In</strong><br /><br />
      A prospect takes a trial drive, verifies KYC, signs on screen, and gets a GST invoice with government RTO fees kept tax-free. Paying at least half unlocks lesson credits automatically.
    </td>
    <td width="33%" valign="top">
      <strong>2. Drive &amp; Track</strong><br /><br />
      Slot booking only offers instructors on shift, cars out of maintenance, and real pickup buffers. Every completed ride updates cross-instructor skill ratings and ticks down one credit.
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
    D --> E["Theory & 30d LL"]
    E --> F["RTO Test & Licence"]

    classDef step fill:#1C1B1A,stroke:#3A3835,color:#FAF9F7
    classDef gate fill:#2E1C18,stroke:#D94E34,color:#FAF9F7
    classDef goal fill:#162920,stroke:#2E8B57,color:#FAF9F7
    class A,B,D,E step
    class C gate
    class F goal
```

## Built Not to Break

Most software assumes polite users clicking one button at a time. Driving schools don't run like that.

| What Usually Goes Wrong | What FirstGear Does Instead |
| :--- | :--- |
| Two people click "Book 7:00 AM" in the same millisecond | PostgreSQL GiST locks physically refuse overlapping car, instructor, or student slots. |
| Someone tries to sneak ride #21 out of a 20-ride pack | A database trigger locks the credit ledger and stops balances from ever dipping below zero. |
| You raise course fees and old receipts quietly mutate | Enrolments, GST invoices, and payroll snapshot prices at purchase — yesterday never shifts. |
| Multiple workers wake up and spam the same reminder SMS | An advisory-locked outbox lets only one worker send reminders; KYC docs stay behind JWT auth. |

## Run It

Requires Python `3.12+`, PostgreSQL `16` (`btree_gist`), and Node.js `20+`.

```bash
# Database & config (add "http://127.0.0.1:5173" to CORS_ORIGINS in .env)
createdb -U postgres driving_school_db
cp .env.example .env

# Backend, migrations & demo data
python -m venv env
# Windows: .\env\Scripts\activate  |  macOS/Linux: source env/bin/activate
pip install -r requirements.txt
alembic upgrade head
python -m app.cli.seed_demo_data

# Frontend
cd frontend && cp .env.example .env && npm install
```

Start the API, ERP client, and optional reminder worker in separate terminals:

```bash
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
cd frontend && npm run dev
python -m app.cli.notification_worker
```

Verify everything anytime:

```bash
pytest -v                      # recreates TEST_DB_NAME and runs all migrations
cd frontend && npm run build   # TypeScript check + Vite bundle
```

<details>
<summary>Starting clean without demo data?</summary>

```bash
python -m app.cli.seed_data        # reference data + sample staff/fleet (or `seed_courses` for packages only)
python -m app.cli.create_admin     # interactive admin setup (password >= 12 chars)
```

Run `python -m app.cli.seed_demo_data --reset` anytime in dev to wipe operational demo tables and re-seed fresh.

</details>

---

<div align="center">
  <strong>ERP:</strong> <a href="http://127.0.0.1:5173">http://127.0.0.1:5173</a> ·
  <strong>API Docs:</strong> <a href="http://127.0.0.1:8000/docs">http://127.0.0.1:8000/docs</a> ·
  <strong>Health:</strong> <code>/health</code> <code>/db-check</code><br />
  <a href=".env.example">Config</a> ·
  <a href="docs/API_REFERENCE.md">API Reference</a> ·
  <a href="docs/DATABASE_ARCHITECTURE.md">Database Architecture</a> ·
  <a href="docs/E2E_WORKFLOW.md">29-Step Walkthrough</a> ·
  <a href="demo-output/FirstGear_Final_Reviewer_Demo.mp4">Demo Video</a>
</div>
