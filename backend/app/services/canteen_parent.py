# backend/app/services/canteen_parent.py
# SMART BIZNA RELEASE 5.0 (School Canteen): the PARENT and STUDENT views. VIEW ONLY: nothing here changes a limit, a blocked item, a wallet or an order (the student's own pre-order is the one thing a student creates).
# One service serves the Parent app now and the Mizizi integration later (same JSON through /parent/v1). A parent sees only the children linked to them; anything else is "not found".
# Sign-in: mobile number + PIN. The number must be one the school registered for a parent (or student); the PIN is chosen once ("set-pin"). bcrypt hash only, 5 wrong tries lock for 15 minutes.
import io
from datetime import datetime, timedelta, timezone

import bcrypt
from jose import jwt
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import canteen as M
from app.services import canteen_core as K, canteen_rules as R, canteen_catalog as C, canteen_copy as CP

TOKEN_DAYS = 30
MAX_TRIES, LOCK_MIN = 5, 15


def _secret():
    from app.auth import SECRET_KEY, ALGORITHM
    return SECRET_KEY, ALGORITHM


def token_for(kind, subject_id) -> str:
    key, alg = _secret()
    return jwt.encode({"typ": "canteen_" + kind, "sub": str(subject_id), "exp": datetime.now(timezone.utc) + timedelta(days=TOKEN_DAYS)}, key, algorithm=alg)


def read_token(token, kind):
    key, alg = _secret()
    try:
        p = jwt.decode(token, key, algorithms=[alg])
    except Exception:
        raise K.CanteenError("BAD_TOKEN", "Please sign in again.", 401)
    if p.get("typ") != "canteen_" + kind:
        raise K.CanteenError("BAD_TOKEN", "Please sign in again.", 401)
    return p["sub"]


def _norm(mobile):
    from app.routers.mobile_number import validate_mobile_number
    ok, n, err = validate_mobile_number(mobile or "")
    if not ok:
        raise K.CanteenError("BAD_PHONE", err or "Enter a valid Kenyan mobile number.", 422)
    return n


def _pin_ok(pin):
    if not (isinstance(pin, str) and len(pin) == 4 and pin.isdigit()):
        raise K.CanteenError("BAD_PIN", "The PIN is 4 digits.", 422)


def _who(db, kind, mobile):
    key = _norm(mobile)[-9:]
    if kind == "parent":
        return db.query(M.CanteenGuardian).filter_by(phone_key=key, status="active").first()
    return db.query(M.CanteenStudent).filter(M.CanteenStudent.student_phone_key == key, M.CanteenStudent.status == "active").first()


def _hash_attr(kind):
    return ("pin_hash", "pin_attempts", "pin_locked_until") if kind == "parent" else ("student_pin_hash", "student_pin_attempts", "student_pin_locked_until")


def set_pin(db: Session, kind, mobile, pin) -> dict:
    """First time only: the number must be one the school registered. A PIN already set cannot be replaced here (the school resets it)."""
    _pin_ok(pin)
    who = _who(db, kind, mobile)
    if not who or (kind == "student" and not C.student_app_is_on(who, K.settings_of(db, who.business_id))):
        raise K.CanteenError("NOT_REGISTERED", "This number has not been registered by the school. Ask the school office.", 404)
    h, _, _ = _hash_attr(kind)
    if getattr(who, h):
        raise K.CanteenError("PIN_EXISTS", "A PIN is already set. Sign in, or ask the school to reset it.")
    setattr(who, h, bcrypt.hashpw(pin.encode(), bcrypt.gensalt()).decode())
    db.commit()
    return {"token": token_for(kind, who.id), kind: _me(db, kind, who)}


def login(db: Session, kind, mobile, pin) -> dict:
    who = _who(db, kind, mobile)
    h, att, lock = _hash_attr(kind)
    bad = K.CanteenError("BAD_LOGIN", "The number or PIN is not right.", 401)
    if not who or not getattr(who, h):
        bcrypt.checkpw(b"0000", bcrypt.hashpw(b"0000", bcrypt.gensalt(4)))           # same time for an unknown number
        raise bad
    until = getattr(who, lock)
    if until and (until if until.tzinfo else until.replace(tzinfo=timezone.utc)) > K.now():
        raise K.CanteenError("LOCKED", f"Too many wrong tries. Try again in {LOCK_MIN} minutes.", 423)
    if not (isinstance(pin, str) and bcrypt.checkpw(pin.encode(), getattr(who, h).encode())):
        left = (getattr(who, att) or MAX_TRIES) - 1
        setattr(who, att, left)
        if left <= 0:
            setattr(who, lock, K.now() + timedelta(minutes=LOCK_MIN))
            setattr(who, att, MAX_TRIES)
        db.commit()
        raise bad
    setattr(who, att, MAX_TRIES)
    setattr(who, lock, None)
    db.commit()
    return {"token": token_for(kind, who.id), kind: _me(db, kind, who)}


