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

<p align="center">
  <img src="docs/assets/divider.svg" alt="" width="100%" />
</p>

## Built Not to Break

Most software assumes polite users clicking one button at a time. Driving schools do not run like that.

| What Usually Goes Wrong | What FirstGear Does Instead |
| :--- | :--- |
| Two people click "Book 7:00 AM" in the same millisecond | PostgreSQL GiST locks physically refuse overlapping car, instructor, or student slots. |
| Someone tries to sneak ride #21 out of a 20-ride pack | A database trigger locks the credit ledger and stops balances from ever dipping below zero. |
| You raise course fees and old receipts quietly mutate | Enrolments, GST invoices, and payroll snapshot prices at purchase so yesterday never shifts. |
| Multiple workers wake up and spam the same reminder SMS | An advisory-locked outbox lets only one worker send reminders while KYC files stay behind JWT auth. |

## Demo Environment

Public demos usually break the moment two reviewers test at once—or leave permanent test data in PostgreSQL. **FirstGear** gives every demo login a disposable sandbox that behaves like production and resets on refresh.

| Demo Safeguard | How FirstGear Keeps It Isolated |
| :--- | :--- |
| **Independent reviewer sessions** | Every demo login spawns its own in-memory dataset and file store (`DemoSession`), scoped to a unique JWT `sid`. |
| **PostgreSQL stays untouched** | Demo traffic routes through `get_active_db` with a `before_cursor_execute` PG guard—no schema changes, and real accounts still persist normally. |
| **Clean resets & expiry** | In-app navigation preserves edits; browser refresh issues a fresh baseline (`/api/v1/auth/demo-refresh`), and logout, TTL (`1800`s), or single-worker restart clears temporary data. |

<p align="center">
  <img src="docs/assets/divider.svg" alt="" width="100%" />
</p>

## Run It

Requires Python `3.12+`, PostgreSQL `16` with `btree_gist`, and Node.js `20+`.

**1. Configure database & seed demo data** — copy `.env.example` to `.env`, set `DB_*` and `SECRET_KEY`, and include `"http://127.0.0.1:5173"` in `CORS_ORIGINS`:

```bash
createdb -U postgres driving_school_db
cp .env.example .env
python -m venv env
# Activate: .\env\Scripts\activate (Windows) or source env/bin/activate (macOS/Linux)
pip install -r requirements.txt
alembic upgrade head
python -m app.cli.seed_demo_data
```

**2. Start the API & client** — run the backend and frontend in separate terminals (optionally run `python -m app.cli.notification_worker` for queued reminder delivery):

```bash
uvicorn app.main:app
```

```bash
cd frontend && cp .env.example .env && npm install
npm run dev
```

**3. Verify** — run the backend integration suite (which recreates `TEST_DB_NAME` automatically) and the frontend production bundle:

```bash
pytest -v
cd frontend && npm run build
```

<br />

| Local Surfaces | Further Reading |
| :--- | :--- |
| **ERP Client** · [http://127.0.0.1:5173](http://127.0.0.1:5173) | **API Index** · [docs/API_REFERENCE.md](docs/API_REFERENCE.md) |
| **Swagger API** · [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) | **Database Schema** · [docs/DATABASE_ARCHITECTURE.md](docs/DATABASE_ARCHITECTURE.md) |
| **Health Probes** · `/health` · `/db-check` | **29-Step Lifecycle** · [docs/E2E_WORKFLOW.md](docs/E2E_WORKFLOW.md) |
| **Config Template** · [.env.example](.env.example) | **Walkthrough** · [Demo Video](demo-output/FirstGear_Final_Reviewer_Demo.mp4) |
