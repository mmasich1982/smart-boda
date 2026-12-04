# backend/app/services/canteen_stock.py
# SMART BIZNA RELEASE 5.0 (School Canteen): receiving stock, write-offs, transfers between outlets, stock counts and the suggested purchase order.
# Every change goes through canteen_core.stock_move (the append-only ledger). A stock count's variance is posted only by the Owner (a one-off OPENING-stock count may also be posted by the Smart Bizna Admin).
from collections import defaultdict
from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from app.models import canteen as M
from app.services import canteen_core as K, canteen_rules as R


def _dup(db, business_id, ref_type, client_id):
    return db.query(M.CanteenStockLedger.id).filter_by(business_id=business_id, ref_type=ref_type, ref_id=client_id).first() is not None


def receive(db: Session, business_id, bu, body: dict, actor: K.Actor, commit=True) -> dict:
    """body: client_id, outlet_id, supplier_id?, lines [{item_id, qty, unit_cost}], expiry_date?"""
    perm = K.perm_of(db, bu) if bu else None
    if perm:
        perm.need("can_receive_stock")
    outlet = K.outlet_of(db, business_id, body["outlet_id"], perm)
    if _dup(db, business_id, "RECEIVE", body["client_id"]):
        return {"status": "duplicate", "client_id": body["client_id"]}
    if not body.get("lines"):
        raise K.CanteenError("EMPTY", "Add at least one item.", 422)
    for ln in body["lines"]:
        it = db.query(M.CanteenItem).filter_by(id=ln["item_id"], business_id=business_id).first()
        if not it:
            raise K.CanteenError("ITEM_NOT_FOUND", "An item was not found.", 404)
        if R.qty(ln["qty"]) <= 0 or Decimal(str(ln.get("unit_cost", -1))) < 0:
            raise K.CanteenError("BAD_QTY", "Enter a quantity above zero and a buying price.", 422)
        K.stock_move(db, business_id, outlet.id, it.id, M.ST_RECEIVE, ln["qty"], ln["unit_cost"], actor, "RECEIVE", body["client_id"], body.get("supplier_id"))
        if body.get("expiry_date"):
            it.expiry_date = body["expiry_date"]                                # ONE expiry date per item: the latest delivery's date
        ps = db.query(M.CanteenItemSupplier).filter_by(item_id=it.id, supplier_id=body["supplier_id"]).first() if body.get("supplier_id") else None
        if ps:
            ps.buy_price = Decimal(str(ln["unit_cost"]))
    K.audit(db, business_id, actor, "STOCK_RECEIVE", "canteen_stock_ledger", body["client_id"], {"lines": len(body["lines"]), "outlet": str(outlet.id)})
    if commit:
        db.commit()
    return {"status": "recorded", "client_id": body["client_id"]}


def write_off(db: Session, business_id, bu, body: dict, actor: K.Actor, commit=True) -> dict:
    perm = K.perm_of(db, bu)
    perm.need("can_writeoff")
    outlet = K.outlet_of(db, business_id, body["outlet_id"], perm)
    if _dup(db, business_id, "WRITE_OFF", body["client_id"]):
        return {"status": "duplicate"}
    q = R.qty(body["qty"])
    if q <= 0 or not (body.get("reason") or "").strip():
        raise K.CanteenError("BAD_WRITEOFF", "Enter a quantity above zero and the reason (damaged, expired, lost).", 422)
    lv = K.stock_level(db, business_id, outlet.id, body["item_id"])
    if Decimal(str(lv.qty)) < q:
        raise K.CanteenError("NOT_ENOUGH_STOCK", "There is less stock than this write-off.")
    _, cost = K.stock_move(db, business_id, outlet.id, body["item_id"], M.ST_WRITE_OFF, -q, None, actor, "WRITE_OFF", body["client_id"], note=body["reason"].strip()[:200])
    K.audit(db, business_id, actor, "WRITE_OFF", "canteen_item", body["item_id"], {"qty": float(q), "reason": body["reason"], "value": R.money(R.cogs_cents(q, cost))})
    if commit:
        db.commit()
    return {"status": "recorded", "value": R.money(R.cogs_cents(q, cost))}


