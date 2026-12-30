# backend/app/services/canteen_sales.py
# SMART BIZNA RELEASE 5.0 (School Canteen): the canteen sale, its void, loyalty and pre-orders.
# RELEASE 5.5 build 2 step 4: stock is checked and counted on the phones; nothing here changes a quantity.
# A canteen sale writes, in ONE transaction: the ordinary business_sale line (so daily summaries and profit keep working), the canteen's own copy (canteen_sale),
# the wallet spend (WALLET sales only; online only), the best-seller roll-up and the loyalty points, then queues the parent's notices. Idempotent on client_id.
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Optional

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import canteen as M
from app.models.business_ops import BusinessSale
from app.services import canteen_core as K, canteen_rules as R, canteen_notify as N, canteen_copy as CP

METHODS = ("CASH", "MPESA", "CARD", "LIPA_LATER", "WALLET")


def _day(dt):
    return R.eat_day(dt)


def _lines(db, business_id, outlet: M.CanteenOutlet, raw_lines, today, price_override=None):
    """Validate the cart against the catalogue and the outlet: returns [{item, qty, price_c, amount_c, level}] or raises CanteenError."""
    shelf = CP.expiries(db, business_id, outlet.id)
    merged = {}
    for ln in raw_lines or []:
        q = R.qty(ln.get("qty"))
        if q <= 0:
            raise K.CanteenError("BAD_QTY", "Each quantity must be above zero.", 422)
        merged[str(ln["item_id"])] = merged.get(str(ln["item_id"]), Decimal(0)) + q
    if not merged:
        raise K.CanteenError("EMPTY_CART", "Add at least one item.", 422)
    items = {str(i.id): i for i in db.query(M.CanteenItem).filter(M.CanteenItem.business_id == business_id, M.CanteenItem.id.in_(list(merged))).all()}
    prices = {str(p.item_id): p.selling_price for p in db.query(M.CanteenItemPrice).filter(M.CanteenItemPrice.outlet_id == outlet.id, M.CanteenItemPrice.item_id.in_(list(merged))).all()}
    out = []
    for iid, q in merged.items():
        it = items.get(iid)
        if not it or not it.active or not R.audience_ok(it.audience, outlet.level):
            raise K.CanteenError("ITEM_NOT_SOLD", "An item in the cart is not sold at this outlet.")
        if R.is_expired(date.fromisoformat(shelf[str(it.id)]) if str(it.id) in shelf else it.expiry_date, today):
            raise K.CanteenError("ITEM_EXPIRED", f"{it.name} is past its expiry date and cannot be sold.")
        price = (price_override or {}).get(iid) if price_override else None
        price = price if price is not None else prices.get(iid)
        if price is None:
            raise K.CanteenError("NO_PRICE", f"{it.name} has no selling price at this outlet.")
        out.append({"item": it, "qty": q, "price_c": R.cents(price), "amount_c": R.cents(Decimal(str(price)) * q)})
    return out