def _me(db, kind, who):
    return {"id": str(who.id), "full_name": who.full_name, "mobile_number": who.mobile_number if kind == "parent" else who.student_mobile}


def guardian_of(db, sub) -> M.CanteenGuardian:
    g = db.query(M.CanteenGuardian).filter_by(id=sub, status="active").first()
    if not g:
        raise K.CanteenError("BAD_TOKEN", "Please sign in again.", 401)
    return g


def student_self(db, sub) -> M.CanteenStudent:
    s = db.query(M.CanteenStudent).filter_by(id=sub, status="active").first()
    if not s or not C.student_app_is_on(s, K.settings_of(db, s.business_id)):
        raise K.CanteenError("BAD_TOKEN", "Please sign in again.", 401)
    return s


def child_of(db: Session, g: M.CanteenGuardian, student_id) -> M.CanteenStudent:
    """A parent can only reach a child linked to them. Anyone else's child is 'not found', never 'forbidden', so nothing is revealed."""
    link = db.query(M.CanteenGuardianLink).filter_by(guardian_id=g.id, student_id=student_id, status="active").first()
    st = db.query(M.CanteenStudent).filter_by(id=student_id).first() if link else None
    if not st:
        raise K.CanteenError("NOT_FOUND", "Child not found.", 404)
    return st


def children(db: Session, g: M.CanteenGuardian) -> list:
    out = []
    for link, st in db.query(M.CanteenGuardianLink, M.CanteenStudent).join(M.CanteenStudent, M.CanteenStudent.id == M.CanteenGuardianLink.student_id).filter(
            M.CanteenGuardianLink.guardian_id == g.id, M.CanteenGuardianLink.status == "active").order_by(M.CanteenStudent.full_name).all():
        out.append(child_card(db, st))
    return out


def child_card(db, st: M.CanteenStudent) -> dict:
    biz = db.query(__import__("app.models.business", fromlist=["Business"]).Business).filter_by(id=st.business_id).first()
    s = K.settings_of(db, st.business_id)
    names = {str(i.id): i.name for i in db.query(M.CanteenItem).filter(M.CanteenItem.business_id == st.business_id).all() if str(i.id) in set(st.blocked_item_ids or [])}
    cats = {str(c.id): c.name for c in db.query(M.CanteenCategory).filter(M.CanteenCategory.business_id == st.business_id).all() if str(c.id) in set(st.blocked_category_ids or [])}
    return {"student_id": str(st.id), "name": st.full_name, "admission_no": st.admission_no, "class": st.class_name, "school": biz.business_name if biz else None, "level": st.level,
            "balance": float(st.wallet_balance), "held": float(st.held_amount), "available": R.money(R.cents(st.wallet_balance) - R.cents(st.held_amount)), "points": st.loyalty_points,
            "low_balance": R.cents(st.wallet_balance) < R.cents(s.low_balance_alert) and R.cents(s.low_balance_alert) > 0,
            "limits": {"daily_limit": float(st.daily_limit) if st.daily_limit is not None else None, "per_purchase_limit": float(st.per_txn_limit) if st.per_txn_limit is not None else None, "set_by": "the school", "read_only": True},
            "blocked_items": sorted(names.values()), "blocked_categories": sorted(cats.values())}


def _page(q, page, size=30):
    page = max(1, int(page or 1))
    return q.offset((page - 1) * size).limit(size).all()


def purchases(db: Session, st: M.CanteenStudent, frm=None, to=None, page=1) -> list:
    q = db.query(M.CanteenSale).filter(M.CanteenSale.student_id == st.id, M.CanteenSale.status == "active")
    if frm:
        q = q.filter(M.CanteenSale.trading_day >= frm)
    if to:
        q = q.filter(M.CanteenSale.trading_day <= to)
    outlets = {o.id: o.name for o in db.query(M.CanteenOutlet).filter_by(business_id=st.business_id).all()}
    return [{"sale_id": str(s.id), "receipt_no": s.receipt_no, "at": s.trading_at.isoformat(), "outlet": outlets.get(s.outlet_id), "payment_method": s.payment_method, "total": float(s.total),
             "items": [{"name": i["name"], "qty": i["qty"], "price": i["unit_price"], "amount": i["amount"]} for i in s.items], "points": s.points_earned} for s in _page(q.order_by(M.CanteenSale.trading_at.desc()), page)]