def transfer(db: Session, business_id, body: dict, actor: K.Actor, commit=True) -> dict:
    if not (actor.is_owner_or_admin):
        raise K.CanteenError("OWNER_ONLY", "Only the Owner can move stock between outlets.", 403)
    a, b = K.outlet_of(db, business_id, body["from_outlet_id"]), K.outlet_of(db, business_id, body["to_outlet_id"])
    if a.id == b.id:
        raise K.CanteenError("SAME_OUTLET", "Choose two different outlets.", 422)
    if _dup(db, business_id, "TRANSFER", body["client_id"]):
        return {"status": "duplicate"}
    for ln in body["lines"]:
        q = R.qty(ln["qty"])
        lv = K.stock_level(db, business_id, a.id, ln["item_id"])
        if q <= 0 or Decimal(str(lv.qty)) < q:
            raise K.CanteenError("NOT_ENOUGH_STOCK", "There is not enough stock to move.")
        _, cost = K.stock_move(db, business_id, a.id, ln["item_id"], M.ST_TRANSFER_OUT, -q, None, actor, "TRANSFER", body["client_id"], note=f"To {b.name}")
        K.stock_move(db, business_id, b.id, ln["item_id"], M.ST_TRANSFER_IN, q, cost, actor, "TRANSFER", body["client_id"], note=f"From {a.name}")
    K.audit(db, business_id, actor, "TRANSFER", "canteen_outlet", a.id, {"to": str(b.id), "lines": len(body["lines"])})
    if commit:
        db.commit()
    return {"status": "recorded"}


# ------------------------------------------------------------------------------------------------- counts
def create_count(db: Session, business_id, bu, outlet_id, actor: K.Actor, opening_stock=False, commit=True) -> M.CanteenStockCount:
    if bu is not None:
        perm = K.perm_of(db, bu)
        perm.need("can_count")
        K.outlet_of(db, business_id, outlet_id, perm)
    else:
        K.outlet_of(db, business_id, outlet_id)
    c = M.CanteenStockCount(business_id=business_id, outlet_id=outlet_id, opening_stock=bool(opening_stock), created_by=actor.name)
    db.add(c)
    db.flush()
    K.audit(db, business_id, actor, "COUNT_CREATE", "canteen_stock_count", c.id)
    if commit:
        db.commit()
    return c


def enter_lines(db: Session, business_id, count_id, lines, actor: K.Actor, commit=True) -> int:
    c = db.query(M.CanteenStockCount).filter_by(id=count_id, business_id=business_id).first()
    if not c:
        raise K.CanteenError("NOT_FOUND", "Count not found.", 404)
    if c.status != "OPEN":
        raise K.CanteenError("COUNT_CLOSED", "This count is already posted or cancelled.")
    for ln in lines:
        row = db.query(M.CanteenStockCountLine).filter_by(count_id=c.id, item_id=ln["item_id"]).first() or M.CanteenStockCountLine(count_id=c.id, item_id=ln["item_id"])
        row.counted_qty = R.qty(ln["counted_qty"])
        if ln.get("unit_cost") is not None:
            row.unit_cost = Decimal(str(ln["unit_cost"]))
        db.add(row)
    if commit:
        db.commit()
    return len(lines)


