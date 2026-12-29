# backend/app/routers/canteen.py
# SMART BIZNA RELEASE 5.0: SCHOOL CANTEEN API. ONE set of handlers, mounted twice:
#   /canteen/*                          the school's own people (Owner and Sales/Service Persons): rider token + X-Business-Id
#   /admin/canteen/{business_id}/*      the Smart Bizna Administrator configuring a school end to end (catalogue, students, wallet view, opening stock/balances; never ordinary top-ups, refunds or sales)
# The contract is docs/CANTEEN_API.md. All rules live in services/canteen_*.py; this file only turns HTTP into calls and CanteenError into an HTTP answer.
import base64
from datetime import date, datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.auth import get_current_rider, require_admin
from app.database import get_db
from app.models import canteen as M
from app.models.business import Business, BusinessUser, BusinessUserPermission, INACTIVE
from app.routers.business_ops import get_ctx, business_header
from app.services import team_permissions as TP
from app.services import canteen_core as K, canteen_rules as R, canteen_catalog as C, canteen_sales as CS, canteen_wallet as W, canteen_stock as S, canteen_reports as RP, canteen_parent as P

CANTEEN_TYPE = "school_canteen"


class Scope:
    """Who is calling and for which school. bu is None for the Smart Bizna Administrator."""
    def __init__(self, db, biz, bu, actor):
        self.db, self.biz, self.bu, self.actor = db, biz, bu, actor

    @property
    def bid(self):
        return self.biz.id


def _check_canteen(biz):
    if biz.business_type_code != CANTEEN_TYPE:
        raise K.CanteenError("NOT_A_CANTEEN", "This business is not a School Canteen / Tuck Shop.", 403)


def staff_scope(rider=Depends(get_current_rider), bid: Optional[str] = Depends(business_header), db: Session = Depends(get_db)) -> Scope:
    c = get_ctx(db, rider, bid)
    _check_canteen(c.biz)
    from app.services import canteen_jobs as J
    J.run_due_lazily(db, c.biz.id)            # RELEASE 5.5: no scheduler on the free plan, so the due jobs run here, at most once an hour per school (never raises)
    return Scope(db, c.biz, c.bu, K.Actor("USER", c.bu.id, c.bu.full_name, c.bu.role))


def admin_scope(business_id: str, admin=Depends(require_admin), db: Session = Depends(get_db)) -> Scope:
    biz = db.query(Business).filter(Business.id == business_id).first()
    if not biz:
        raise K.CanteenError("NOT_FOUND", "Business not found.", 404)
    _check_canteen(biz)
    return Scope(db, biz, None, K.Actor("ADMIN", admin.id, admin.name))


# ------------------------------------------------------------------------------------------------- bodies
class Line(BaseModel):
    item_id: str
    qty: float = Field(gt=0)


