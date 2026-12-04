# backend/app/services/canteen_reports.py
# SMART BIZNA RELEASE 5.0 (School Canteen): the reports. Every report answers {title, columns:[{key,label}], rows:[...], totals:{...}} so one table viewer shows them all (phone and admin console).
# Sales reports read canteen_sale (kept one year, voided sales left out); stock reports read the ledger and levels; wallet reports read the append-only wallet ledger.
# Profit = canteen sales income (wallet spent, cash, M-Pesa, card; Lipa Later only when paid is handled by the Smart Bizna money rules) - cost of goods - write-offs; a wallet TOP-UP is never income.
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import canteen as M
from app.services import canteen_core as K, canteen_rules as R

NAMES = ("sales-by-item", "sales-by-category", "sales-by-outlet", "sales-by-user", "best-sellers", "slow-movers", "stock-levels", "stock-valuation", "low-stock", "expiring", "expired", "write-offs",
         "stock-movements", "variance", "wallet-liability", "wallet-topups", "wallet-statement", "topup-cash-trail", "low-balances", "loyalty", "preorders", "queries", "profit", "shift-closes", "audit")


def _t(title, cols, rows, totals=None):
    return {"title": title, "columns": [{"key": k, "label": l} for k, l in cols], "rows": rows, "totals": totals or {}}


def _bounds(frm, to):
    """[start, end) in East Africa Time for the days frm..to, as timezone-aware datetimes (compared with timestamptz columns)."""
    from datetime import datetime
    return datetime(frm.year, frm.month, frm.day, tzinfo=R.EAT), datetime(to.year, to.month, to.day, tzinfo=R.EAT) + timedelta(days=1)


def _range(frm, to):
    to = to or R.eat_day(K.now())
    return (frm or to - timedelta(days=29)), to


def _sales(db, bid, outlet_id, frm, to):
    q = db.query(M.CanteenSale).filter(M.CanteenSale.business_id == bid, M.CanteenSale.status == "active", M.CanteenSale.trading_day >= frm, M.CanteenSale.trading_day <= to)
    if outlet_id:
        q = q.filter(M.CanteenSale.outlet_id == outlet_id)
    return q.all()


def _names(db, bid):
    return ({i.id: i for i in db.query(M.CanteenItem).filter_by(business_id=bid).all()}, {c.id: c.name for c in db.query(M.CanteenCategory).filter_by(business_id=bid).all()},
            {o.id: o.name for o in db.query(M.CanteenOutlet).filter_by(business_id=bid).all()})


def run(db: Session, business_id, name, outlet_id=None, frm=None, to=None, student_id=None) -> dict:
    if name not in NAMES:
        raise K.CanteenError("NO_SUCH_REPORT", "Unknown report.", 404)
    frm, to = _range(frm, to)
    items, cats, outlets = _names(db, business_id)
    today = R.eat_day(K.now())
    f = globals()["_r_" + name.replace("-", "_")]
    return f(db, business_id, outlet_id, frm, to, items, cats, outlets, today, student_id)


def _agg_items(sales):
    a = defaultdict(lambda: {"qty": Decimal(0), "amount": 0, "cogs": 0})
    for s in sales:
        for l in s.items:
            r = a[l["item_id"]]
            r["qty"] += Decimal(str(l["qty"]))
            r["amount"] += R.cents(l["amount"])
            r["cogs"] += R.cogs_cents(l["qty"], l["unit_cost"])
    return a


