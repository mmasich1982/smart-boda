# backend/app/services/schema_upgrade.py
# SMART BIZNA RELEASE 5.5: the SELF-APPLYING UPGRADE (scope section 14.5). The Render free plan has no shell, so nobody can run psql. This runs once at start-up, after init_db() has created any missing table
# (which already creates the 5.5 tables), and:
#   1. takes a database lock so two instances cannot upgrade together (PostgreSQL advisory lock; skipped on SQLite);
#   2. applies release 011 (WALLET allowed as a payment method on business_sale) if the live check does not yet allow it;
#   3. applies release 012 (additive: the catalogue tables exist; the 27 starter products become catalogue products; school items with the same names are linked; the first batch of 5.0 pictures is converted);
#   3b. applies release 013 (business.sale_mode). It runs first, because every query on business reads that column;
#   3c. applies release 015 (canteen_preorder.accepted_at), also before anything reads that table;
#   4. records each step in schema_release_log; repeating a step is harmless; a failed step is logged and the app STILL STARTS (the same stance as the seeds), and `status()` reports it.
# It never renames or drops anything. The .sql files in database/smart_bizna/ remain for manual use; 012 has a rollback file.
import logging

from sqlalchemy import inspect, text
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)
LOCK_KEY = 5_5_0012          # arbitrary, fixed number for pg_advisory_lock

STEP_011 = "011_wallet_payment"
STEP_012 = "012_catalogue_one_picture"
STEP_013 = "013_sale_mode_team_permissions"
STEP_015 = "015_preorder_accepted"
STEP_016 = "016_photos_history_profit"
STEP_017 = "017_three_team_roles"
STEP_018 = "018_staff_in_several_businesses"
STEP_019 = "019_sales_items_stock_access"


def _is_pg(db: Session) -> bool:
    return db.bind is not None and db.bind.dialect.name == "postgresql"


def _logged(db: Session, step: str) -> bool:
    from app.models.catalogue import SchemaReleaseLog
    r = db.query(SchemaReleaseLog).filter_by(id=step).first()
    return bool(r and r.ok)


def _log(db: Session, step: str, ok: bool, detail: str):
    from app.models.catalogue import SchemaReleaseLog
    r = db.query(SchemaReleaseLog).filter_by(id=step).first()
    if r:
        r.ok, r.detail = ok, (detail or "")[:2000]
    else:
        db.add(SchemaReleaseLog(id=step, ok=ok, detail=(detail or "")[:2000]))
    db.commit()


def apply_011(db: Session) -> str:
    """WALLET must be an allowed payment_method on business_sale (the model already says so; a table made by an older release has the four-method check)."""
    if not _is_pg(db):
        return "skipped (not PostgreSQL)"
    row = db.execute(text("SELECT pg_get_constraintdef(c.oid) FROM pg_constraint c JOIN pg_class t ON t.oid = c.conrelid WHERE c.conname = 'ck_business_sale_pm' AND t.relname = 'business_sale'")).first()
    if row and "WALLET" in row[0]:
        return "already allowed"
    db.execute(text("ALTER TABLE business_sale DROP CONSTRAINT IF EXISTS ck_business_sale_pm"))
    db.execute(text("ALTER TABLE business_sale ADD CONSTRAINT ck_business_sale_pm CHECK (payment_method IN ('CASH','MPESA','CARD','LIPA_LATER','WALLET'))"))
    db.commit()
    return "applied"


def apply_012(db: Session) -> str:
    from app.services import catalogue as CAT
    seeded = CAT.seed_starter(db)
    linked = CAT.link_all_by_name(db)
    conv = CAT.convert_legacy(db, None, 300)
    return f"starter products {seeded['created']} new, {linked} school items linked, {conv['converted']} pictures converted, {conv['remaining']} left (converted on use)"


def apply_013(db: Session) -> str:
    """business.sale_mode (a column on an existing table, which create_all never adds). The new business_user_permission table is made by init_db."""
    if not _is_pg(db):
        return "skipped (not PostgreSQL)"
    db.execute(text("ALTER TABLE business ADD COLUMN IF NOT EXISTS sale_mode VARCHAR(12) NOT NULL DEFAULT 'CALCULATOR'"))
    db.execute(text("ALTER TABLE business DROP CONSTRAINT IF EXISTS ck_business_sale_mode"))
    db.execute(text("ALTER TABLE business ADD CONSTRAINT ck_business_sale_mode CHECK (sale_mode IN ('CALCULATOR','ITEMS','BOTH'))"))
    db.commit()
    return "applied"


def apply_015(db: Session) -> str:
    """canteen_preorder.accepted_at (a column on an existing table). Pre-orders already waiting keep NULL: they show as "Requested" until a seller accepts them."""
    if not _is_pg(db):
        return "skipped (not PostgreSQL)"
    db.execute(text("ALTER TABLE canteen_preorder ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ"))
    db.commit()
    return "applied"