def create_sale(db: Session, business_id, bu, body: dict, actor: K.Actor, preorder: Optional[M.CanteenPreorder] = None, commit=True) -> dict:
    """body: client_id, outlet_id, trading_at, payment_method, lines [{item_id, qty}], student_id?, offline?, customer_name/customer_phone/due_date (Lipa Later). bu = the BusinessUser selling.
    Returns {status, id, client_id, receipt_no, total, balance_after, points_earned}. Raises CanteenError."""
    cid = body["client_id"]
    old = db.query(M.CanteenSale).filter_by(business_id=business_id, client_id=cid).first()
    if old:
        return {"status": "duplicate", "id": str(old.id), "client_id": cid, "receipt_no": old.receipt_no}
    pm = (body.get("payment_method") or "").upper()
    if pm not in METHODS:
        raise K.CanteenError("BAD_METHOD", "Choose Cash, M-Pesa, Card, Lipa Later or Wallet.", 422)
    perm = K.perm_of(db, bu)
    outlet = K.outlet_of(db, business_id, body.get("outlet_id"), perm)
    when = body.get("trading_at") or K.now()
    when = when if when.tzinfo else when.replace(tzinfo=timezone.utc)
    if when > K.now() + timedelta(minutes=10):
        when = K.now()
    day = _day(when)
    override = {ln["item_id"]: ln.get("unit_price") for ln in body["lines"] if ln.get("unit_price") is not None} if preorder else None
    lines = _lines(db, business_id, outlet, body["lines"], _day(K.now()), override)
    total_c = sum(l["amount_c"] for l in lines)
    if total_c <= 0:
        raise K.CanteenError("EMPTY_CART", "The total must be above zero.", 422)
    st = None
    if pm == "WALLET" and not body.get("student_id"):
        raise K.CanteenError("STUDENT_REQUIRED", "Choose the student whose wallet pays.")
    if body.get("student_id"):
        st = K.student_of(db, business_id, body["student_id"])
        if st.status != "active":
            raise K.CanteenError("STUDENT_LEFT", "This student has left the school.")
        spent = db.query(func.coalesce(func.sum(M.CanteenSale.total), 0)).filter(M.CanteenSale.student_id == st.id, M.CanteenSale.trading_day == day, M.CanteenSale.status == "active").scalar()
        try:
            R.check_sale_limits(total_c, R.cents(spent) if pm == "WALLET" else 0, st.per_txn_limit if pm == "WALLET" else None, st.daily_limit if pm == "WALLET" else None,
                                st.blocked_item_ids, st.blocked_category_ids, [{"item_id": l["item"].id, "category_id": l["item"].category_id, "name": l["item"].name} for l in lines])
        except R.WalletError as e:
            N.limit_block(db, st, e.message, cid)
            if commit:
                db.commit()
            raise K.CanteenError(e.code, e.message)
    if pm == "LIPA_LATER":
        if len(" ".join((body.get("customer_name") or "").split())) < 2 or not body.get("customer_phone") or not body.get("due_date"):
            raise K.CanteenError("LIPA_DETAILS", "Enter the customer's name, phone and due date for Lipa Later.", 422)
    settings = K.settings_of(db, business_id)
    receipt = K.next_receipt(db, business_id)
    balance_after = None
    try:
        sale = BusinessSale(business_id=business_id, user_id=bu.id, client_id=cid, trading_at=when, total=R.money(total_c), payment_method=pm,
                            items=[{"label": l["item"].name, "amount": R.money(l["amount_c"]), "item_id": str(l["item"].id), "qty": float(l["qty"]), "unit_price": R.money(l["price_c"])} for l in lines])
        db.add(sale)
        db.flush()
        if pm == "LIPA_LATER":
            from app.models.business_lipa_later import BusinessLipaLaterRecord
            from app.routers.mobile_number import validate_mobile_number
            ok, phone, err = validate_mobile_number(body.get("customer_phone") or "")
            if not ok:
                raise K.CanteenError("LIPA_DETAILS", err or "Enter a valid customer phone number.", 422)
            db.add(BusinessLipaLaterRecord(business_id=business_id, sale_id=sale.id, business_user_id=bu.id, customer_name=" ".join(body["customer_name"].split()), customer_mobile=phone,
                                           amount=Decimal(str(sale.total)), sale_date=when, due_date=body["due_date"], status="pending"))
        if pm == "WALLET":
            if preorder:
                txn, _ = K.wallet_post(db, business_id, st.id, "SPEND_HELD", total_c, f"sale:{cid}", actor, outlet.id, receipt, "SALE", sale.id, note="Pre-order collected")
            else:
                txn, _ = K.wallet_post(db, business_id, st.id, "SPEND", total_c, f"sale:{cid}", actor, outlet.id, receipt, "SALE", sale.id)
            balance_after = float(txn.balance_after)
        cogs_c, snap = 0, []
        copy = {str(v.item_id): v for v in CP.levels(db, business_id, outlet.id)}
        for l in lines:
            cost = CP.unit_cost(db, business_id, outlet.id, l["item"].id, copy)
            c = R.cogs_cents(l["qty"], cost)
            cogs_c += c
            snap.append({"item_id": str(l["item"].id), "name": l["item"].name, "qty": float(l["qty"]), "unit_price": R.money(l["price_c"]), "unit_cost": float(cost), "amount": R.money(l["amount_c"])})
            row = db.query(M.CanteenItemDay).filter_by(outlet_id=outlet.id, item_id=l["item"].id, day=day).first()
            if not row:
                row = M.CanteenItemDay(business_id=business_id, outlet_id=outlet.id, item_id=l["item"].id, day=day, qty=Decimal(0), amount=Decimal(0))
                db.add(row)
            row.qty, row.amount = R.qty(Decimal(str(row.qty or 0)) + l["qty"]), R.money(R.cents(row.amount) + l["amount_c"])
        pts = R.points_earned(total_c, settings.loyalty_ksh_per_point) if (st and settings.loyalty_enabled) else 0
        cs = M.CanteenSale(business_id=business_id, client_id=cid, sale_id=sale.id, outlet_id=outlet.id, student_id=st.id if st else None, user_id=bu.id, user_name=actor.name, receipt_no=receipt,
                           payment_method=pm, items=snap, total=R.money(total_c), cogs=R.money(cogs_c), points_earned=pts, preorder_id=preorder.id if preorder else None, trading_at=when, trading_day=day)
        db.add(cs)
        db.flush()
        if st and pts:
            earn_points(db, st, pts, "SALE", cs.id, when, settings.loyalty_expiry_months)
        if st:
            text = ", ".join(f"{s['qty']:g} x {s['name']}" for s in snap)
            N.purchase_made(db, st, R.money(total_c), balance_after, receipt, cs.id, text)
            if pm == "WALLET" and R.crossed_low_balance(R.cents(txn.balance_after) + total_c if not preorder else R.cents(txn._before), R.cents(txn.balance_after), settings.low_balance_alert):
                N.low_balance(db, st, balance_after, cs.id)
        K.audit(db, business_id, actor, "SALE", "canteen_sale", cs.id, {"total": R.money(total_c), "pm": pm, "receipt": receipt})
        if commit:
            db.commit()
    except IntegrityError:
        db.rollback()
        old = db.query(M.CanteenSale).filter_by(business_id=business_id, client_id=cid).first()
        if old:
            return {"status": "duplicate", "id": str(old.id), "client_id": cid, "receipt_no": old.receipt_no}
        raise
    return {"status": "recorded", "id": str(cs.id), "sale_id": str(sale.id), "client_id": cid, "receipt_no": receipt, "total": R.money(total_c), "balance_after": balance_after, "points_earned": pts}