def post_count(db: Session, business_id, count_id, actor: K.Actor, commit=True) -> dict:
    """Posts every variance as a COUNT_ADJ movement (an opening-stock count posts OPENING at the entered cost). Owner only; the Smart Bizna Admin only for an opening-stock count."""
    c = db.query(M.CanteenStockCount).filter(M.CanteenStockCount.id == count_id, M.CanteenStockCount.business_id == business_id).with_for_update().first()
    if not c:
        raise K.CanteenError("NOT_FOUND", "Count not found.", 404)
    if not (actor.is_owner or (actor.is_admin and c.opening_stock)):
        raise K.CanteenError("OWNER_ONLY", "The Owner approves a stock count.", 403)
    if c.status != "OPEN":
        return {"status": c.status.lower()}
    moved = 0
    for ln in db.query(M.CanteenStockCountLine).filter_by(count_id=c.id).all():
        if ln.counted_qty is None:
            continue
        lv = K.stock_level(db, business_id, c.outlet_id, ln.item_id)
        ln.system_qty = lv.qty
        var = R.count_variance(lv.qty, ln.counted_qty)
        if c.opening_stock:
            if var > 0:
                K.stock_move(db, business_id, c.outlet_id, ln.item_id, M.ST_OPENING, var, ln.unit_cost or 0, actor, "COUNT", c.id, note="Opening stock")
                moved += 1
        elif var != 0:
            K.stock_move(db, business_id, c.outlet_id, ln.item_id, M.ST_COUNT_ADJ, var, None, actor, "COUNT", c.id, note="Stock count")
            moved += 1
    c.status, c.posted_by, c.posted_at = "POSTED", actor.name, K.now()
    K.audit(db, business_id, actor, "COUNT_POST", "canteen_stock_count", c.id, {"adjusted": moved, "opening": c.opening_stock})
    if commit:
        db.commit()
    return {"status": "posted", "adjusted": moved}


# ------------------------------------------------------------------------------------------------- suggested purchase order
def suggest_orders(db: Session, business_id, outlet_id) -> list:
    """Items at or below their reorder level, grouped by supplier, each with the item's reorder quantity and the supplier's buying price. An item with no supplier goes to the group 'No supplier'.
    Each group carries the text that can be shared. Nothing is saved or sent here."""
    outlet = K.outlet_of(db, business_id, outlet_id)
    sup = {s.id: s for s in db.query(M.CanteenSupplier).filter_by(business_id=business_id, active=True).all()}
    units = {u.id: u.name for u in db.query(M.CanteenUnit).filter_by(business_id=business_id).all()}
    levels = {v.item_id: v for v in db.query(M.CanteenStockLevel).filter_by(outlet_id=outlet.id).all()}
    groups = defaultdict(list)
    for it in db.query(M.CanteenItem).filter_by(business_id=business_id, active=True).all():
        if not R.audience_ok(it.audience, outlet.level):
            continue
        now_q = Decimal(str(levels[it.id].qty)) if it.id in levels else Decimal(0)
        if not R.needs_reorder(now_q, it.reorder_level):
            continue
        q = R.suggest_order_qty(now_q, it.reorder_level, it.reorder_qty)
        links = db.query(M.CanteenItemSupplier).filter_by(item_id=it.id).order_by(M.CanteenItemSupplier.preferred.desc(), M.CanteenItemSupplier.buy_price).all()
        link = links[0] if links else None
        price = Decimal(str(link.buy_price)) if link else Decimal(str(levels[it.id].avg_cost)) if it.id in levels else Decimal(0)
        groups[link.supplier_id if link else None].append({"item_id": str(it.id), "name": it.name, "qty": float(q), "unit": units.get(it.unit_id, ""), "buy_price": float(price),
                                                           "amount": R.money(R.cogs_cents(q, price)), "in_stock": float(now_q)})
    out = []
    for sid, lines in groups.items():
        s = sup.get(sid)
        total = round(sum(l["amount"] for l in lines), 2)
        out.append({"supplier_id": str(sid) if sid else None, "supplier_name": s.name if s else "No supplier", "email": s.email if s else None, "phone": s.phone if s else None,
                    "lines": sorted(lines, key=lambda l: l["name"]), "total": total, "text": order_text(s.name if s else "", outlet.name, lines, total)})
    return sorted(out, key=lambda g: (g["supplier_id"] is None, g["supplier_name"].lower()))


