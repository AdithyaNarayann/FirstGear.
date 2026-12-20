"""Standalone & multi-worker-safe notification outbox & reminder worker CLI.

Uses PostgreSQL transaction-independent session advisory locks (`pg_try_advisory_lock`)
so running alongside multiple FastAPI workers or external schedulers will never scan or
enqueue duplicate reminders concurrently.

Run once (cron / Windows Task Scheduler):
    python -m app.cli.notification_worker --once

Run continuous polling daemon:
    python -m app.cli.notification_worker --interval 30
"""

import argparse
import logging
import time

from sqlalchemy import text

from app.core.config import settings
from app.db.session import SessionLocal
from app.modules.notifications.service import (
    process_due_notifications,
    scan_and_enqueue_reminders,
)

logger = logging.getLogger("firstgear.worker")
WORKER_ADVISORY_LOCK_ID = 88421


def run_worker_cycle() -> dict:
    """Acquire PostgreSQL advisory lock, scan scheduled reminders, and flush due outbox rows."""
    db = SessionLocal()
    acquired = False
    try:
        acquired = bool(
            db.scalar(
                text("SELECT pg_try_advisory_lock(:lock_id)"),
                {"lock_id": WORKER_ADVISORY_LOCK_ID},
            )
        )
        if not acquired:
            return {"acquired_lock": False, "skipped": True}

        scan_summary = scan_and_enqueue_reminders(db)
        delivery_summary = process_due_notifications(db)
        return {
            "acquired_lock": True,
            "skipped": False,
            "scan": scan_summary,
            "delivery": delivery_summary,
        }
    finally:
        if acquired:
            try:
                db.execute(
                    text("SELECT pg_advisory_unlock(:lock_id)"),
                    {"lock_id": WORKER_ADVISORY_LOCK_ID},
                )
                db.commit()
            except Exception:
                db.rollback()
        db.close()


def main() -> None:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    parser = argparse.ArgumentParser(description="FirstGear Notification & Reminder Worker")
    parser.add_argument(
        "--once",
        action="store_true",
        help="Run a single reminder scan + outbox processing cycle and exit.",
    )
    parser.add_argument(
        "--interval",
        type=int,
        default=settings.WORKER_POLL_INTERVAL_SECONDS,
        help="Polling interval in seconds when running in daemon mode.",
    )
    args = parser.parse_args()

    if args.once:
        result = run_worker_cycle()
        logger.info("Worker single cycle completed: %s", result)
        return

    interval = max(5, args.interval)
    logger.info("FirstGear notification worker started (poll interval=%ss)", interval)
    try:
        while True:
            try:
                result = run_worker_cycle()
                logger.info("Worker tick: %s", result)
            except Exception:
                logger.exception("Notification worker tick failed")
            time.sleep(interval)
    except KeyboardInterrupt:
        logger.info("FirstGear notification worker stopped")


if __name__ == "__main__":
    main()