# ------------------------------------------------------------------------------------------------- loyalty
def earn_points(db, st: M.CanteenStudent, pts, ref_type, ref_id, when, expiry_months):
    st.loyalty_points = int(st.loyalty_points or 0) + pts
    db.add(M.CanteenLoyaltyTxn(business_id=st.business_id, student_id=st.id, kind="EARN", points=pts, remaining=pts, expires_at=R.expire_at(when, expiry_months or 12), ref_type=ref_type, ref_id=str(ref_id)))


def expire_points(db: Session, business_id, now=None) -> int:
    """Job: points past their 12-month (editable) expiry are removed. Returns how many points expired."""
    now = now or K.now()
    total = 0
    for e in db.query(M.CanteenLoyaltyTxn).filter(M.CanteenLoyaltyTxn.business_id == business_id, M.CanteenLoyaltyTxn.kind == "EARN", M.CanteenLoyaltyTxn.remaining > 0, M.CanteenLoyaltyTxn.expires_at <= now).all():
        st = db.query(M.CanteenStudent).filter_by(id=e.student_id).with_for_update().first()
        n = int(e.remaining)
        db.add(M.CanteenLoyaltyTxn(business_id=business_id, student_id=e.student_id, kind="EXPIRE", points=-n, remaining=0, ref_type="EARN", ref_id=str(e.id)))
        e.remaining = 0
        st.loyalty_points = max(0, int(st.loyalty_points or 0) - n)
        total += n
    return total