def apply_016(db: Session) -> str:
    """New columns for: permission removal times, resend fingerprints of stock lines, money paid for stock, goods/services. The photo table is created by create_all."""
    if not _is_pg(db):
        return "skipped (not PostgreSQL)"
    from app.models.business import BusinessStockPhoto
    BusinessStockPhoto.__table__.create(bind=db.get_bind(), checkfirst=True)
    db.execute(text("ALTER TABLE business_user_permission ADD COLUMN IF NOT EXISTS removed_at JSON"))
    db.execute(text("ALTER TABLE business_stock_quantity ADD COLUMN IF NOT EXISTS recent_line_fingerprints BYTEA"))
    db.execute(text("ALTER TABLE business_daily_summary ADD COLUMN IF NOT EXISTS stock_paid NUMERIC(14,2) NOT NULL DEFAULT 0"))
    db.execute(text("ALTER TABLE business ADD COLUMN IF NOT EXISTS offering VARCHAR(10) NOT NULL DEFAULT 'BOTH'"))
    db.commit()
    return "applied"


def apply_017(db: Session) -> str:
    """Three roles only, Sell always on. Anyone who held a stock permission has it switched off, with the time noted, so work saved on their phone before now is still accepted."""
    from datetime import datetime, timezone
    from app.models.business import BusinessUser, BusinessUserPermission
    from app.models.canteen import CanteenUserPerm
    now = datetime.now(timezone.utc).isoformat()
    columns = {"receive_stock": "can_receive_stock", "writeoff": "can_writeoff", "count_stock": "can_count", "items_prices": None, "view_reports": "can_view_reports"}
    rows = {r.business_user_id: r for r in db.query(BusinessUserPermission).all()}
    canteen = {r.business_user_id: r for r in db.query(CanteenUserPerm).all()}
    changed = 0
    for uid in set(rows) | set(canteen):
        row, extra = rows.get(uid), canteen.get(uid)
        held = [p for p, col in columns.items() if (row is not None and getattr(row, p)) or (extra is not None and col and getattr(extra, col))]
        if not held:
            continue
        if row is None:
            bu = db.query(BusinessUser).filter_by(id=uid).first()
            if bu is None:
                continue
            row = BusinessUserPermission(business_user_id=uid, business_id=bu.business_id)
            db.add(row)
        row.removed_at = {**(row.removed_at or {}), **{p: now for p in held}}
        for p in held:
            setattr(row, p, False)
            if extra is not None and columns[p]:
                setattr(extra, columns[p], False)
        changed += 1
    for row in db.query(BusinessUserPermission).filter(BusinessUserPermission.sell.is_(False)).all():
        row.sell = True                                     # Sell cannot be switched off any more
        changed += 1
    db.commit()
    return f"applied, {changed} people"


def apply_018(db: Session) -> str:
    """A Sales/Service Person may work in several businesses of the same Owner: the one-business-only index goes (the Owner rule is checked in code)."""
    db.execute(text("DROP INDEX IF EXISTS uq_business_user_sales_phone"))
    db.commit()
    return "applied"


def apply_019(db: Session) -> str:
    """Items and Stock switches for Sales/Service Persons, and who added a canteen item. Two empty columns; no rows change."""
    insp = inspect(db.get_bind())
    schema = "smart_boda" if _is_pg(db) else None
    for table, column, kind in (("business_user", "stock_access", "JSON"), ("canteen_item", "created_by", "VARCHAR(36)")):
        if column not in {c["name"] for c in insp.get_columns(table, schema=schema)}:
            db.execute(text(f"ALTER TABLE {schema + '.' if schema else ''}{table} ADD COLUMN {column} {kind}"))
    db.commit()
    return "applied"


def run(db: Session) -> dict:
    """Apply what is missing. Returns {step: message}. Never raises."""
    out = {}
    lock_conn = None
    try:
        if _is_pg(db):
            # A session-level advisory lock belongs to ONE connection, so it is taken and released on a connection kept just for this (the ORM session may use others while it commits).
            lock_conn = db.get_bind().connect()
            lock_conn.execute(text("SELECT pg_advisory_lock(:k)"), {"k": LOCK_KEY})
        for step, fn in ((STEP_019, apply_019), (STEP_013, apply_013), (STEP_015, apply_015), (STEP_016, apply_016), (STEP_017, apply_017), (STEP_018, apply_018), (STEP_011, apply_011), (STEP_012, apply_012)):
            try:
                if step == STEP_012 and _logged(db, step):
                    # 012's data steps are safe to repeat and cheap: keep converting 5.0 pictures in batches on later starts until none remain
                    from app.services import catalogue as CAT
                    conv = CAT.convert_legacy(db, None, 300)
                    out[step] = f"already applied; {conv['converted']} more pictures converted, {conv['remaining']} left"
                    continue
                msg = fn(db)
                _log(db, step, True, msg)
                out[step] = msg
            except Exception as e:                      # a failed step is reported, never fatal
                db.rollback()
                logger.error("Upgrade step %s failed: %s", step, e, exc_info=True)
                try:
                    _log(db, step, False, f"FAILED: {e}")
                except Exception:
                    db.rollback()
                out[step] = f"FAILED: {e}"
    finally:
        if lock_conn is not None:
            try:
                lock_conn.execute(text("SELECT pg_advisory_unlock(:k)"), {"k": LOCK_KEY})
            except Exception:
                pass
            lock_conn.close()
    return out


def status(db: Session) -> list:
    from app.models.catalogue import SchemaReleaseLog
    return [{"step": r.id, "ok": r.ok, "at": r.applied_at.isoformat() if r.applied_at else None, "detail": r.detail} for r in db.query(SchemaReleaseLog).order_by(SchemaReleaseLog.id).all()]
