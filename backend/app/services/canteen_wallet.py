# backend/app/services/canteen_wallet.py
# SMART BIZNA RELEASE 5.0 (School Canteen): money INTO and OUT of a wallet outside a sale. A parent sends cash to the school office or a teacher, who gives it to a sales representative;
# the representative records the top-up (who it came from, who handed it over, the handover receipt number) and the parent is alerted. A top-up is NOT income: income is recognised when the money is spent.
# Above the Owner's limit (default KSh 5,000, 0 = off) the top-up waits for the Owner's approval; no wallet money moves until then.
# The Smart Bizna Admin can only post a ONE-OFF opening balance (flagged, audited, the Owner is told); never an ordinary top-up or refund.
from sqlalchemy.orm import Session

from app.models import canteen as M
from app.services import canteen_core as K, canteen_rules as R, canteen_notify as N


def _post_topup(db, business_id, st, amount_c, client_id, actor, outlet_id, receipt, received_from, handed_over_by, user_id, handover_no, note):
    txn, created = K.wallet_post(db, business_id, st.id, "TOPUP", amount_c, client_id, actor, outlet_id, receipt, "TOPUP", client_id, received_from, handed_over_by, user_id, handover_no, note)
    if created:
        N.topup_posted(db, st, R.money(amount_c), float(txn.balance_after), receipt, txn.id)
    return txn


def topup(db: Session, business_id, bu, body: dict, actor: K.Actor, commit=True) -> dict:
    """body: client_id, student_id, amount, outlet_id, received_from, handed_over_by, handover_receipt_no, note."""
    perm = K.perm_of(db, bu)
    perm.need("can_topup")
    cid = body["client_id"]
    old = db.query(M.CanteenWalletTxn).filter_by(business_id=business_id, client_id=cid).first()
    if old:
        return {"status": "duplicate", "receipt_no": old.receipt_no, "balance_after": float(old.balance_after)}
    oldp = db.query(M.CanteenTopupApproval).filter_by(business_id=business_id, client_id=cid).first()
    if oldp:
        return {"status": "pending_approval" if oldp.status == "PENDING" else "duplicate", "approval_id": str(oldp.id)}
    amount_c = R.cents(body.get("amount"))
    if amount_c <= 0:
        raise K.CanteenError("BAD_AMOUNT", "Enter an amount above zero.", 422)
    if not (body.get("received_from") or "").strip() or not (body.get("handed_over_by") or "").strip():
        raise K.CanteenError("TRAIL_REQUIRED", "Enter who the money was received from and who handed it over.", 422)
    outlet = K.outlet_of(db, business_id, body.get("outlet_id"), perm)
    st = K.student_of(db, business_id, body["student_id"])
    s = K.settings_of(db, business_id)
    if R.needs_topup_approval(amount_c, s.topup_approval_limit) and not bu.role == K.OWNER:
        ap = M.CanteenTopupApproval(business_id=business_id, student_id=st.id, client_id=cid, amount=R.money(amount_c), outlet_id=outlet.id, received_from=body["received_from"].strip()[:80],
                                    handed_over_by=body["handed_over_by"].strip()[:80], handover_receipt_no=(body.get("handover_receipt_no") or "")[:30] or None, requested_by_user_id=bu.id, requested_by_name=actor.name)
        db.add(ap)
        db.flush()
        K.audit(db, business_id, actor, "TOPUP_PENDING", "canteen_topup_approval", ap.id, {"amount": R.money(amount_c)})
        if commit:
            db.commit()
        return {"status": "pending_approval", "approval_id": str(ap.id), "message": "This top-up is above the school's limit. The Owner must approve it before the wallet changes."}
    receipt = K.next_receipt(db, business_id)
    txn = _post_topup(db, business_id, st, amount_c, cid, actor, outlet.id, receipt, body["received_from"].strip()[:80], body["handed_over_by"].strip()[:80], bu.id, (body.get("handover_receipt_no") or "")[:30] or None, body.get("note"))
    K.audit(db, business_id, actor, "TOPUP", "canteen_wallet_txn", txn.id, {"amount": R.money(amount_c), "receipt": receipt})
    if commit:
        db.commit()
    return {"status": "posted", "receipt_no": receipt, "balance_after": float(txn.balance_after), "txn_id": str(txn.id)}