def redeem_points(db: Session, business_id, student_id, points, client_id, actor: K.Actor, commit=True) -> dict:
    """Points -> wallet credit (1 point = the value in settings, KSh 1 by default). First-in-first-out, oldest expiry first."""
    if points <= 0:
        raise K.CanteenError("BAD_POINTS", "Enter the points to use.", 422)
    if db.query(M.CanteenWalletTxn.id).filter_by(business_id=business_id, client_id=client_id).first():
        return {"status": "duplicate", "client_id": client_id}
    settings = K.settings_of(db, business_id)
    st = K.student_of(db, business_id, student_id, lock=True)
    rows = db.query(M.CanteenLoyaltyTxn).filter(M.CanteenLoyaltyTxn.student_id == st.id, M.CanteenLoyaltyTxn.kind == "EARN", M.CanteenLoyaltyTxn.remaining > 0).all()
    try:
        take = R.redeem_fifo([{"id": r.id, "remaining": r.remaining, "expires_at": r.expires_at} for r in rows], points)
    except R.WalletError as e:
        raise K.CanteenError(e.code, e.message)
    by_id = {r.id: r for r in rows}
    for rid, t in take:
        by_id[rid].remaining -= t
    st.loyalty_points = int(st.loyalty_points or 0) - points
    db.add(M.CanteenLoyaltyTxn(business_id=business_id, student_id=st.id, kind="REDEEM", points=-points, remaining=0, ref_type="WALLET", ref_id=client_id))
    txn, _ = K.wallet_post(db, business_id, st.id, "LOYALTY", R.points_value_c(points, settings.loyalty_point_value), client_id, actor, ref_type="LOYALTY", ref_id=client_id, note=f"{points} loyalty points")
    K.audit(db, business_id, actor, "LOYALTY_REDEEM", "canteen_student", st.id, {"points": points})
    if commit:
        db.commit()
    return {"status": "posted", "balance_after": float(txn.balance_after), "points_left": st.loyalty_points}


# ------------------------------------------------------------------------------------------------- void
def reverse_sale(db: Session, cs: M.CanteenSale, actor: K.Actor):
    """Undo a canteen sale: wallet refunded to the wallet, points taken back (the phone puts the stock back). Does NOT touch business_sale (the caller does)."""
    if cs.status == "voided":
        raise K.CanteenError("ALREADY_VOIDED", "This sale is already voided.")
    for l in cs.items:
        row = db.query(M.CanteenItemDay).filter_by(outlet_id=cs.outlet_id, item_id=l["item_id"], day=cs.trading_day).first()
        if row:
            row.qty = max(Decimal(0), Decimal(str(row.qty)) - Decimal(str(l["qty"])))
            row.amount = R.money(max(0, R.cents(row.amount) - R.cents(l["amount"])))
    if cs.payment_method == "WALLET" and cs.student_id:
        if cs.preorder_id:                                           # a collected pre-order: the money goes back to the wallet
            pass
        K.wallet_post(db, cs.business_id, cs.student_id, "ADJUST", R.cents(cs.total), f"void:{cs.client_id}", actor, cs.outlet_id, cs.receipt_no, "SALE_VOID", cs.id, note="Sale voided")
    if cs.student_id and cs.points_earned:
        st = K.student_of(db, cs.business_id, cs.student_id, lock=True)
        for e in db.query(M.CanteenLoyaltyTxn).filter_by(student_id=st.id, kind="EARN", ref_type="SALE", ref_id=str(cs.id)).all():
            back = min(int(e.remaining), cs.points_earned)
            e.remaining -= back
            st.loyalty_points = max(0, int(st.loyalty_points or 0) - back)
    cs.status, cs.voided_at, cs.voided_by = "voided", K.now(), actor.name
    K.audit(db, cs.business_id, actor, "SALE_VOID", "canteen_sale", cs.id, {"receipt": cs.receipt_no})