class SaleBody(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    business_id: Optional[str] = None
    outlet_id: str
    trading_at: Optional[datetime] = None
    payment_method: str
    lines: List[Line]
    student_id: Optional[str] = None
    offline: bool = False
    customer_name: Optional[str] = None
    customer_phone: Optional[str] = None
    due_date: Optional[date] = None


class VoidBody(BaseModel):
    reason: Optional[str] = None


class TopupBody(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    student_id: str
    amount: float
    outlet_id: str
    received_from: Optional[str] = None
    handed_over_by: Optional[str] = None
    handover_receipt_no: Optional[str] = None
    note: Optional[str] = None


class DecideBody(BaseModel):
    approve: bool
    reason: Optional[str] = None


class RefundBody(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    student_id: str
    amount: float
    outlet_id: Optional[str] = None
    note: Optional[str] = None


class OpeningBody(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    student_id: str
    amount: float
    note: Optional[str] = None


class RedeemBody(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    points: int


class StockLine(BaseModel):
    item_id: str
    qty: float
    unit_cost: Optional[float] = None


class ReceiveBody(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    outlet_id: str
    supplier_id: Optional[str] = None
    lines: List[StockLine]
    expiry_date: Optional[date] = None


class WriteoffBody(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    outlet_id: str
    item_id: str
    qty: float
    reason: str


class TransferBody(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    from_outlet_id: str
    to_outlet_id: str
    lines: List[StockLine]


class CountBody(BaseModel):
    outlet_id: str
    opening_stock: bool = False


class CountLine(BaseModel):
    item_id: str
    counted_qty: float
    unit_cost: Optional[float] = None


class CountLinesBody(BaseModel):
    lines: List[CountLine]


class PreorderBody(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    outlet_id: str
    student_id: str
    ordered_by_name: Optional[str] = None
    pickup_day: date
    lines: List[Line]


class ShiftBody(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    outlet_id: str
    counted_cash: float
    note: Optional[str] = None


class ImageBody(BaseModel):
    segment: str = "DEFAULT"
    data_base64: str


class ImportBody(BaseModel):
    csv_text: str
    dry_run: bool = True


class PoBody(BaseModel):
    outlet_id: Optional[str] = None
    supplier_id: Optional[str] = None
    supplier_name: Optional[str] = None
    lines: List[dict]
    total: float = 0


class EmailBody(BaseModel):
    confirm: bool = False
    to: Optional[str] = None
    text: Optional[str] = None


class AnswerBody(BaseModel):
    answer: str


def _dump(m):
    return m.model_dump(exclude_unset=False)


def _uid(v):
    return v


def _sees_costs(s: "Scope") -> bool:
    """RELEASE 5.5 build 2: buying prices go only to the Owner, the Administrator and a Sales/Service Person who holds a stock permission."""
    if s.bu is None:
        return True
    return TP.sees_costs(TP.load(s.db, s.bu, s.biz.business_type_code), s.actor.is_owner)


def _need_sell(s: "Scope", when=None):
    if s.bu is not None and not TP.may_sell(s.db, s.biz, s.bu, when):
        raise K.CanteenError("CANTEEN_NOT_ALLOWED", "Selling has not been allowed for you.", 403)


def build(prefix: str, scope_dep, admin: bool, tag: str) -> APIRouter:
    r = APIRouter(prefix=prefix, tags=[tag])
    D = Depends(scope_dep)

    # ----------------------------------------------------------------------------- settings, outlets, people
    @r.get("/bootstrap")
    def bootstrap(outlet_id: Optional[str] = None, s: Scope = D):
        return C.bootstrap(s.db, s.bid, s.bu, outlet_id)

    @r.get("/settings")
    def get_settings(s: Scope = D):
        return C.settings_dict(K.settings_of(s.db, s.bid))

    @r.put("/settings")
    def put_settings(body: dict, s: Scope = D):
        return C.save_settings(s.db, s.bid, body, s.actor)

    @r.get("/outlets")
    def outlets(s: Scope = D):
        return C.bootstrap(s.db, s.bid, s.bu)["outlets"]

    @r.post("/outlets")
    def outlet_add(body: dict, s: Scope = D):
        return C.save_outlet(s.db, s.bid, body, s.actor)

    @r.patch("/outlets/{outlet_id}")
    def outlet_patch(outlet_id: str, body: dict, s: Scope = D):
        return C.save_outlet(s.db, s.bid, body, s.actor, outlet_id)

    @r.get("/user-perms")
    def perms_list(s: Scope = D):
        people = s.db.query(BusinessUser).filter_by(business_id=s.bid).all()
        rows = {str(p.business_user_id): p for p in s.db.query(M.CanteenUserPerm).filter_by(business_id=s.bid).all()}
        team = {str(p.business_user_id): p for p in s.db.query(BusinessUserPermission).filter_by(business_id=s.bid).all()}
        return [{"business_user_id": str(u.id), "full_name": u.full_name, "role": u.role,
                 **K.Perm(u.role == K.OWNER, rows.get(str(u.id)), team[str(u.id)].sell if str(u.id) in team else True).as_dict()} for u in people]

    @r.put("/user-perms/{business_user_id}")
    def perms_put(business_user_id: str, body: dict, s: Scope = D):
        return C.save_user_perm(s.db, s.bid, business_user_id, body, s.actor)

    # ----------------------------------------------------------------------------- catalogue
    for what in ("units", "categories", "suppliers"):
        def _list(s: Scope = D, what=what):
            return C.list_simple(s.db, s.bid, what)

        def _add(body: dict, s: Scope = D, what=what):
            return C.save_simple(s.db, s.bid, what, body, s.actor)

        def _patch(obj_id: str, body: dict, s: Scope = D, what=what):
            return C.save_simple(s.db, s.bid, what, body, s.actor, obj_id)
        r.add_api_route(f"/{what}", _list, methods=["GET"], name=f"list_{what}")
        r.add_api_route(f"/{what}", _add, methods=["POST"], name=f"add_{what}")
        r.add_api_route(f"/{what}/{{obj_id}}", _patch, methods=["PATCH"], name=f"patch_{what}")

    @r.get("/items/search")
    def items_search(outlet_id: str, q: Optional[str] = None, category_id: Optional[str] = None, page: int = 1, page_size: int = 11, s: Scope = D):
        o = K.outlet_of(s.db, s.bid, outlet_id, K.perm_of(s.db, s.bu) if s.bu else None)
        return C.search(s.db, s.bid, o, R.eat_day(K.now()), q, category_id, page, min(page_size, 50))

    @r.get("/items")
    def items(outlet_id: Optional[str] = None, s: Scope = D):
        o = K.outlet_of(s.db, s.bid, outlet_id, None, False) if outlet_id else None
        return C.list_items(s.db, s.bid, o)

    @r.post("/items")
    def item_add(body: dict, s: Scope = D):
        return C.save_item(s.db, s.bid, body, s.actor)

    @r.get("/items/{item_id}")
    def item_get(item_id: str, s: Scope = D):
        out = C.item_detail(s.db, s.bid, item_id)
        if not _sees_costs(s):
            out.pop("supplier_prices", None)
        return out

    @r.patch("/items/{item_id}")
    def item_patch(item_id: str, body: dict, s: Scope = D):
        return C.save_item(s.db, s.bid, body, s.actor, item_id)

    @r.put("/items/{item_id}/prices")
    def item_prices(item_id: str, body: dict, s: Scope = D):
        return C.set_prices(s.db, s.bid, item_id, body, s.actor)

    @r.post("/items/{item_id}/image")
    def item_image(item_id: str, body: ImageBody, s: Scope = D):
        try:
            raw = base64.b64decode(body.data_base64.split(",")[-1], validate=False)
        except Exception:
            raise K.CanteenError("IMAGE_UNREADABLE", "The picture could not be read.", 422)
        return C.set_image(s.db, s.bid, item_id, body.segment, raw, s.actor)

    @r.delete("/items/{item_id}/image")
    def item_image_del(item_id: str, segment: str = "DEFAULT", s: Scope = D):
        return C.remove_image(s.db, s.bid, item_id, segment, s.actor)

    @r.get("/images/{item_id}/{size}.webp")
    def image(item_id: str, size: int, outlet_id: Optional[str] = None, level: Optional[str] = None, s: Scope = D):
        lvl = (K.outlet_of(s.db, s.bid, outlet_id, None, False).level if outlet_id else (level or "SCHOOL"))
        b = C.image_bytes(s.db, s.bid, item_id, size, lvl)
        if not b:
            raise HTTPException(404, "No picture")
        return Response(b, media_type="image/webp", headers={"Cache-Control": "private, max-age=3600"})

    @r.post("/starter-catalogue")
    def starter(s: Scope = D):
        return C.load_starter(s.db, s.bid, s.actor)

    # ----------------------------------------------------------------------------- students
    @r.get("/students")
    def students(q: Optional[str] = None, limit: int = 50, s: Scope = D):
        return C.lookup_students(s.db, s.bid, q, min(limit, 500))

    @r.get("/students/lookup")
    def students_lookup(q: Optional[str] = None, s: Scope = D):
        return C.lookup_students(s.db, s.bid, q, 20)

    @r.post("/students")
    def student_add(body: dict, s: Scope = D):
        return C.save_student(s.db, s.bid, s.bu, body, s.actor)

    @r.get("/students/{student_id}")
    def student_get(student_id: str, s: Scope = D):
        return C.student_dict(K.student_of(s.db, s.bid, student_id), C.guardians_of(s.db, student_id))

    @r.patch("/students/{student_id}")
    def student_patch(student_id: str, body: dict, s: Scope = D):
        return C.save_student(s.db, s.bid, s.bu, body, s.actor, student_id)

    @r.post("/students/import")
    def student_import(body: ImportBody, s: Scope = D):
        return C.import_students(s.db, s.bid, s.bu, body.csv_text, s.actor, body.dry_run)

    @r.post("/students/{student_id}/guardians")
    def guardian_add(student_id: str, body: dict, s: Scope = D):
        return C.add_guardian(s.db, s.bid, s.bu, student_id, body, s.actor)

    @r.delete("/students/{student_id}/guardians/{guardian_id}")
    def guardian_del(student_id: str, guardian_id: str, s: Scope = D):
        return C.remove_guardian(s.db, s.bid, student_id, guardian_id, s.actor)

    @r.get("/students/{student_id}/wallet")
    def student_wallet(student_id: str, s: Scope = D):
        st = K.student_of(s.db, s.bid, student_id)
        return {"balance": float(st.wallet_balance), "held": float(st.held_amount), "points": st.loyalty_points, "txns": P.wallet_rows(s.db, st)}

    # ----------------------------------------------------------------------------- stock (read; counts and opening stock)
    @r.get("/stock/levels")
    def stock_levels(outlet_id: Optional[str] = None, s: Scope = D):
        out = RP.run(s.db, s.bid, "stock-levels", outlet_id)
        return out if _sees_costs(s) else TP.without_costs(out)

    @r.post("/stock/counts")
    def count_create(body: CountBody, s: Scope = D):
        c = S.create_count(s.db, s.bid, s.bu, body.outlet_id, s.actor, body.opening_stock)
        return {"id": str(c.id), "status": c.status, "opening_stock": c.opening_stock}

    @r.get("/stock/counts")
    def counts(outlet_id: Optional[str] = None, s: Scope = D):
        q = s.db.query(M.CanteenStockCount).filter_by(business_id=s.bid)
        if outlet_id:
            q = q.filter_by(outlet_id=outlet_id)
        return [{"id": str(c.id), "outlet_id": str(c.outlet_id), "status": c.status, "opening_stock": c.opening_stock, "created_by": c.created_by, "created_at": c.created_at.isoformat() if c.created_at else None}
                for c in q.order_by(M.CanteenStockCount.created_at.desc()).limit(50).all()]

    @r.get("/stock/counts/{count_id}")
    def count_get(count_id: str, s: Scope = D):
        c = s.db.query(M.CanteenStockCount).filter_by(id=count_id, business_id=s.bid).first()
        if not c:
            raise K.CanteenError("NOT_FOUND", "Count not found.", 404)
        costs = _sees_costs(s)
        return {"id": str(c.id), "status": c.status, "opening_stock": c.opening_stock, "outlet_id": str(c.outlet_id),
                "lines": [{"item_id": str(l.item_id), "counted_qty": float(l.counted_qty) if l.counted_qty is not None else None, "unit_cost": float(l.unit_cost) if costs and l.unit_cost is not None else None}
                          for l in s.db.query(M.CanteenStockCountLine).filter_by(count_id=c.id).all()]}

    @r.put("/stock/counts/{count_id}/lines")
    def count_lines(count_id: str, body: CountLinesBody, s: Scope = D):
        return {"entered": S.enter_lines(s.db, s.bid, count_id, [l.model_dump() for l in body.lines], s.actor)}

    @r.post("/stock/counts/{count_id}/post")
    def count_post(count_id: str, s: Scope = D):
        return S.post_count(s.db, s.bid, count_id, s.actor)

    # ----------------------------------------------------------------------------- wallet view and audit (shared)
    @r.get("/outbox")
    def outbox(channel: Optional[str] = None, status: Optional[str] = None, s: Scope = D):
        if not s.actor.is_owner_or_admin:
            raise K.CanteenError("OWNER_ONLY", "Only the Owner can open this.", 403)
        q = s.db.query(M.CanteenOutbox).filter_by(business_id=s.bid)
        if channel:
            q = q.filter_by(channel=channel.upper())
        if status:
            q = q.filter_by(status=status.upper())
        return [{"id": str(o.id), "at": o.created_at.isoformat(), "channel": o.channel, "template": o.template, "recipient_type": o.recipient_type, "address": o.address, "title": o.title, "body": o.body,
                 "status": o.status, "attempts": o.attempts, "last_error": o.last_error} for o in q.order_by(M.CanteenOutbox.created_at.desc()).limit(300).all()]

    @r.get("/reports/{name}")
    def report(name: str, outlet_id: Optional[str] = None, frm: Optional[date] = Query(None, alias="from"), to: Optional[date] = None, student_id: Optional[str] = None, s: Scope = D):
        if s.bu is not None:
            K.perm_of(s.db, s.bu).need("can_view_reports")
        costs = _sees_costs(s)
        if not costs and name in TP.COST_REPORTS:
            raise K.CanteenError("CANTEEN_NOT_ALLOWED", "This report shows buying prices, which have not been allowed for you.", 403)
        out = RP.run(s.db, s.bid, name, outlet_id, frm, to, student_id)
        return out if costs else TP.without_costs(out)

    if admin:
        @r.post("/wallet/opening-balance")
        def opening(body: OpeningBody, s: Scope = D):
            return W.opening_balance(s.db, s.bid, body.model_dump(), s.actor)
        return r

    # ============================================================================= staff only (never offered to the Smart Bizna Admin)
    @r.post("/wallet/opening-balance")
    def opening_staff(body: OpeningBody, s: Scope = D):
        if not s.actor.is_owner:
            raise K.CanteenError("OWNER_ONLY", "Only the Owner can record an opening balance.", 403)
        return W.opening_balance(s.db, s.bid, body.model_dump(), s.actor)

    @r.get("/grid")
    def grid(outlet_id: str, s: Scope = D):
        o = K.outlet_of(s.db, s.bid, outlet_id, K.perm_of(s.db, s.bu))
        return C.grid(s.db, s.bid, o, R.eat_day(K.now()))

    @r.post("/sales")
    def sale(body: SaleBody, s: Scope = D):
        if body.business_id and str(body.business_id).strip().lower() != str(s.bid):
            raise K.CanteenError("BUSINESS_MISMATCH", "This record was made for a different business and was not saved.")
        d = body.model_dump()
        d["lines"] = [l for l in d["lines"]]
        _need_sell(s, body.trading_at)
        return CS.create_sale(s.db, s.bid, s.bu, d, s.actor)

    @r.post("/sales/{client_id}/void")
    def sale_void(client_id: str, body: VoidBody, s: Scope = D):
        cs = s.db.query(M.CanteenSale).filter_by(business_id=s.bid, client_id=client_id).first()
        if not cs:
            raise K.CanteenError("NOT_FOUND", "Sale not found.", 404)
        if not s.actor.is_owner and str(cs.user_id) != str(s.bu.id):
            raise K.CanteenError("NOT_YOURS", "You can only void sales you made yourself.", 403)
        if cs.trading_day != R.eat_day(K.now()):
            raise K.CanteenError("WINDOW_CLOSED", "A sale can only be voided on the day it was made.")
        CS.reverse_sale(s.db, cs, s.actor)
        from app.models.business_ops import BusinessSale
        bs = s.db.query(BusinessSale).filter_by(business_id=s.bid, client_id=client_id).first()
        if bs and bs.status != "voided":
            bs.status, bs.version, bs.void_reason, bs.voided_by, bs.voided_at = "voided", bs.version + 1, (body.reason or "Voided")[:120], s.bu.id, K.now()
            lipa = s.db.query(__import__("app.models.business_lipa_later", fromlist=["x"]).BusinessLipaLaterRecord).filter_by(sale_id=bs.id).first()
            if lipa is not None:
                lipa.status = "voided"
        s.db.commit()
        return {"status": "voided", "receipt_no": cs.receipt_no}

    @r.get("/sales")
    def sales_list(outlet_id: Optional[str] = None, day: Optional[date] = None, s: Scope = D):
        q = s.db.query(M.CanteenSale).filter(M.CanteenSale.business_id == s.bid, M.CanteenSale.trading_day == (day or R.eat_day(K.now())))
        if outlet_id:
            q = q.filter(M.CanteenSale.outlet_id == outlet_id)
        if not s.actor.is_owner:
            q = q.filter(M.CanteenSale.user_id == s.bu.id)
        costs = _sees_costs(s)
        return [{"id": str(c.id), "client_id": c.client_id, "receipt_no": c.receipt_no, "at": c.trading_at.isoformat(), "total": float(c.total), "payment_method": c.payment_method, "status": c.status,
                 "items": c.items if costs else [{k: v for k, v in (i or {}).items() if k != "unit_cost"} for i in c.items]} for c in q.order_by(M.CanteenSale.trading_at.desc()).limit(200).all()]

    @r.post("/wallet/topup")
    def topup(body: TopupBody, s: Scope = D):
        return W.topup(s.db, s.bid, s.bu, body.model_dump(), s.actor)

    @r.get("/wallet/approvals")
    def approvals(status: str = "PENDING", s: Scope = D):
        if not s.actor.is_owner:
            raise K.CanteenError("OWNER_ONLY", "Only the Owner can see top-up approvals.", 403)
        names = {x.id: x.full_name for x in s.db.query(M.CanteenStudent).filter_by(business_id=s.bid).all()}
        return [{"id": str(a.id), "student": names.get(a.student_id), "student_id": str(a.student_id), "amount": float(a.amount), "received_from": a.received_from, "handed_over_by": a.handed_over_by,
                 "requested_by": a.requested_by_name, "status": a.status, "at": a.created_at.isoformat()} for a in s.db.query(M.CanteenTopupApproval).filter_by(business_id=s.bid, status=status.upper()).order_by(M.CanteenTopupApproval.created_at).all()]

    @r.post("/wallet/approvals/{approval_id}/decide")
    def decide(approval_id: str, body: DecideBody, s: Scope = D):
        return W.decide(s.db, s.bid, approval_id, body.approve, body.reason, s.actor)

    @r.post("/wallet/refund")
    def refund(body: RefundBody, s: Scope = D):
        return W.refund(s.db, s.bid, body.model_dump(), s.actor)

    @r.post("/students/{student_id}/loyalty/redeem")
    def redeem(student_id: str, body: RedeemBody, s: Scope = D):
        return CS.redeem_points(s.db, s.bid, student_id, body.points, body.client_id, s.actor)

    @r.post("/stock/receive")
    def receive(body: ReceiveBody, s: Scope = D):
        return S.receive(s.db, s.bid, s.bu, body.model_dump(), s.actor)

    @r.post("/stock/writeoff")
    def writeoff(body: WriteoffBody, s: Scope = D):
        return S.write_off(s.db, s.bid, s.bu, body.model_dump(), s.actor)

    @r.post("/stock/transfer")
    def transfer(body: TransferBody, s: Scope = D):
        return S.transfer(s.db, s.bid, body.model_dump(), s.actor)

    @r.get("/stock/ledger")
    def ledger(outlet_id: Optional[str] = None, item_id: Optional[str] = None, s: Scope = D):
        if not s.actor.is_owner:
            raise K.CanteenError("OWNER_ONLY", "Only the Owner can open the stock ledger.", 403)
        q = s.db.query(M.CanteenStockLedger).filter_by(business_id=s.bid)
        if outlet_id:
            q = q.filter_by(outlet_id=outlet_id)
        if item_id:
            q = q.filter_by(item_id=item_id)
        return [{"at": l.created_at.isoformat(), "outlet_id": str(l.outlet_id), "item_id": str(l.item_id), "kind": l.kind, "qty": float(l.qty), "unit_cost": float(l.unit_cost), "qty_after": float(l.qty_after),
                 "by": l.actor_name, "note": l.note} for l in q.order_by(M.CanteenStockLedger.created_at.desc()).limit(300).all()]

    @r.post("/preorders")
    def preorder(body: PreorderBody, s: Scope = D):
        _need_sell(s)
        return CS.create_preorder(s.db, s.bid, s.bu, body.model_dump(), s.actor)

    @r.get("/preorders")
    def preorders_list(outlet_id: Optional[str] = None, day: Optional[date] = None, status: Optional[str] = None, s: Scope = D):
        q = s.db.query(M.CanteenPreorder).filter_by(business_id=s.bid)
        if outlet_id:
            q = q.filter_by(outlet_id=outlet_id)
        if day:
            q = q.filter_by(pickup_day=day)
        if status:
            q = q.filter_by(status=status.upper())
        names = {x.id: x.full_name for x in s.db.query(M.CanteenStudent).filter_by(business_id=s.bid).all()}
        return [{"id": str(p.id), "collection_no": p.collection_no, "student_id": str(p.student_id), "student": names.get(p.student_id), "ordered_by": p.ordered_by_name, "pickup_day": p.pickup_day.isoformat(),
                 "status": p.status, "total": float(p.total), "lines": p.lines, "source": p.source} for p in q.order_by(M.CanteenPreorder.pickup_day, M.CanteenPreorder.collection_no).limit(300).all()]

    @r.post("/preorders/{preorder_id}/collect")
    def preorder_collect(preorder_id: str, s: Scope = D):
        _need_sell(s)
        return CS.collect_preorder(s.db, s.bid, s.bu, preorder_id, s.actor)

    @r.post("/preorders/{preorder_id}/cancel")
    def preorder_cancel(preorder_id: str, s: Scope = D):
        po = s.db.query(M.CanteenPreorder).filter_by(id=preorder_id, business_id=s.bid).first()
        if not po:
            raise K.CanteenError("NOT_FOUND", "Pre-order not found.", 404)
        if not CS.release_preorder(s.db, po, s.actor, "CANCELLED"):
            raise K.CanteenError("NOT_HELD", "This pre-order is no longer waiting for collection.")
        s.db.commit()
        return {"status": "cancelled"}

    @r.get("/shift/summary")
    def shift_summary(outlet_id: str, day: Optional[date] = None, s: Scope = D):
        K.outlet_of(s.db, s.bid, outlet_id, K.perm_of(s.db, s.bu))
        return RP.shift_summary(s.db, s.bid, outlet_id, s.bu, day)

    @r.post("/shift/close")
    def shift_close(body: ShiftBody, s: Scope = D):
        return RP.close_shift(s.db, s.bid, s.bu, body.model_dump(), s.actor)

    @r.get("/purchase-orders/suggested")
    def po_suggested(outlet_id: str, s: Scope = D):
        if not s.actor.is_owner:
            raise K.CanteenError("OWNER_ONLY", "Only the Owner can open purchase orders.", 403)
        return {"groups": S.suggest_orders(s.db, s.bid, outlet_id)}

    def _po(s, po_id):
        po = s.db.query(M.CanteenPurchaseOrder).filter_by(id=po_id, business_id=s.bid).first()
        if not po:
            raise K.CanteenError("NOT_FOUND", "Purchase order not found.", 404)
        return po

    @r.post("/purchase-orders")
    def po_save(body: PoBody, s: Scope = D):
        if not s.actor.is_owner:
            raise K.CanteenError("OWNER_ONLY", "Only the Owner can save purchase orders.", 403)
        po = S.save_order(s.db, s.bid, body.model_dump(), s.actor)
        return {"id": str(po.id), "po_no": po.po_no, "status": po.status}

    @r.post("/purchase-orders/{po_id}/shared")
    def po_shared(po_id: str, s: Scope = D):
        if not s.actor.is_owner:
            raise K.CanteenError("OWNER_ONLY", "Only the Owner can share purchase orders.", 403)
        S.mark_shared(s.db, _po(s, po_id), s.actor)
        return {"status": "SHARED"}

    @r.post("/purchase-orders/{po_id}/send-email")
    def po_email(po_id: str, body: EmailBody, s: Scope = D):
        if not s.actor.is_owner:
            raise K.CanteenError("OWNER_ONLY", "Only the Owner can e-mail purchase orders.", 403)
        po = _po(s, po_id)
        sup = s.db.query(M.CanteenSupplier).filter_by(id=po.supplier_id).first() if po.supplier_id else None
        text = body.text or S.order_text(po.supplier_name or "", "", po.lines, float(po.total))
        return S.send_order_email(s.db, po, body.to or (sup.email if sup else None), text, s.actor, body.confirm, K.settings_of(s.db, s.bid).purchase_email_cc)

    @r.get("/queries")
    def queries(s: Scope = D):
        return RP.run(s.db, s.bid, "queries")["rows"]

    @r.get("/queries/open")
    def queries_open(s: Scope = D):
        return [{"id": str(q.id), "student_id": str(q.student_id), "ref_type": q.ref_type, "ref_id": q.ref_id, "message": q.message, "at": q.created_at.isoformat()}
                for q in s.db.query(M.CanteenQuery).filter_by(business_id=s.bid, status="OPEN").order_by(M.CanteenQuery.created_at).all()]

    @r.post("/queries/{query_id}/answer")
    def query_answer(query_id: str, body: AnswerBody, s: Scope = D):
        return P.answer_query(s.db, s.bid, query_id, body.answer, s.actor)

    return r


staff_router = build("/canteen", staff_scope, False, "School Canteen")
admin_router = build("/admin/canteen/{business_id}", admin_scope, True, "School Canteen (Smart Bizna Admin)")
admin_list_router = APIRouter(prefix="/admin/canteen", tags=["School Canteen (Smart Bizna Admin)"])


@admin_list_router.get("/businesses")
def canteen_businesses(admin=Depends(require_admin), db: Session = Depends(get_db)):
    from sqlalchemy import func
    rows = db.query(Business).filter(Business.business_type_code == CANTEEN_TYPE).order_by(Business.business_name).all()
    counts = dict(db.query(M.CanteenOutlet.business_id, func.count(M.CanteenOutlet.id)).group_by(M.CanteenOutlet.business_id).all())
    return [{"id": str(b.id), "name": b.business_name, "status": b.status, "outlets_count": counts.get(b.id, 0)} for b in rows]


# ------------------------------------------------------------------------------------------------- integration clients (Mizizi readiness)
class ClientBody(BaseModel):
    name: str = Field(min_length=2, max_length=60)
    scopes: List[str] = ["parent:read"]
    business_ids: List[str] = []


def _client_dict(c):
    return {"id": str(c.id), "name": c.name, "scopes": c.scopes, "business_ids": c.business_ids, "active": c.active, "created_at": c.created_at.isoformat() if c.created_at else None}


@admin_list_router.get("/integration-clients")
def clients_list(admin=Depends(require_admin), db: Session = Depends(get_db)):
    """EMPTY until an integration is agreed. Nothing in Smart Bizna calls Mizizi; a client only lets an outside system READ the Parent API."""
    return [_client_dict(c) for c in db.query(M.CanteenIntegrationClient).order_by(M.CanteenIntegrationClient.created_at).all()]


@admin_list_router.post("/integration-clients")
def clients_add(body: ClientBody, admin=Depends(require_admin), db: Session = Depends(get_db)):
    """Creates an INACTIVE client and returns its key ONCE (only a hash is stored). Switch it on with PATCH {active:true} when the integration is agreed."""
    import hashlib
    import secrets
    key = "sbk_" + secrets.token_urlsafe(32)
    c = M.CanteenIntegrationClient(name=body.name.strip(), key_hash=hashlib.sha256(key.encode()).hexdigest(), scopes=[x for x in body.scopes if x in ("parent:read",)], business_ids=body.business_ids, active=False)
    db.add(c)
    K.audit(db, None, K.Actor("ADMIN", admin.id, admin.name), "INTEGRATION_CLIENT_ADD", "canteen_integration_client", None, {"name": body.name})
    db.commit()
    return dict(_client_dict(c), key=key, note="Keep this key now. It is not shown again.")


@admin_list_router.patch("/integration-clients/{client_id}")
def clients_patch(client_id: str, body: dict, admin=Depends(require_admin), db: Session = Depends(get_db)):
    c = db.query(M.CanteenIntegrationClient).filter_by(id=client_id).first()
    if not c:
        raise K.CanteenError("NOT_FOUND", "Client not found.", 404)
    if "active" in body:
        c.active = bool(body["active"])
    if "business_ids" in body:
        c.business_ids = [str(b) for b in body["business_ids"] or []]
    K.audit(db, None, K.Actor("ADMIN", admin.id, admin.name), "INTEGRATION_CLIENT_EDIT", "canteen_integration_client", c.id, {k: body.get(k) for k in ("active", "business_ids") if k in body})
    db.commit()
    return _client_dict(c)
