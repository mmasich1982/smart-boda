# backend/app/services/canteen_reports.py
# SMART BIZNA RELEASE 5.5 build 2: THE SERVER CALCULATES NO REPORT. Every report is worked out on the Owner's phone from the records it keeps (rider-app offline/reports.js).
# What is left here: the plain records the phone asks for (no totals, no grouping), the current stock list, the parent queries list and the shift close.
from datetime import date, datetime, timedelta

from sqlalchemy import func, or_
from sqlalchemy.orm import Session

from app.models import canteen as M
from app.services import canteen_core as K, canteen_rules as R, canteen_copy as CP


def _bounds(frm, to):
    """[start, end) in East Africa Time for the days frm..to, as timezone-aware datetimes (compared with timestamptz columns)."""
    return datetime(frm.year, frm.month, frm.day, tzinfo=R.EAT), datetime(to.year, to.month, to.day, tzinfo=R.EAT) + timedelta(days=1)


# ------------------------------------------------------------------------------------------------- records for the Owner's phone
PAGE = 500
# kind: (model, fields sent, columns that change after the row is made). Nothing secret is listed: no PIN, key or session field is ever sent.
RECORDS = {
    "outlets": (M.CanteenOutlet, "id name level active", None),
    "students": (M.CanteenStudent, "id admission_no full_name class_name level status wallet_balance held_amount loyalty_points", None),
    "suppliers": (M.CanteenSupplier, "id name phone email contact_person active", None),
    "sales": (M.CanteenSale, "id outlet_id student_id user_name receipt_no payment_method items total status trading_at trading_day", ("voided_at",)),
    "wallet": (M.CanteenWalletTxn, "id student_id kind amount balance_after outlet_id receipt_no received_from handed_over_by handover_receipt_no note actor_name created_at", ()),
    "preorders": (M.CanteenPreorder, "id outlet_id student_id collection_no ordered_by_name pickup_day total status created_at", ("accepted_at", "closed_at")),
    "queries": (M.CanteenQuery, "id student_id message status answer created_at", ("answered_at",)),
    "shifts": (M.CanteenShift, "id outlet_id user_name day sales_cash_expected topup_cash_expected counted_cash variance note closed_at", ()),
    "notices": (M.CanteenOutbox, "id channel recipient_type address template title status created_at", ("sent_at", "read_at")),
    "orders": (M.CanteenPurchaseOrder, "id outlet_id supplier_name po_no total status sent_via created_at", ("sent_at",)),
    "audit": (M.CanteenAudit, "id actor_name action entity detail created_at", ()),
}


def _plain(v):
    if v is None or isinstance(v, (bool, int, float, str, list, dict)):
        return v
    if isinstance(v, (date, datetime)):
        return v.isoformat()
    return float(v) if v.__class__.__name__ == "Decimal" else str(v)


def records(db: Session, bid, kind: str, since: datetime = None, offset: int = 0) -> dict:
    """One page of one kind of record, oldest first. `since` limits dated records to those made or changed from then on."""
    if kind not in RECORDS:
        raise K.CanteenError("NO_SUCH_RECORDS", "Unknown records.", 404)
    model, fields, changes = RECORDS[kind]
    q = db.query(model).filter(model.business_id == bid)
    order = [model.id]
    if changes is not None:
        made = model.closed_at if kind == "shifts" else model.created_at
        if since is not None:
            q = q.filter(or_(made >= since, *[getattr(model, c) >= since for c in changes]))
        order = [made, model.id]
    rows = q.order_by(*order).offset(max(offset, 0)).limit(PAGE + 1).all()
    out = {"rows": [{f: _plain(getattr(r, f)) for f in fields.split()} for r in rows[:PAGE]], "more": len(rows) > PAGE,
           "business_id": str(bid), "server_time": K.now().isoformat()}
    if kind == "students":
        out["low_balance_alert"] = float(K.settings_of(db, bid).low_balance_alert or 0)
    return out


