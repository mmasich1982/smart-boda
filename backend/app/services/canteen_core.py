# backend/app/services/canteen_core.py
# SMART BIZNA RELEASE 5.0 (School Canteen): the shared building blocks every canteen service uses: who did it (Actor), the audit trail, the settings row, the receipt counter,
# the Sales/Service Person's canteen permissions, the stock movement and the wallet posting. The two that move value (stock_move, wallet_post) take a ROW LOCK on the row they change
# and are the only code that writes canteen_stock_* / canteen_wallet_txn, so the ledgers can only ever be appended to.
from datetime import datetime, timezone
from decimal import Decimal
from typing import Optional

from sqlalchemy.orm import Session

from app.models import canteen as M
from app.models.business import BusinessUserPermission
from app.services import canteen_rules as R

OWNER = "OWNER"


class CanteenError(Exception):
    """A refusal with a code the apps understand and a plain-words message. status is the HTTP status the router answers with."""
    def __init__(self, code, message, status=409):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status

    def detail(self):
        return {"code": self.code, "message": self.message}


class Actor:
    """Who did it: a business user (USER), a Smart Bizna Administrator (ADMIN), a parent (GUARDIAN), a student (STUDENT) or the system (SYSTEM)."""
    def __init__(self, type_="USER", id_=None, name=None, role=None):
        self.type, self.id, self.name, self.role = type_, (str(id_) if id_ else None), name, role

    @property
    def is_owner(self):
        return self.type == "USER" and self.role == OWNER

    @property
    def is_admin(self):
        return self.type == "ADMIN"

    @property
    def is_owner_or_admin(self):
        return self.is_owner or self.is_admin


SYSTEM = Actor("SYSTEM", None, "System")


def now():
    return datetime.now(timezone.utc)


def audit(db: Session, business_id, actor: Actor, action, entity, entity_id=None, detail=None):
    db.add(M.CanteenAudit(business_id=business_id, actor_type=actor.type, actor_id=actor.id, actor_name=actor.name, action=action, entity=entity,
                          entity_id=str(entity_id) if entity_id else None, detail=detail))


def settings_of(db: Session, business_id, lock=False) -> M.CanteenSettings:
    q = db.query(M.CanteenSettings).filter(M.CanteenSettings.business_id == business_id)
    if lock:
        q = q.with_for_update()
    s = q.first()
    if not s:
        s = M.CanteenSettings(business_id=business_id)
        db.add(s)
        db.flush()
        for col, v in (("default_level", M.SCHOOL), ("low_balance_alert", 100), ("topup_approval_limit", 5000), ("loyalty_enabled", True), ("loyalty_ksh_per_point", 100),
                       ("loyalty_point_value", 1), ("loyalty_expiry_months", 12), ("pickup_window_end", "16:00"), ("wallet_online_only", True), ("next_receipt_no", 1), ("receipt_prefix", "RC")):
            if getattr(s, col) is None:
                setattr(s, col, v)
    return s


def next_receipt(db: Session, business_id) -> str:
    """The next receipt number of this business (RC-000001 ...). The settings row is locked while the counter moves, so two phones never get the same number."""
    s = settings_of(db, business_id, lock=True)
    n = s.next_receipt_no or 1
    s.next_receipt_no = n + 1
    db.flush()
    return R.receipt_text(s.receipt_prefix or "RC", n)


class Perm:
    """What one person may do in the canteen. The Owner may do everything at every outlet; a Sales/Service Person has the flags saved for them (new table canteen_user_perm)."""
    FLAGS = ("can_receive_stock", "can_topup", "can_writeoff", "can_count", "can_manage_students", "can_preorder", "can_view_reports")

    def __init__(self, is_owner, row=None, sell=True):
        self.can_sell = is_owner or sell          # RELEASE 5.5 build 2: kept with the Team permissions (business_user_permission)
        self.is_owner = is_owner
        self.row = row
        self.outlet_ids = [] if (is_owner or not row) else [str(x) for x in (row.outlet_ids or [])]
        for f in self.FLAGS:
            default = {"can_topup": True, "can_preorder": True}.get(f, False)
            setattr(self, f, True if is_owner else (bool(getattr(row, f)) if row else default))

    def outlet_ok(self, outlet_id) -> bool:
        return self.is_owner or not self.outlet_ids or str(outlet_id) in self.outlet_ids

    def as_dict(self):
        d = {f: getattr(self, f) for f in self.FLAGS}
        d.update(is_owner=self.is_owner, outlet_ids=self.outlet_ids, can_sell=self.can_sell)
        return d

    def need(self, flag):
        if not getattr(self, flag):
            raise CanteenError("CANTEEN_NOT_ALLOWED", "The school has not allowed this for you.", 403)


def perm_of(db: Session, bu) -> Perm:
    row = db.query(M.CanteenUserPerm).filter(M.CanteenUserPerm.business_user_id == bu.id).first()
    team = db.query(BusinessUserPermission).filter(BusinessUserPermission.business_user_id == bu.id).first()
    return Perm(bu.role == OWNER, row, team.sell if team else True)


def outlet_of(db: Session, business_id, outlet_id, perm: Optional[Perm] = None, need_active=True) -> M.CanteenOutlet:
    o = db.query(M.CanteenOutlet).filter(M.CanteenOutlet.id == outlet_id, M.CanteenOutlet.business_id == business_id).first() if outlet_id else None
    if not o:
        raise CanteenError("OUTLET_NOT_FOUND", "Choose a canteen outlet of this school.", 404)
    if need_active and not o.active:
        raise CanteenError("OUTLET_OFF", "This outlet is switched off.")
    if perm and not perm.outlet_ok(o.id):
        raise CanteenError("OUTLET_NOT_ALLOWED", "You are not allowed to work at this outlet.", 403)
    return o