def on_business_void(db: Session, business_id, record, actor: K.Actor):
    """Hook called by /business/records/{id}/void: a canteen sale is reversed in full. Not a canteen sale: nothing happens."""
    cs = db.query(M.CanteenSale).filter_by(business_id=business_id, client_id=record.client_id).first()
    if cs and cs.status == "active":
        reverse_sale(db, cs, actor)


def is_canteen_sale(db: Session, business_id, client_id) -> bool:
    return db.query(M.CanteenSale.id).filter_by(business_id=business_id, client_id=client_id).first() is not None


# ------------------------------------------------------------------------------------------------- pre-orders
def _collection_no(db, business_id, day):
    n = db.query(func.count(M.CanteenPreorder.id)).filter(M.CanteenPreorder.business_id == business_id, M.CanteenPreorder.pickup_day == day).scalar() or 0
    return f"{n + 1:03d}"


def create_preorder(db: Session, business_id, bu, body: dict, actor: K.Actor, source="STAFF", commit=True) -> dict:
    """Holds the wallet amount NOW (online only); the income comes when the order is collected."""
    old = db.query(M.CanteenPreorder).filter_by(business_id=business_id, client_id=body["client_id"]).first()
    if old:
        return {"status": "duplicate", "id": str(old.id), "collection_no": old.collection_no}
    perm = K.perm_of(db, bu) if bu else None
    outlet = K.outlet_of(db, business_id, body.get("outlet_id"), perm)
    st = K.student_of(db, business_id, body["student_id"])
    today = _day(K.now())
    pickup = body["pickup_day"]
    if pickup < today:
        raise K.CanteenError("PAST_DAY", "Choose today or a later day for pick-up.", 422)
    lines = _lines(db, business_id, outlet, body["lines"], pickup)                    # stock is checked by the seller's phone when it accepts
    total_c = sum(l["amount_c"] for l in lines)
    try:
        R.check_sale_limits(total_c, 0, st.per_txn_limit, None, st.blocked_item_ids, st.blocked_category_ids, [{"item_id": l["item"].id, "category_id": l["item"].category_id, "name": l["item"].name} for l in lines])
    except R.WalletError as e:
        raise K.CanteenError(e.code, e.message)
    po = M.CanteenPreorder(business_id=business_id, outlet_id=outlet.id, student_id=st.id, client_id=body["client_id"], collection_no=_collection_no(db, business_id, pickup), ordered_by_name=(body.get("ordered_by_name") or "").strip()[:80] or None,
                           source=source, pickup_day=pickup, total=R.money(total_c), created_by_name=actor.name,
                           lines=[{"item_id": str(l["item"].id), "name": l["item"].name, "qty": float(l["qty"]), "unit_price": R.money(l["price_c"])} for l in lines])
    db.add(po)
    db.flush()
    txn, _ = K.wallet_post(db, business_id, st.id, "HOLD", total_c, f"hold:{po.id}", actor, outlet.id, None, "PREORDER", po.id, note=f"Held KSh {R.money(total_c):,.2f} for pre-order {po.collection_no}")
    po.hold_txn_id = txn.id
    N.preorder_event(db, st, "PREORDER_HELD", f"Pre-order {po.collection_no} for {st.full_name}: KSh {R.money(total_c):,.2f} held in the wallet. Collect on {pickup:%d %b}.", po.id)
    K.audit(db, business_id, actor, "PREORDER", "canteen_preorder", po.id, {"total": R.money(total_c)})
    if commit:
        db.commit()
    return {"status": "recorded", "id": str(po.id), "collection_no": po.collection_no, "total": R.money(total_c), "balance_after": float(txn.balance_after), "held": float(st.held_amount)}