def _r_sales_by_item(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    a = _agg_items(_sales(db, bid, oid, frm, to))
    rows = sorted(({"item": next((i.name for k, i in items.items() if str(k) == iid), "?"), "qty": float(v["qty"]), "amount": R.money(v["amount"]), "cost": R.money(v["cogs"]), "margin": R.money(v["amount"] - v["cogs"])} for iid, v in a.items()), key=lambda r: -r["amount"])
    return _t("Sales by item", [("item", "Item"), ("qty", "Qty"), ("amount", "Sales (KSh)"), ("cost", "Cost (KSh)"), ("margin", "Margin (KSh)")], rows,
              {"amount": round(sum(r["amount"] for r in rows), 2), "margin": round(sum(r["margin"] for r in rows), 2)})


def _r_sales_by_category(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    agg = defaultdict(lambda: [Decimal(0), 0])
    for iid, v in _agg_items(_sales(db, bid, oid, frm, to)).items():
        it = next((i for k, i in items.items() if str(k) == iid), None)
        c = cats.get(it.category_id, "Uncategorised") if it else "Uncategorised"
        agg[c][0] += v["qty"]
        agg[c][1] += v["amount"]
    rows = [{"category": c, "qty": float(q), "amount": R.money(a)} for c, (q, a) in sorted(agg.items(), key=lambda x: -x[1][1])]
    return _t("Sales by category", [("category", "Category"), ("qty", "Qty"), ("amount", "Sales (KSh)")], rows, {"amount": round(sum(r["amount"] for r in rows), 2)})


def _r_sales_by_outlet(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    agg = defaultdict(lambda: [0, 0, 0])
    for s in _sales(db, bid, None, frm, to):
        a = agg[s.outlet_id]
        a[0] += 1
        a[1] += R.cents(s.total)
        a[2] += R.cents(s.cogs)
    rows = [{"outlet": outlets.get(o, "?"), "sales": n, "amount": R.money(a), "cost": R.money(c), "margin": R.money(a - c)} for o, (n, a, c) in agg.items()]
    return _t("Sales by outlet", [("outlet", "Outlet"), ("sales", "Sales"), ("amount", "Sales (KSh)"), ("cost", "Cost (KSh)"), ("margin", "Margin (KSh)")], rows, {"amount": round(sum(r["amount"] for r in rows), 2)})


def _r_sales_by_user(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    agg = defaultdict(lambda: [0, 0])
    for s in _sales(db, bid, oid, frm, to):
        a = agg[s.user_name or "?"]
        a[0] += 1
        a[1] += R.cents(s.total)
    rows = [{"user": u, "sales": n, "amount": R.money(a)} for u, (n, a) in sorted(agg.items(), key=lambda x: -x[1][1])]
    return _t("Sales by person", [("user", "Person"), ("sales", "Sales"), ("amount", "Sales (KSh)")], rows, {"amount": round(sum(r["amount"] for r in rows), 2)})


def _r_best_sellers(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    r = _r_sales_by_item(db, bid, oid, frm, to, items, cats, outlets, today, sid)
    r["rows"], r["title"] = sorted(r["rows"], key=lambda x: -x["qty"])[:20], "Best sellers"
    return r


def _r_slow_movers(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    sold = _agg_items(_sales(db, bid, oid, frm, to))
    lv = {}
    for v in db.query(M.CanteenStockLevel).filter_by(business_id=bid).filter(*( [M.CanteenStockLevel.outlet_id == oid] if oid else [])).all():
        lv[v.item_id] = lv.get(v.item_id, Decimal(0)) + Decimal(str(v.qty))
    rows = [{"item": i.name, "in_stock": float(lv.get(i.id, 0)), "sold": float(sold[str(i.id)]["qty"]) if str(i.id) in sold else 0} for i in items.values() if i.active and lv.get(i.id, 0) > 0]
    rows = sorted([r for r in rows if r["sold"] == 0], key=lambda r: -r["in_stock"])
    return _t("Slow movers (in stock, nothing sold in the period)", [("item", "Item"), ("in_stock", "In stock"), ("sold", "Sold")], rows)


def _levels(db, bid, oid):
    q = db.query(M.CanteenStockLevel).filter_by(business_id=bid)
    return q.filter(M.CanteenStockLevel.outlet_id == oid).all() if oid else q.all()


def _r_stock_levels(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    rows = [{"outlet": outlets.get(v.outlet_id, "?"), "item": items[v.item_id].name, "qty": float(v.qty), "avg_cost": float(v.avg_cost)} for v in _levels(db, bid, oid) if v.item_id in items]
    return _t("Stock levels", [("outlet", "Outlet"), ("item", "Item"), ("qty", "Qty"), ("avg_cost", "Avg cost")], sorted(rows, key=lambda r: (r["outlet"], r["item"])))


def _r_stock_valuation(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    rows = [{"outlet": outlets.get(v.outlet_id, "?"), "item": items[v.item_id].name, "qty": float(v.qty), "value": R.money(R.cogs_cents(max(Decimal(str(v.qty)), 0), v.avg_cost))} for v in _levels(db, bid, oid) if v.item_id in items]
    return _t("Stock valuation (average cost)", [("outlet", "Outlet"), ("item", "Item"), ("qty", "Qty"), ("value", "Value (KSh)")], rows, {"value": round(sum(r["value"] for r in rows), 2)})


def _r_low_stock(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    seen, rows = set(), []
    for v in _levels(db, bid, oid):
        it = items.get(v.item_id)
        if it and it.active and R.needs_reorder(v.qty, it.reorder_level):
            seen.add((v.outlet_id, v.item_id))
            rows.append({"outlet": outlets.get(v.outlet_id, "?"), "item": it.name, "qty": float(v.qty), "reorder_level": float(it.reorder_level), "reorder_qty": float(it.reorder_qty)})
    return _t("Low stock", [("outlet", "Outlet"), ("item", "Item"), ("qty", "Qty"), ("reorder_level", "Reorder level"), ("reorder_qty", "Reorder qty")], rows)


def _r_expiring(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    rows = sorted(({"item": i.name, "expiry_date": i.expiry_date.isoformat(), "days_left": (i.expiry_date - today).days} for i in items.values() if i.active and R.expiring_soon(i.expiry_date, today, 14)), key=lambda r: r["days_left"])
    return _t("Expiring in 14 days", [("item", "Item"), ("expiry_date", "Expiry date"), ("days_left", "Days left")], rows)


def _r_expired(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    rows = [{"item": i.name, "expiry_date": i.expiry_date.isoformat(), "days_ago": (today - i.expiry_date).days} for i in items.values() if i.active and R.is_expired(i.expiry_date, today)]
    return _t("Expired items (cannot be sold)", [("item", "Item"), ("expiry_date", "Expiry date"), ("days_ago", "Days ago")], rows)


def _ledger(db, bid, oid, frm, to, kinds=None):
    q = db.query(M.CanteenStockLedger).filter(M.CanteenStockLedger.business_id == bid, M.CanteenStockLedger.created_at >= _bounds(frm, to)[0], M.CanteenStockLedger.created_at < _bounds(frm, to)[1])
    if oid:
        q = q.filter(M.CanteenStockLedger.outlet_id == oid)
    if kinds:
        q = q.filter(M.CanteenStockLedger.kind.in_(kinds))
    return q.order_by(M.CanteenStockLedger.created_at.desc()).limit(1000).all()


def _r_write_offs(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    rows = [{"when": r.created_at.isoformat(), "outlet": outlets.get(r.outlet_id, "?"), "item": items[r.item_id].name if r.item_id in items else "?", "qty": -float(r.qty), "value": R.money(R.cogs_cents(-r.qty, r.unit_cost)),
             "reason": r.note, "by": r.actor_name} for r in _ledger(db, bid, oid, frm, to, ("WRITE_OFF",))]
    return _t("Write-offs", [("when", "When"), ("outlet", "Outlet"), ("item", "Item"), ("qty", "Qty"), ("value", "Value (KSh)"), ("reason", "Reason"), ("by", "By")], rows, {"value": round(sum(r["value"] for r in rows), 2)})


def _r_stock_movements(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    rows = [{"when": r.created_at.isoformat(), "outlet": outlets.get(r.outlet_id, "?"), "item": items[r.item_id].name if r.item_id in items else "?", "kind": r.kind, "qty": float(r.qty), "unit_cost": float(r.unit_cost),
             "qty_after": float(r.qty_after), "by": r.actor_name} for r in _ledger(db, bid, oid, frm, to)]
    return _t("Stock movements", [("when", "When"), ("outlet", "Outlet"), ("item", "Item"), ("kind", "Kind"), ("qty", "Qty"), ("unit_cost", "Cost"), ("qty_after", "Qty after"), ("by", "By")], rows)


def _r_variance(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    rows = [{"when": r.created_at.isoformat(), "outlet": outlets.get(r.outlet_id, "?"), "item": items[r.item_id].name if r.item_id in items else "?", "variance": float(r.qty), "value": R.money(R.cogs_cents(r.qty, r.unit_cost)), "by": r.actor_name}
            for r in _ledger(db, bid, oid, frm, to, ("COUNT_ADJ",))]
    return _t("Stock count variances", [("when", "When"), ("outlet", "Outlet"), ("item", "Item"), ("variance", "Variance"), ("value", "Value (KSh)"), ("by", "Posted by")], rows, {"value": round(sum(r["value"] for r in rows), 2)})


def _r_wallet_liability(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    sts = db.query(M.CanteenStudent).filter_by(business_id=bid, status="active").all()
    rows = [{"student": s.full_name, "admission_no": s.admission_no, "balance": float(s.wallet_balance), "held": float(s.held_amount)} for s in sts if s.wallet_balance]
    return _t("Wallet balances (what the school owes students)", [("student", "Student"), ("admission_no", "Adm no"), ("balance", "Balance"), ("held", "Held for pre-orders")], sorted(rows, key=lambda r: -r["balance"]),
              {"balance": round(sum(r["balance"] for r in rows), 2)})


def _txns(db, bid, frm, to, kinds=None, student_id=None):
    q = db.query(M.CanteenWalletTxn).filter(M.CanteenWalletTxn.business_id == bid, M.CanteenWalletTxn.created_at >= _bounds(frm, to)[0], M.CanteenWalletTxn.created_at < _bounds(frm, to)[1])
    if kinds:
        q = q.filter(M.CanteenWalletTxn.kind.in_(kinds))
    if student_id:
        q = q.filter(M.CanteenWalletTxn.student_id == student_id)
    return q.order_by(M.CanteenWalletTxn.created_at).all()


def _r_wallet_topups(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    names = {s.id: s.full_name for s in db.query(M.CanteenStudent).filter_by(business_id=bid).all()}
    rows = [{"when": t.created_at.isoformat(), "student": names.get(t.student_id, "?"), "amount": float(t.amount), "receipt_no": t.receipt_no, "by": t.actor_name} for t in _txns(db, bid, frm, to, ("TOPUP",))]
    return _t("Wallet top-ups (not income)", [("when", "When"), ("student", "Student"), ("amount", "Amount"), ("receipt_no", "Receipt"), ("by", "Recorded by")], rows, {"amount": round(sum(r["amount"] for r in rows), 2)})


def _r_wallet_statement(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    if not sid:
        raise K.CanteenError("STUDENT_REQUIRED", "Choose a student.", 422)
    st = K.student_of(db, bid, sid)
    rows = [{"when": t.created_at.isoformat(), "kind": t.kind, "amount": float(t.amount), "balance_after": float(t.balance_after), "receipt_no": t.receipt_no, "note": t.note} for t in _txns(db, bid, frm, to, None, sid)]
    return _t(f"Wallet statement: {st.full_name}", [("when", "When"), ("kind", "Kind"), ("amount", "Amount"), ("balance_after", "Balance"), ("receipt_no", "Receipt"), ("note", "Note")], rows, {"balance": float(st.wallet_balance)})


def _r_topup_cash_trail(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    names = {s.id: s.full_name for s in db.query(M.CanteenStudent).filter_by(business_id=bid).all()}
    rows = [{"when": t.created_at.isoformat(), "student": names.get(t.student_id, "?"), "amount": float(t.amount), "received_from": t.received_from, "handed_over_by": t.handed_over_by, "receiving_rep": t.actor_name,
             "handover_receipt_no": t.handover_receipt_no, "receipt_no": t.receipt_no} for t in _txns(db, bid, frm, to, ("TOPUP",))]
    return _t("Top-up cash trail", [("when", "When"), ("student", "Student"), ("amount", "Amount"), ("received_from", "Received from"), ("handed_over_by", "Handed over by"), ("receiving_rep", "Receiving rep"),
                                    ("handover_receipt_no", "Handover receipt"), ("receipt_no", "Receipt")], rows, {"amount": round(sum(r["amount"] for r in rows), 2)})


def _r_low_balances(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    lim = K.settings_of(db, bid).low_balance_alert
    rows = [{"student": s.full_name, "admission_no": s.admission_no, "balance": float(s.wallet_balance)} for s in db.query(M.CanteenStudent).filter_by(business_id=bid, status="active").all() if R.cents(s.wallet_balance) < R.cents(lim)]
    return _t(f"Wallets below KSh {float(lim):,.0f}", [("student", "Student"), ("admission_no", "Adm no"), ("balance", "Balance")], sorted(rows, key=lambda r: r["balance"]))


def _r_loyalty(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    rows = [{"student": s.full_name, "admission_no": s.admission_no, "points": s.loyalty_points} for s in db.query(M.CanteenStudent).filter_by(business_id=bid, status="active").all() if s.loyalty_points]
    return _t("Loyalty points held", [("student", "Student"), ("admission_no", "Adm no"), ("points", "Points")], sorted(rows, key=lambda r: -r["points"]), {"points": sum(r["points"] for r in rows)})


def _r_preorders(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    names = {s.id: s.full_name for s in db.query(M.CanteenStudent).filter_by(business_id=bid).all()}
    q = db.query(M.CanteenPreorder).filter(M.CanteenPreorder.business_id == bid, M.CanteenPreorder.pickup_day >= frm, M.CanteenPreorder.pickup_day <= to + timedelta(days=30))
    if oid:
        q = q.filter(M.CanteenPreorder.outlet_id == oid)
    rows = [{"pickup_day": p.pickup_day.isoformat(), "collection_no": p.collection_no, "student": names.get(p.student_id, "?"), "ordered_by": p.ordered_by_name, "total": float(p.total), "status": p.status} for p in q.order_by(M.CanteenPreorder.pickup_day).all()]
    return _t("Pre-orders", [("pickup_day", "Pick-up day"), ("collection_no", "Collection no"), ("student", "Student"), ("ordered_by", "Ordered by"), ("total", "Total"), ("status", "Status")], rows)


def _r_queries(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    names = {s.id: s.full_name for s in db.query(M.CanteenStudent).filter_by(business_id=bid).all()}
    rows = [{"when": q.created_at.isoformat(), "student": names.get(q.student_id, "?"), "about": f"{q.ref_type} {q.ref_id}", "message": q.message, "status": q.status, "answer": q.answer}
            for q in db.query(M.CanteenQuery).filter_by(business_id=bid).order_by(M.CanteenQuery.created_at.desc()).limit(200).all()]
    return _t("Parent queries", [("when", "When"), ("student", "Student"), ("about", "About"), ("message", "Message"), ("status", "Status"), ("answer", "Answer")], rows)


def _r_profit(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    sales = _sales(db, bid, oid, frm, to)
    by = defaultdict(int)
    for s in sales:
        by[s.payment_method] += R.cents(s.total)
    cogs = sum(R.cents(s.cogs) for s in sales)
    wo = sum(R.cogs_cents(-r.qty, r.unit_cost) for r in _ledger(db, bid, oid, frm, to, ("WRITE_OFF",)))
    lipa_unpaid = by.get("LIPA_LATER", 0)
    income = sum(v for k, v in by.items() if k != "LIPA_LATER")
    rows = [{"line": "Sales received (wallet spent, cash, M-Pesa, card)", "amount": R.money(income)}, {"line": "Lipa Later sales (income only when paid)", "amount": R.money(lipa_unpaid)},
            {"line": "Cost of goods sold", "amount": -R.money(cogs)}, {"line": "Write-offs", "amount": -R.money(wo)}, {"line": "Canteen gross profit", "amount": R.money(income - cogs - wo)}]
    return _t("Canteen profit (before expenses)", [("line", "Line"), ("amount", "KSh")], rows, {"gross_profit": R.money(income - cogs - wo)})


def _r_shift_closes(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    q = db.query(M.CanteenShift).filter(M.CanteenShift.business_id == bid, M.CanteenShift.day >= frm, M.CanteenShift.day <= to)
    if oid:
        q = q.filter(M.CanteenShift.outlet_id == oid)
    rows = [{"day": s.day.isoformat(), "outlet": outlets.get(s.outlet_id, "?"), "user": s.user_name, "expected": R.money(R.cents(s.sales_cash_expected) + R.cents(s.topup_cash_expected)), "counted": float(s.counted_cash),
             "variance": float(s.variance), "note": s.note} for s in q.order_by(M.CanteenShift.day.desc()).all()]
    return _t("Shift closes", [("day", "Day"), ("outlet", "Outlet"), ("user", "Person"), ("expected", "Expected cash"), ("counted", "Counted"), ("variance", "Variance"), ("note", "Note")], rows, {"variance": round(sum(r["variance"] for r in rows), 2)})


def _r_audit(db, bid, oid, frm, to, items, cats, outlets, today, sid):
    rows = [{"when": a.created_at.isoformat(), "actor": f"{a.actor_name or ''} ({a.actor_type})", "action": a.action, "entity": a.entity, "detail": str(a.detail)[:160] if a.detail else ""}
            for a in db.query(M.CanteenAudit).filter_by(business_id=bid).order_by(M.CanteenAudit.created_at.desc()).limit(500).all()]
    return _t("Audit trail", [("when", "When"), ("actor", "Who"), ("action", "What"), ("entity", "On"), ("detail", "Detail")], rows)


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