# ------------------------------------------------------------------------------------------------- stock
def stock_level(db: Session, business_id, outlet_id, item_id, lock=True) -> M.CanteenStockLevel:
    q = db.query(M.CanteenStockLevel).filter(M.CanteenStockLevel.outlet_id == outlet_id, M.CanteenStockLevel.item_id == item_id)
    if lock:
        q = q.with_for_update()
    lv = q.first()
    if not lv:
        lv = M.CanteenStockLevel(outlet_id=outlet_id, item_id=item_id, business_id=business_id, qty=Decimal(0), avg_cost=Decimal(0))
        db.add(lv)
        db.flush()
    return lv


def stock_move(db: Session, business_id, outlet_id, item_id, kind, qty, unit_cost=None, actor: Actor = SYSTEM, ref_type=None, ref_id=None, supplier_id=None, note=None):
    """The ONLY way stock changes. qty is signed. Incoming kinds (OPENING, RECEIVE, TRANSFER_IN, VOID_RETURN) update the moving average cost with unit_cost; outgoing kinds leave at the
    current average cost. COUNT_ADJ moves at the current average. Returns (ledger_row, unit_cost_used)."""
    if kind not in M.STOCK_KINDS:
        raise CanteenError("BAD_STOCK_KIND", "Unknown stock movement.", 422)
    q = R.qty(qty)
    lv = stock_level(db, business_id, outlet_id, item_id)
    incoming = kind in (M.ST_OPENING, M.ST_RECEIVE, M.ST_TRANSFER_IN, M.ST_VOID_RETURN)
    if incoming and q <= 0:
        raise CanteenError("BAD_QTY", "The quantity must be above zero.", 422)
    if incoming:
        cost = Decimal(str(unit_cost)) if unit_cost is not None else Decimal(str(lv.avg_cost))
        lv.avg_cost = R.avg_cost_after_receive(lv.qty, lv.avg_cost, q, cost)
        used = cost
    else:
        used = Decimal(str(lv.avg_cost))
    lv.qty = R.qty(Decimal(str(lv.qty)) + q)
    row = M.CanteenStockLedger(business_id=business_id, outlet_id=outlet_id, item_id=item_id, kind=kind, qty=q, unit_cost=used, qty_after=lv.qty, ref_type=ref_type,
                               ref_id=str(ref_id) if ref_id else None, supplier_id=supplier_id, note=note, actor_type=actor.type, actor_id=actor.id, actor_name=actor.name)
    db.add(row)
    return row, used


# ------------------------------------------------------------------------------------------------- wallet
def student_of(db: Session, business_id, student_id, lock=False) -> M.CanteenStudent:
    q = db.query(M.CanteenStudent).filter(M.CanteenStudent.id == student_id, M.CanteenStudent.business_id == business_id)
    if lock:
        q = q.with_for_update()
    s = q.first()
    if not s:
        raise CanteenError("STUDENT_NOT_FOUND", "This student is not in this school.", 404)
    return s


_RULE = {"TOPUP": "TOPUP", "OPENING": "OPENING", "LOYALTY": "TOPUP", "SPEND": "SPEND", "REFUND": "REFUND", "ADJUST": "TOPUP", "HOLD": "HOLD", "RELEASE": "RELEASE", "SPEND_HELD": "SPEND_HELD"}


def wallet_post(db: Session, business_id, student_id, kind, amount_c: int, client_id, actor: Actor = SYSTEM, outlet_id=None, receipt_no=None, ref_type=None, ref_id=None,
                received_from=None, handed_over_by=None, receiving_user_id=None, handover_receipt_no=None, note=None):
    """Post ONE movement to a student's wallet in whole cents. kind: TOPUP, OPENING, LOYALTY (credits), SPEND, REFUND (debits: REFUND is cash handed back), ADJUST (credit reversal of a void),
    HOLD / RELEASE (pre-order: the ledger row carries 0, the held amount lives on the student and on the pre-order), SPEND_HELD (collecting a pre-order: stored as SPEND from the held part).
    Idempotent on client_id. The student row is locked while the balance moves. Returns (txn, created)."""
    if kind not in _RULE:
        raise CanteenError("BAD_KIND", "Unknown wallet movement.", 422)
    old = db.query(M.CanteenWalletTxn).filter_by(business_id=business_id, client_id=client_id).first()
    if old:
        return old, False
    st = student_of(db, business_id, student_id, lock=True)
    if st.status != "active":
        raise CanteenError("STUDENT_LEFT", "This student has left the school.")
    bal, held = R.cents(st.wallet_balance), R.cents(st.held_amount)
    try:
        nb, nh = R.wallet_apply(bal, held, _RULE[kind], int(amount_c))
    except R.WalletError as e:
        raise CanteenError(e.code, e.message)
    st.wallet_balance, st.held_amount = R.money(nb), R.money(nh)
    delta = nb - bal
    stored = "SPEND" if kind == "SPEND_HELD" else kind
    txn = M.CanteenWalletTxn(business_id=business_id, student_id=st.id, client_id=client_id, kind=stored, amount=R.money(delta), balance_after=R.money(nb), outlet_id=outlet_id, receipt_no=receipt_no,
                             ref_type=ref_type, ref_id=str(ref_id) if ref_id else None, received_from=received_from, handed_over_by=handed_over_by, receiving_user_id=receiving_user_id,
                             handover_receipt_no=handover_receipt_no, note=note, actor_type=actor.type, actor_id=actor.id, actor_name=actor.name)
    db.add(txn)
    db.flush()
    txn._held_delta = nh - held
    txn._before = bal
    return txn, True
