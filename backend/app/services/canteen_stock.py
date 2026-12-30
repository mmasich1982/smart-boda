# backend/app/services/canteen_stock.py
# SMART BIZNA RELEASE 5.5 build 2 step 4: suggested purchase orders. Quantities are read from the copy the Owner's phone sends; receiving, write-off and
# counting happen on the phones.
from collections import defaultdict
from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from app.models import canteen as M
from app.services import canteen_core as K, canteen_rules as R, canteen_copy as CP


# ------------------------------------------------------------------------------------------------- suggested purchase order
def suggest_orders(db: Session, business_id, outlet_id) -> list:
    """Items at or below their reorder level, grouped by supplier, each with the item's reorder quantity and the supplier's buying price. An item with no supplier goes to the group 'No supplier'.
    Each group carries the text that can be shared. Nothing is saved or sent here."""
    outlet = K.outlet_of(db, business_id, outlet_id)
    sup = {s.id: s for s in db.query(M.CanteenSupplier).filter_by(business_id=business_id, active=True).all()}
    units = {u.id: u.name for u in db.query(M.CanteenUnit).filter_by(business_id=business_id).all()}
    levels = {v.item_id: v for v in CP.levels(db, business_id, outlet.id)}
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