def accept_preorder(db: Session, business_id, bu, preorder_id, actor: K.Actor, commit=True) -> dict:
    """The seller's phone has seen there is enough stock: the quantity is now reserved on every phone that syncs."""
    po = db.query(M.CanteenPreorder).filter(M.CanteenPreorder.id == preorder_id, M.CanteenPreorder.business_id == business_id).with_for_update().first()
    if not po:
        raise K.CanteenError("NOT_FOUND", "Pre-order not found.", 404)
    if po.status != "HELD":
        raise K.CanteenError("NOT_HELD", "This pre-order is no longer waiting for collection.")
    K.outlet_of(db, business_id, po.outlet_id, K.perm_of(db, bu))
    if po.accepted_at is None:
        po.accepted_at = K.now()
        st = K.student_of(db, business_id, po.student_id)
        N.preorder_event(db, st, "PREORDER_ACCEPTED", f"Pre-order {po.collection_no} for {st.full_name} was accepted.", po.id)
        K.audit(db, business_id, actor, "PREORDER_ACCEPTED", "canteen_preorder", po.id)
    if commit:
        db.commit()
    return {"status": "accepted", "id": str(po.id)}


def collect_preorder(db: Session, business_id, bu, preorder_id, actor: K.Actor, commit=True) -> dict:
    po = db.query(M.CanteenPreorder).filter(M.CanteenPreorder.id == preorder_id, M.CanteenPreorder.business_id == business_id).with_for_update().first()
    if not po:
        raise K.CanteenError("NOT_FOUND", "Pre-order not found.", 404)
    if po.status == "COLLECTED":
        return {"status": "duplicate", "id": str(po.id)}
    if po.status != "HELD":
        raise K.CanteenError("NOT_HELD", "This pre-order is no longer waiting for collection.")
    res = create_sale(db, business_id, bu, {"client_id": f"pre-{po.id}", "outlet_id": po.outlet_id, "payment_method": "WALLET", "student_id": po.student_id,
                                            "lines": [{"item_id": l["item_id"], "qty": l["qty"], "unit_price": l["unit_price"]} for l in po.lines], "offline": False}, actor, preorder=po, commit=False)
    po.status, po.closed_at, po.sale_id = "COLLECTED", K.now(), res.get("sale_id") and __import__("uuid").UUID(res["sale_id"])
    st = K.student_of(db, business_id, po.student_id)
    N.preorder_event(db, st, "PREORDER_COLLECTED", f"Pre-order {po.collection_no} for {st.full_name} was collected.", po.id)
    if commit:
        db.commit()
    return dict(res, preorder_status="COLLECTED")


def release_preorder(db: Session, po: M.CanteenPreorder, actor: K.Actor, status="CANCELLED"):
    """Release the held amount (the money stays in the wallet). Stock was never taken, so there is none to return."""
    if po.status != "HELD":
        return False
    K.wallet_post(db, po.business_id, po.student_id, "RELEASE", R.cents(po.total), f"release:{po.id}", actor, po.outlet_id, None, "PREORDER", po.id, note=f"Released pre-order {po.collection_no}")
    po.status, po.closed_at = status, K.now()
    st = K.student_of(db, po.business_id, po.student_id)
    if status == "RELEASED":
        N.preorder_event(db, st, "PREORDER_RELEASED", f"Pre-order {po.collection_no} for {st.full_name} was not collected. KSh {float(po.total):,.2f} is free in the wallet again.", po.id)
    K.audit(db, po.business_id, actor, "PREORDER_" + status, "canteen_preorder", po.id)
    return True


def release_uncollected(db: Session, business_id, now=None) -> int:
    """Job: after the pick-up window of the day (settings.pickup_window_end, EAT) every pre-order still HELD for that day (or an earlier one) is released."""
    now = (now or K.now()).astimezone(R.EAT)
    s = K.settings_of(db, business_id)
    hh, mm = (s.pickup_window_end or "16:00").split(":")
    n = 0
    for po in db.query(M.CanteenPreorder).filter(M.CanteenPreorder.business_id == business_id, M.CanteenPreorder.status == "HELD", M.CanteenPreorder.pickup_day <= now.date()).all():
        if po.pickup_day < now.date() or (now.hour, now.minute) >= (int(hh), int(mm)):
            n += 1 if release_preorder(db, po, K.SYSTEM, "RELEASED") else 0
    return n