def order_text(supplier_name, outlet_name, lines, total) -> str:
    rows = "\n".join(f"- {l['name']}: {l['qty']:g} {l['unit']}".rstrip() + (f" @ KSh {l['buy_price']:,.2f}" if l["buy_price"] else "") for l in sorted(lines, key=lambda l: l["name"]))
    return f"Purchase order{(' for ' + supplier_name) if supplier_name else ''}\nDeliver to: {outlet_name}\n{rows}\nEstimated total: KSh {total:,.2f}\nPlease confirm availability and delivery date."


def save_order(db: Session, business_id, body: dict, actor: K.Actor, commit=True) -> M.CanteenPurchaseOrder:
    s = K.settings_of(db, business_id, lock=True)
    n = (db.query(M.CanteenPurchaseOrder).filter_by(business_id=business_id).count() or 0) + 1
    po = M.CanteenPurchaseOrder(business_id=business_id, outlet_id=body.get("outlet_id"), supplier_id=body.get("supplier_id"), supplier_name=body.get("supplier_name"), po_no=f"PO-{n:05d}",
                                lines=body["lines"], total=Decimal(str(body.get("total") or 0)), created_by=actor.name)
    db.add(po)
    db.flush()
    K.audit(db, business_id, actor, "PO_SAVE", "canteen_purchase_order", po.id)
    if commit:
        db.commit()
    return po


def mark_shared(db: Session, po: M.CanteenPurchaseOrder, actor: K.Actor, commit=True):
    po.status, po.sent_via, po.sent_at = "SHARED", "TEXT", K.now()
    K.audit(db, po.business_id, actor, "PO_SHARED", "canteen_purchase_order", po.id)
    if commit:
        db.commit()


def send_order_email(db: Session, po: M.CanteenPurchaseOrder, to, text, actor: K.Actor, confirm: bool, cc=None, commit=True) -> dict:
    """E-mail a purchase order. NEVER automatic: needs confirm=True (the Owner tapped Send after the preview). If the mail account is not set up, a mailto link is returned instead."""
    from urllib.parse import quote
    from app.services import canteen_notify as N
    if not confirm:
        raise K.CanteenError("CONFIRM_REQUIRED", "Preview the order and tap Send to e-mail it.", 422)
    if not to or "@" not in to:
        raise K.CanteenError("NO_EMAIL", "This supplier has no e-mail address.", 422)
    subject = f"Purchase order {po.po_no}"
    mailto = f"mailto:{to}?subject={quote(subject)}&body={quote(text)}"
    try:
        N.send_email(to, subject, text, cc)
    except Exception as e:                                                   # noqa: BLE001 - not set up or refused: the Owner can still send from their own mail app
        db.add(M.CanteenOutbox(business_id=po.business_id, channel="EMAIL", recipient_type="EMAIL", address=to, template="PO_EMAIL", title=subject, body=text, status="FAILED", last_error=str(e)[:200]))
        K.audit(db, po.business_id, actor, "PO_EMAIL_FAILED", "canteen_purchase_order", po.id, {"error": str(e)[:120]})
        if commit:
            db.commit()
        return {"status": "mailto_fallback", "mailto": mailto}
    po.status, po.sent_via, po.sent_to, po.sent_at = "EMAILED", "EMAIL", to, K.now()
    db.add(M.CanteenOutbox(business_id=po.business_id, channel="EMAIL", recipient_type="EMAIL", address=to, template="PO_EMAIL", title=subject, body=text, status="SENT", provider="smtp", sent_at=K.now()))
    K.audit(db, po.business_id, actor, "PO_EMAILED", "canteen_purchase_order", po.id, {"to": to})
    if commit:
        db.commit()
    return {"status": "sent"}
