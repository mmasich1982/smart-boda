# backend/app/services/canteen_jobs.py
# SMART BIZNA RELEASE 5.0 (School Canteen): the scheduled work, one function per job so each can be tested. Run by jobs/canteen_nightly.py (hourly is fine: every job is safe to repeat).
#   release_uncollected   after the pick-up window every pre-order still held is released (the money stays in the wallet)
#   expire_points         loyalty points older than the expiry months are removed
#   stock_alerts          one APP notice a day to the Owner: items at or below the reorder level, expired and expiring items
#   deliver               sends pending WhatsApp / e-mail rows
#   purge_old             ONE-YEAR RETENTION: wallet history, sales, notices, audit and stock movements older than a year are deleted; each wallet gets ONE "balance brought forward" row
#                         so the balance (which never expires) still equals the sum of its ledger
#   check_wallets         reports any wallet whose balance differs from its ledger (should always be empty)
from datetime import datetime, timedelta, timezone

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import canteen as M
from app.models.business import Business, BusinessUser
from app.services import canteen_core as K, canteen_rules as R, canteen_sales as CS, canteen_notify as N, canteen_wallet as W, retention as RET


def canteen_businesses(db: Session):
    return db.query(Business).filter(Business.business_type_code == "school_canteen").all()


def stock_alerts(db: Session, business_id, today) -> int:
    """One notice per day to the Owner (deduplicated): low stock, expired and expiring items."""
    owner = db.query(BusinessUser).filter_by(business_id=business_id, role=K.OWNER).first()
    if not owner:
        return 0
    items = {i.id: i for i in db.query(M.CanteenItem).filter_by(business_id=business_id, active=True).all()}
    low = sorted({items[v.item_id].name for v in db.query(M.CanteenStockLevel).filter_by(business_id=business_id).all() if v.item_id in items and R.needs_reorder(v.qty, items[v.item_id].reorder_level)})
    expired = sorted(i.name for i in items.values() if R.is_expired(i.expiry_date, today))
    soon = sorted(i.name for i in items.values() if R.expiring_soon(i.expiry_date, today, 14) and not R.is_expired(i.expiry_date, today))
    n = 0
    for tpl, title, names in (("LOW_STOCK", "Low stock", low), ("EXPIRED", "Expired items", expired), ("EXPIRING", "Expiring soon", soon)):
        if names and N.enqueue(db, business_id, "APP", "USER", owner.id, tpl, title, ", ".join(names[:12]) + (f" and {len(names) - 12} more" if len(names) > 12 else ""), dedupe_key=f"{tpl}:{today.isoformat()}"):
            n += 1
    return n


def purge_old(db: Session, business_id, today) -> dict:
    cutoff_day = RET.retention_start(today)
    cutoff = datetime(cutoff_day.year, cutoff_day.month, cutoff_day.day, tzinfo=R.EAT)
    out = {}
    old = db.query(M.CanteenWalletTxn).filter(M.CanteenWalletTxn.business_id == business_id, M.CanteenWalletTxn.created_at < cutoff, ~M.CanteenWalletTxn.client_id.like("bf:%")).all()
    by_student = {}
    for t in old:
        by_student.setdefault(t.student_id, []).append(t)
    for sid, rows in by_student.items():
        prev = db.query(M.CanteenWalletTxn).filter_by(business_id=business_id, student_id=sid).filter(M.CanteenWalletTxn.client_id.like("bf:%")).all()
        total = sum(R.cents(r.amount) for r in rows) + sum(R.cents(p.amount) for p in prev)
        for p in prev:
            db.delete(p)
        for r in rows:
            db.delete(r)
        db.flush()
        db.add(M.CanteenWalletTxn(business_id=business_id, student_id=sid, client_id=f"bf:{sid}:{cutoff_day.isoformat()}", kind="ADJUST", amount=R.money(total), balance_after=R.money(total), note="Balance brought forward",
                                  actor_type="SYSTEM", actor_name="System", created_at=cutoff - timedelta(seconds=1)))
    out["wallet_rows"] = len(old)
    day_cut = cutoff_day
    out["sales"] = db.query(M.CanteenSale).filter(M.CanteenSale.business_id == business_id, M.CanteenSale.trading_day < day_cut).delete(synchronize_session=False)
    out["item_days"] = db.query(M.CanteenItemDay).filter(M.CanteenItemDay.business_id == business_id, M.CanteenItemDay.day < day_cut).delete(synchronize_session=False)
    out["stock_moves"] = db.query(M.CanteenStockLedger).filter(M.CanteenStockLedger.business_id == business_id, M.CanteenStockLedger.created_at < cutoff).delete(synchronize_session=False)
    out["notices"] = db.query(M.CanteenOutbox).filter(M.CanteenOutbox.business_id == business_id, M.CanteenOutbox.created_at < cutoff).delete(synchronize_session=False)
    out["audit"] = db.query(M.CanteenAudit).filter(M.CanteenAudit.business_id == business_id, M.CanteenAudit.created_at < cutoff).delete(synchronize_session=False)
    out["shifts"] = db.query(M.CanteenShift).filter(M.CanteenShift.business_id == business_id, M.CanteenShift.day < day_cut).delete(synchronize_session=False)
    out["preorders"] = db.query(M.CanteenPreorder).filter(M.CanteenPreorder.business_id == business_id, M.CanteenPreorder.pickup_day < day_cut, M.CanteenPreorder.status != "HELD").delete(synchronize_session=False)
    out["loyalty"] = db.query(M.CanteenLoyaltyTxn).filter(M.CanteenLoyaltyTxn.business_id == business_id, M.CanteenLoyaltyTxn.created_at < cutoff, M.CanteenLoyaltyTxn.remaining == 0).delete(synchronize_session=False)
    out["queries"] = db.query(M.CanteenQuery).filter(M.CanteenQuery.business_id == business_id, M.CanteenQuery.created_at < cutoff, M.CanteenQuery.status == "ANSWERED").delete(synchronize_session=False)
    out["topup_approvals"] = db.query(M.CanteenTopupApproval).filter(M.CanteenTopupApproval.business_id == business_id, M.CanteenTopupApproval.created_at < cutoff, M.CanteenTopupApproval.status != "PENDING").delete(synchronize_session=False)
    return out


def run_all(db: Session, now=None) -> dict:
    now = now or K.now()
    today = R.eat_day(now)
    res = {"businesses": 0, "released": 0, "points_expired": 0, "alerts": 0, "purged": {}, "wallet_mismatches": 0}
    for b in canteen_businesses(db):
        res["businesses"] += 1
        res["released"] += CS.release_uncollected(db, b.id, now)
        res["points_expired"] += CS.expire_points(db, b.id, now)
        res["alerts"] += stock_alerts(db, b.id, today)
        res["purged"][str(b.id)] = purge_old(db, b.id, today)
        res["wallet_mismatches"] += len(W.reconcile(db, b.id))
        db.commit()
    res["delivered"] = N.deliver_pending(db)
    db.commit()
    return res