def wallet_rows(db: Session, st: M.CanteenStudent, frm=None, to=None, kinds=None, page=1) -> list:
    q = db.query(M.CanteenWalletTxn).filter(M.CanteenWalletTxn.student_id == st.id, M.CanteenWalletTxn.created_at >= (datetime(frm.year, frm.month, frm.day, tzinfo=R.EAT) if frm else datetime(2000, 1, 1, tzinfo=timezone.utc)),
                                            M.CanteenWalletTxn.created_at < (datetime(to.year, to.month, to.day, tzinfo=R.EAT) + timedelta(days=1) if to else datetime(2100, 1, 1, tzinfo=timezone.utc)))
    if kinds:
        q = q.filter(M.CanteenWalletTxn.kind.in_(kinds))
    return [{"txn_id": str(t.id), "at": t.created_at.isoformat(), "kind": t.kind, "amount": float(t.amount), "balance_after": float(t.balance_after), "receipt_no": t.receipt_no, "received_from": t.received_from,
             "handed_over_by": t.handed_over_by, "recorded_by": t.actor_name, "note": t.note} for t in _page(q.order_by(M.CanteenWalletTxn.created_at.desc()), page, 50)]


def payments(db, st, frm=None, to=None, page=1):
    return wallet_rows(db, st, frm, to, ("TOPUP", "OPENING", "REFUND"), page)


def preorders(db: Session, st: M.CanteenStudent) -> list:
    return [{"preorder_id": str(p.id), "collection_no": p.collection_no, "pickup_day": p.pickup_day.isoformat(), "status": p.status, "total": float(p.total), "ordered_by": p.ordered_by_name, "items": p.lines, "accepted": p.accepted_at is not None}
            for p in db.query(M.CanteenPreorder).filter_by(student_id=st.id).order_by(M.CanteenPreorder.pickup_day.desc()).limit(50).all()]


def loyalty(db: Session, st: M.CanteenStudent) -> dict:
    s = K.settings_of(db, st.business_id)
    rows = db.query(M.CanteenLoyaltyTxn).filter_by(student_id=st.id).order_by(M.CanteenLoyaltyTxn.created_at.desc()).limit(50).all()
    return {"points": st.loyalty_points, "value": R.money(R.points_value_c(st.loyalty_points, s.loyalty_point_value)), "rule": f"1 point for every KSh {float(s.loyalty_ksh_per_point):g} spent; 1 point = KSh {float(s.loyalty_point_value):g}; points expire after {s.loyalty_expiry_months} months.",
            "history": [{"at": r.created_at.isoformat(), "kind": r.kind, "points": r.points, "expires_at": r.expires_at.isoformat() if r.expires_at else None} for r in rows]}


def alerts(db: Session, recipient_type, recipient_id, page=1) -> list:
    q = db.query(M.CanteenOutbox).filter(M.CanteenOutbox.channel == "APP", M.CanteenOutbox.recipient_type == recipient_type, M.CanteenOutbox.recipient_id == str(recipient_id))
    return [{"id": str(a.id), "at": a.created_at.isoformat(), "template": a.template, "title": a.title, "body": a.body, "read": a.read_at is not None} for a in _page(q.order_by(M.CanteenOutbox.created_at.desc()), page, 50)]


def mark_read(db, recipient_type, recipient_id, alert_id):
    a = db.query(M.CanteenOutbox).filter_by(id=alert_id, recipient_type=recipient_type, recipient_id=str(recipient_id)).first()
    if a and not a.read_at:
        a.read_at, a.status = K.now(), "READ"
        db.commit()