# ------------------------------------------------------------------------------------------------- current lists (not reports)
def stock_levels(db: Session, bid, outlet_id=None) -> dict:
    """What is on the shelves now, as the Owner's phone last sent it (no totals are worked out)."""
    names = {i.id: i.name for i in db.query(M.CanteenItem).filter_by(business_id=bid).all()}
    outlets = {o.id: o.name for o in db.query(M.CanteenOutlet).filter_by(business_id=bid).all()}
    rows = [{"outlet": outlets.get(v.outlet_id, "?"), "item": names[v.item_id], "qty": float(v.qty), "avg_cost": float(v.avg_cost)} for v in CP.levels(db, bid, outlet_id) if v.item_id in names]
    cols = [("outlet", "Outlet"), ("item", "Item"), ("qty", "Qty"), ("avg_cost", "Avg cost")]
    return {"title": "Stock levels", "columns": [{"key": k, "label": v} for k, v in cols], "rows": sorted(rows, key=lambda r: (r["outlet"], r["item"])), "totals": {}}


def queries(db: Session, bid) -> list:
    names = {s.id: s.full_name for s in db.query(M.CanteenStudent).filter_by(business_id=bid).all()}
    return [{"when": q.created_at.isoformat(), "student": names.get(q.student_id, "?"), "about": f"{q.ref_type} {q.ref_id}", "message": q.message, "status": q.status, "answer": q.answer}
            for q in db.query(M.CanteenQuery).filter_by(business_id=bid).order_by(M.CanteenQuery.created_at.desc()).limit(200).all()]


# ------------------------------------------------------------------------------------------------- shift close
def shift_summary(db: Session, bid, outlet_id, bu, day=None) -> dict:
    """Expected cash for a person's shift: CASH canteen sales + CASH top-ups they recorded that day (two lines, as the school wants both counted)."""
    day = day or R.eat_day(K.now())
    sales = db.query(func.coalesce(func.sum(M.CanteenSale.total), 0)).filter(M.CanteenSale.business_id == bid, M.CanteenSale.outlet_id == outlet_id, M.CanteenSale.trading_day == day,
                                                                             M.CanteenSale.payment_method == "CASH", M.CanteenSale.status == "active", M.CanteenSale.user_id == bu.id).scalar()
    tops = db.query(func.coalesce(func.sum(M.CanteenWalletTxn.amount), 0)).filter(M.CanteenWalletTxn.business_id == bid, M.CanteenWalletTxn.kind == "TOPUP", M.CanteenWalletTxn.outlet_id == outlet_id,
                                                                                  M.CanteenWalletTxn.receiving_user_id == bu.id, M.CanteenWalletTxn.created_at >= _bounds(day, day)[0], M.CanteenWalletTxn.created_at < _bounds(day, day)[1]).scalar()
    return {"day": day.isoformat(), "sales_cash": float(sales), "topup_cash": float(tops), "expected": R.money(R.cents(sales) + R.cents(tops))}


def close_shift(db: Session, bid, bu, body: dict, actor: K.Actor, commit=True) -> dict:
    if db.query(M.CanteenShift.id).filter_by(business_id=bid, client_id=body["client_id"]).first():
        return {"status": "duplicate"}
    K.outlet_of(db, bid, body["outlet_id"], K.perm_of(db, bu))
    sm = shift_summary(db, bid, body["outlet_id"], bu)
    counted = R.cents(body.get("counted_cash"))
    if counted < 0:
        raise K.CanteenError("BAD_AMOUNT", "Enter the cash counted.", 422)
    exp = R.cents(sm["expected"])
    sh = M.CanteenShift(business_id=bid, outlet_id=body["outlet_id"], user_id=bu.id, user_name=actor.name, client_id=body["client_id"], day=R.eat_day(K.now()),
                        sales_cash_expected=sm["sales_cash"], topup_cash_expected=sm["topup_cash"], counted_cash=R.money(counted), variance=R.money(counted - exp), note=(body.get("note") or "")[:200] or None)
    db.add(sh)
    K.audit(db, bid, actor, "SHIFT_CLOSE", "canteen_shift", body["client_id"], {"expected": sm["expected"], "counted": R.money(counted)})
    if commit:
        db.commit()
    return {"status": "closed", "expected": sm["expected"], "counted": R.money(counted), "variance": R.money(counted - exp)}