def decide(db: Session, business_id, approval_id, approve: bool, reason, actor: K.Actor, commit=True) -> dict:
    """Owner only. Approving posts the top-up now (the receipt number is issued now); rejecting leaves the wallet untouched."""
    if not actor.is_owner:
        raise K.CanteenError("OWNER_ONLY", "Only the Owner can approve a large top-up.", 403)
    ap = db.query(M.CanteenTopupApproval).filter(M.CanteenTopupApproval.id == approval_id, M.CanteenTopupApproval.business_id == business_id).with_for_update().first()
    if not ap:
        raise K.CanteenError("NOT_FOUND", "Approval not found.", 404)
    if ap.status != "PENDING":
        return {"status": ap.status.lower()}
    ap.status, ap.decided_by, ap.decided_at, ap.reason = "APPROVED" if approve else "REJECTED", actor.name, K.now(), (reason or "")[:120] or None
    out = {"status": ap.status.lower()}
    if approve:
        st = K.student_of(db, business_id, ap.student_id)
        receipt = K.next_receipt(db, business_id)
        txn = _post_topup(db, business_id, st, R.cents(ap.amount), ap.client_id, actor, ap.outlet_id, receipt, ap.received_from, ap.handed_over_by, ap.requested_by_user_id, ap.handover_receipt_no, "Approved by Owner")
        out.update(receipt_no=receipt, balance_after=float(txn.balance_after))
    K.audit(db, business_id, actor, "TOPUP_" + ap.status, "canteen_topup_approval", ap.id, {"amount": float(ap.amount), "reason": reason})
    if commit:
        db.commit()
    return out


def refund(db: Session, business_id, body: dict, actor: K.Actor, commit=True) -> dict:
    """Owner only: cash handed back to the parent (e.g. a student leaves). The held part of the wallet cannot be refunded."""
    if not actor.is_owner:
        raise K.CanteenError("OWNER_ONLY", "Only the Owner can refund a wallet.", 403)
    amount_c = R.cents(body.get("amount"))
    if amount_c <= 0:
        raise K.CanteenError("BAD_AMOUNT", "Enter an amount above zero.", 422)
    receipt = K.next_receipt(db, business_id)
    txn, created = K.wallet_post(db, business_id, body["student_id"], "REFUND", amount_c, body["client_id"], actor, body.get("outlet_id"), receipt, "REFUND", body["client_id"], note=body.get("note"))
    if not created:
        return {"status": "duplicate", "balance_after": float(txn.balance_after)}
    K.audit(db, business_id, actor, "REFUND", "canteen_wallet_txn", txn.id, {"amount": R.money(amount_c)})
    if commit:
        db.commit()
    return {"status": "posted", "receipt_no": receipt, "balance_after": float(txn.balance_after)}


def opening_balance(db: Session, business_id, body: dict, actor: K.Actor, commit=True) -> dict:
    """One-off opening balance for a student who already has money with the school (Smart Bizna Admin or Owner). Allowed once per student; flagged and audited; the Owner is notified."""
    amount_c = R.cents(body.get("amount"))
    if amount_c <= 0:
        raise K.CanteenError("BAD_AMOUNT", "Enter an amount above zero.", 422)
    if db.query(M.CanteenWalletTxn.id).filter_by(business_id=business_id, student_id=body["student_id"], kind="OPENING").first() and not db.query(M.CanteenWalletTxn.id).filter_by(business_id=business_id, client_id=body["client_id"]).first():
        raise K.CanteenError("OPENING_ONCE", "An opening balance was already recorded for this student.")
    st = K.student_of(db, business_id, body["student_id"])
    txn, created = K.wallet_post(db, business_id, st.id, "OPENING", amount_c, body["client_id"], actor, None, None, "OPENING", body["client_id"], note=(body.get("note") or "Opening balance")[:200])
    if not created:
        return {"status": "duplicate", "balance_after": float(txn.balance_after)}
    K.audit(db, business_id, actor, "OPENING_BALANCE", "canteen_wallet_txn", txn.id, {"amount": R.money(amount_c), "flag": "one-off opening balance"})
    owner = db.query(__import__("app.models.business", fromlist=["BusinessUser"]).BusinessUser).filter_by(business_id=business_id, role=K.OWNER).first()
    if owner:
        db.add(M.CanteenOutbox(business_id=business_id, channel="APP", recipient_type="USER", recipient_id=str(owner.id), template="OPENING_BALANCE", title="Opening balance recorded",
                               body=f"{actor.name} recorded an opening wallet balance of KSh {R.money(amount_c):,.2f} for {st.full_name}.", status="SENT", provider="app", sent_at=K.now()))
    if commit:
        db.commit()
    return {"status": "posted", "balance_after": float(txn.balance_after), "flagged": True}


def reconcile(db: Session, business_id) -> list:
    """Job / report: every student whose stored balance differs from the sum of their ledger rows, or whose held amount differs from their HELD pre-orders. Empty list = all good."""
    from sqlalchemy import func
    bad = []
    for st in db.query(M.CanteenStudent).filter_by(business_id=business_id).all():
        s = db.query(func.coalesce(func.sum(M.CanteenWalletTxn.amount), 0)).filter_by(student_id=st.id).scalar()
        h = db.query(func.coalesce(func.sum(M.CanteenPreorder.total), 0)).filter_by(student_id=st.id, status="HELD").scalar()
        if R.cents(s) != R.cents(st.wallet_balance) or R.cents(h) != R.cents(st.held_amount):
            bad.append({"student_id": str(st.id), "ledger": float(s), "stored": float(st.wallet_balance), "held_orders": float(h), "held_stored": float(st.held_amount)})
    return bad
