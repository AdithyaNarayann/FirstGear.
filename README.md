<div align="center">
  <img src="docs/assets/banner.svg" alt="FirstGear" width="100%" />

  <p>
    <strong>Because a driving school should not run on sticky notes and crossed fingers.</strong><br />
    Enquiries, scheduling, fleet, GST billing, payroll, and RTO licensing in one place.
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

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Local Surfaces</strong><br /><br />
      <strong>ERP Client</strong> · <a href="http://127.0.0.1:5173">http://127.0.0.1:5173</a><br />
      <strong>Swagger API</strong> · <a href="http://127.0.0.1:8000/docs">http://127.0.0.1:8000/docs</a><br />
      <strong>Health Probes</strong> · <code>/health</code> and <code>/db-check</code><br />
      <strong>Config Template</strong> · <a href=".env.example">.env.example</a>
    </td>
    <td width="50%" valign="top">
      <strong>Further Reading</strong><br /><br />
      <strong>API Index</strong> · <a href="docs/API_REFERENCE.md">docs/API_REFERENCE.md</a><br />
      <strong>Database Schema</strong> · <a href="docs/DATABASE_ARCHITECTURE.md">docs/DATABASE_ARCHITECTURE.md</a><br />
      <strong>29-Step Lifecycle</strong> · <a href="docs/E2E_WORKFLOW.md">docs/E2E_WORKFLOW.md</a><br />
      <strong>Walkthrough</strong> · <a href="demo-output/FirstGear_Final_Reviewer_Demo.mp4">Demo Video</a>
    </td>
  </tr>
</table>