def raise_query(db: Session, g: M.CanteenGuardian, body: dict) -> dict:
    st = child_of(db, g, body["student_id"])
    if body["ref_type"] not in ("SALE", "WALLET"):
        raise K.CanteenError("BAD_VALUE", "ref_type must be SALE or WALLET.", 422)
    msg = " ".join(str(body.get("message") or "").split())[:300]
    if len(msg) < 3:
        raise K.CanteenError("BAD_VALUE", "Tell the school what you are asking about.", 422)
    q = M.CanteenQuery(business_id=st.business_id, student_id=st.id, guardian_id=g.id, ref_type=body["ref_type"], ref_id=str(body["ref_id"])[:64], message=msg)
    db.add(q)
    K.audit(db, st.business_id, K.Actor("GUARDIAN", g.id, g.full_name), "QUERY", "canteen_query", None, {"ref": body["ref_id"]})
    db.commit()
    return {"query_id": str(q.id), "status": "OPEN"}


def my_queries(db, g):
    return [{"query_id": str(q.id), "student_id": str(q.student_id), "ref_type": q.ref_type, "ref_id": q.ref_id, "message": q.message, "status": q.status, "answer": q.answer, "at": q.created_at.isoformat()}
            for q in db.query(M.CanteenQuery).filter_by(guardian_id=g.id).order_by(M.CanteenQuery.created_at.desc()).limit(50).all()]


def answer_query(db: Session, business_id, query_id, text, actor: K.Actor):
    q = db.query(M.CanteenQuery).filter_by(id=query_id, business_id=business_id).first()
    if not q:
        raise K.CanteenError("NOT_FOUND", "Query not found.", 404)
    q.answer, q.status, q.answered_by, q.answered_at = (text or "")[:300], "ANSWERED", actor.name, K.now()
    st = K.student_of(db, business_id, q.student_id)
    from app.services import canteen_notify as N
    N.to_family(db, st, "QUERY_ANSWER", "Reply from the school", f"About your question: {q.answer}", {"query_id": str(q.id)}, f"qa:{q.id}")
    db.commit()
    return {"status": "ANSWERED"}


def statement_pdf(db: Session, st: M.CanteenStudent, frm, to) -> bytes:
    """A wallet statement PDF for a child (ledger rows, balance, receipt numbers)."""
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
    from reportlab.lib import colors
    card = child_card(db, st)
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, title=f"Wallet statement {st.full_name}")
    ss = getSampleStyleSheet()
    rows = [["Date", "What", "Receipt", "Amount (KSh)", "Balance (KSh)"]]
    for r in reversed(wallet_rows(db, st, frm, to, None, 1)):
        rows.append([r["at"][:16].replace("T", " "), r["kind"].title() + (f" ({r['received_from']})" if r.get("received_from") else ""), r["receipt_no"] or "", f"{r['amount']:,.2f}", f"{r['balance_after']:,.2f}"])
    t = Table(rows, repeatRows=1, colWidths=[90, 170, 70, 80, 80])
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#5b2a86")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white), ("FONTSIZE", (0, 0), (-1, -1), 8), ("GRID", (0, 0), (-1, -1), 0.25, colors.grey),
                           ("ALIGN", (3, 1), (-1, -1), "RIGHT")]))
    doc.build([Paragraph(f"{card['school'] or 'School canteen'}: wallet statement", ss["Title"]), Paragraph(f"{st.full_name} ({st.admission_no}) &nbsp; Period: {frm or 'start'} to {to or 'today'}", ss["Normal"]),
               Paragraph(f"Balance now: KSh {card['balance']:,.2f} &nbsp; Held for pre-orders: KSh {card['held']:,.2f}", ss["Normal"]), Spacer(1, 12), t])
    return buf.getvalue()


def menu(db: Session, business_id, outlet, q=None, category_id=None, page=1, image_base=None) -> dict:
    """What a parent or student is shown: items, SELLING prices and the quantities of the copy the Owner's phone last sent, with its time. Never a buying price or cost.
    The quantity is None when no copy has arrived yet; what is held for accepted pre-orders is taken off."""
    out = C.search(db, business_id, outlet, R.eat_day(K.now()), q, category_id, page, 20, image_base=image_base)
    known = {str(v.item_id): v for v in CP.levels(db, business_id, outlet.id)}
    held = CP.reserved(db, business_id)
    for i in out["items"]:
        v = known.get(i["id"])
        i["qty"] = None if v is None else max(0.0, float(v.qty) - held.get(CP.key(outlet.id, i["id"]), 0) / 1000)
        for hidden in ("stock_state", "reorder_level", "reorder_qty", "supplier_prices", "prices", "note", "pinned_outlets"):
            i.pop(hidden, None)
    return dict(out, outlet_id=str(outlet.id), outlet=outlet.name, as_of=CP.as_of(db, business_id))
