# backend/app/routers/business_stock.py
# SMART BIZNA RELEASE 5.5 build 2 step 3: stock copies passed between the phones of ONE business. The server relays and stores; it does no stock arithmetic.
#   GET  /business/stock              items, the quantities copy, change lines not yet folded in, daily records
#   POST /business/stock/push         a phone sends its item changes and change lines (each with a unique id: resending never counts twice)
#   PUT  /business/stock/quantities   the Owner's phone sends the folded quantities and daily records; those lines are then dropped
#   GET  /admin/businesses/{id}/stock the Administrator's read-only view
# Buying prices are never sent to a person without a stock permission.
# Step 4: a school canteen uses the same routes. Its item list is the canteen catalogue (one entry per outlet, "<outlet id>|<item id>"), so phones send it no items;
# the quantities held for accepted pre-orders come with the answer.
import base64
import binascii
import uuid
from datetime import datetime, date, timedelta, timezone
from typing import List, Optional, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.auth import require_admin, get_current_rider
from app.database import get_db
from app.models.business import (Business, BusinessStockItem, BusinessStockQuantity, BusinessStockLine, BusinessStockDay, BusinessUserPermission, BusinessStockPhoto,
                                  BusinessSupplier)
from app.routers.business_ops import Ctx, get_ctx, business_header, PURCHASE
from app.services import team_permissions as TP, canteen_copy as CP, canteen_core as K, line_fingerprints as fp

router = APIRouter(prefix="/business/stock", tags=["business-stock"])
admin_router = APIRouter(prefix="/admin/businesses", tags=["admin-businesses"], dependencies=[Depends(require_admin)])

ID = Field(min_length=4, max_length=64)
STOCK_ID = Field(min_length=4, max_length=80)          # a canteen stock id is two ids: outlet and item
QTY = Field(default=None, ge=-10**12, le=10**12)
# what a person needs to send each kind of line. OWNER = the Owner only
NEEDS = {"ITEM_ADDED": ("items_prices",), "ITEM_CHANGED": ("items_prices",), "OPENING": ("receive_stock",), "RECEIVE": ("receive_stock",),
         "PURCHASE": ("receive_stock",), "SUPPLIER_BUY": ("receive_stock",), "SALE": ("sell",), "VOID": ("sell", "receive_stock"), "WRITEOFF": ("writeoff",),
         "COUNT_REQUEST": ("count_stock",), "WRITEOFF_REQUEST": ("writeoff",), "WRITEOFF_REJECTED": (), "COUNT": (), "COUNT_REJECTED": ()}
DAYS_KEPT, IDS_KEPT, DAYS_SENT = 366, 92, 124        # 124: this month and the 3 before it, as the phone keeps
MAX_PHOTOS = 2000
COST_DAY_KEYS = ("sold_cost", "lost_cost", "spend", "owed")
PHOTO_ID = r"^[a-f0-9]{16,64}$"


class ItemIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = ID
    name: str = Field(min_length=2, max_length=60)
    category: str = Field(default="Other", max_length=40)
    kind: Literal["GOODS", "BY_MEASURE", "SERVICE"]
    price: float = Field(gt=0, le=100_000_000)
    reorder: Optional[float] = Field(default=None, ge=0, le=1_000_000)
    active: bool = True
    photo: Optional[str] = Field(default=None, max_length=64)
    supplier_id: Optional[str] = Field(default=None, max_length=64)
    updated_at: datetime


class SupplierIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = ID
    name: str = Field(min_length=2, max_length=80)
    phone: Optional[str] = Field(default=None, max_length=20)
    email: Optional[str] = Field(default=None, max_length=120)
    active: bool = True
    updated_at: datetime


class LineIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = ID
    type: Literal["ITEM_ADDED", "ITEM_CHANGED", "OPENING", "RECEIVE", "PURCHASE", "SALE", "VOID", "WRITEOFF", "WRITEOFF_REQUEST", "WRITEOFF_REJECTED", "COUNT_REQUEST", "COUNT", "COUNT_REJECTED", "SUPPLIER_BUY"]
    item_id: str = STOCK_ID
    at: datetime
    of_at: Optional[datetime] = None
    qty_m: Optional[int] = QTY
    counted_m: Optional[int] = Field(default=None, ge=0, le=10**12)
    cost: Optional[float] = Field(default=None, ge=0, le=100_000_000)
    price: Optional[float] = Field(default=None, ge=0, le=100_000_000)
    expiry: Optional[date] = None
    reason: Optional[str] = Field(default=None, max_length=40)
    ref: Optional[str] = Field(default=None, max_length=64)
    request_id: Optional[str] = Field(default=None, max_length=64)
    before: Optional[dict] = None
    after: Optional[dict] = None
    supplier_id: Optional[str] = Field(default=None, max_length=64)         # SUPPLIER_BUY: money of one purchase from a supplier
    amount: Optional[float] = Field(default=None, ge=-100_000_000, le=100_000_000)
    method: Optional[str] = Field(default=None, max_length=12)


class PushIn(BaseModel):
    items: List[ItemIn] = Field(default_factory=list, max_length=500)
    lines: List[LineIn] = Field(default_factory=list, max_length=500)
    suppliers: List[SupplierIn] = Field(default_factory=list, max_length=500)


class QuantitiesIn(BaseModel):
    version: int = Field(ge=0)                                  # the version this was worked out from
    data: dict
    folded: List[str] = Field(default_factory=list, max_length=5000)
    days: dict = Field(default_factory=dict)                    # {"YYYY-MM-DD": {...}}


def _now():
    return datetime.now(timezone.utc)


def _aware(t):
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def _is_canteen(c: Ctx) -> bool:
    return c.biz.business_type_code == "school_canteen"


def _canteen_outlets(db, c: Ctx):
    """The outlets this person may work at (None = all of them)."""
    if c.is_owner:
        return None
    perm = K.perm_of(db, c.bu)
    from app.models import canteen as M
    return {str(o.id) for o in db.query(M.CanteenOutlet).filter_by(business_id=c.biz.id).all() if perm.outlet_ok(o.id)}


def _perms(db, c: Ctx):
    perms = TP.load(db, c.bu, c.biz.business_type_code)
    return perms, TP.sees_costs(perms, c.is_owner) or TP.access_of(c.bu)["buying_prices"]


def _may(db, c: Ctx, perms, needed, when) -> bool:
    """Held now, or the person HAD it and the line was made before it was taken away (unsent work is kept). A permission never held accepts nothing, whatever the date says."""
    if c.is_owner or any(perms.get(p) for p in needed):
        return True
    row = db.query(BusinessUserPermission).filter_by(business_user_id=c.bu.id).first()
    return any(t and _aware(when) < _aware(t) for t in (TP.held_until(row, p) for p in needed))


# what a Sales/Service Person needs, from their Items and Stock switches, for these kinds of line
STAFF_NEEDS = {"ITEM_ADDED": "add_item", "ITEM_CHANGED": "add_item", "WRITEOFF_REQUEST": "write_off", "COUNT_REQUEST": "stock_count"}      # never a write-off or count itself: the Owner approves


def _mine(db, c: Ctx, item_id: str) -> bool:
    """Did this person add the item? (An item they added is theirs to edit.)"""
    if _is_canteen(c):
        from app.models import canteen as M
        try:
            cid = uuid.UUID(item_id.split("|")[-1])
        except ValueError:
            return False
        return db.query(M.CanteenItem.id).filter_by(id=cid, business_id=c.biz.id, created_by=str(c.bu.id)).first() is not None
    row = db.query(BusinessStockItem).filter_by(business_id=c.biz.id, item_id=item_id).first()
    return bool(row and (row.data or {}).get("created_by") == str(c.bu.id))


def _staff_line(db, c: Ctx, ln) -> bool:
    if ln.type == "WRITEOFF_REQUEST" and ln.qty_m:               # a request moves no stock
        return False
    key = STAFF_NEEDS.get(ln.type)
    if c.is_owner or not key or not TP.had_access(c.bu, key, _aware(ln.at)):
        return False
    return ln.type != "ITEM_CHANGED" or _mine(db, c, ln.item_id)


def _supplier_there(db, bid, sp: "SupplierIn", canteen: bool):
    """None = a new supplier. True = already there and this copy is the same or older. False = it would change the Owner's supplier."""
    if not canteen:
        row = db.query(BusinessSupplier).filter_by(business_id=bid, supplier_id=sp.id).first()
        if row is None:
            return None
        return _aware(sp.updated_at) <= _aware(row.saved_at)
    from app.models import canteen as M
    try:
        sid = uuid.UUID(sp.id)
    except ValueError:
        return False
    row = db.query(M.CanteenSupplier).filter_by(id=sid, business_id=bid).first()
    if row is None:
        return None
    return " ".join(sp.name.split()).lower() == row.name.lower()


def _suppliers(db, bid, canteen: bool) -> list:
    if canteen:
        from app.models import canteen as M
        return [{"id": str(s.id), "name": s.name, "phone": s.phone, "email": s.email, "active": bool(s.active), "updated_at": None}
                for s in db.query(M.CanteenSupplier).filter_by(business_id=bid).order_by(M.CanteenSupplier.name)]
    return [r.data for r in db.query(BusinessSupplier).filter_by(business_id=bid)]


def _save_supplier(db, bid, sp: "SupplierIn", canteen: bool) -> bool:
    """Only the Owner sends these. False = it could not be read."""
    if not canteen:
        row = db.query(BusinessSupplier).filter_by(business_id=bid, supplier_id=sp.id).with_for_update().first()
        if row is None:
            db.add(BusinessSupplier(business_id=bid, supplier_id=sp.id, data=sp.model_dump(mode="json"), saved_at=_aware(sp.updated_at)))
        elif _aware(sp.updated_at) >= _aware(row.saved_at):
            row.data, row.saved_at = sp.model_dump(mode="json"), _aware(sp.updated_at)
        return True
    from app.models import canteen as M
    try:
        sid = uuid.UUID(sp.id)
    except ValueError:
        return False
    row = db.query(M.CanteenSupplier).filter_by(id=sid).first()
    if row is not None and str(row.business_id) != str(bid):
        return False
    name = " ".join(sp.name.split())
    taken = {n.lower() for (n,) in db.query(M.CanteenSupplier.name).filter(M.CanteenSupplier.business_id == bid, M.CanteenSupplier.id != sid)}
    out, k = name, 2
    while out.lower() in taken:                       # added on another phone under the same name
        out, k = f"{name[:74]} ({k})", k + 1
    if row is None:
        row = M.CanteenSupplier(id=sid, business_id=bid, name=out)
        db.add(row)
    row.name, row.phone, row.email, row.active = out, (sp.phone or None) and sp.phone[:15], sp.email or None, sp.active
    db.flush()
    return True


def _without_cost(d: dict) -> dict:
    return {k: v for k, v in d.items() if k not in ("cost", "avg_cost")}


def stock_ctx(rider=Depends(get_current_rider), bid: Optional[str] = Depends(business_header), db: Session = Depends(get_db)) -> Ctx:
    return get_ctx(db, rider, bid)                 # the caller's membership of the ONE business named on the request; a switched-off person is refused


@router.get("")
def get_stock(c: Ctx = Depends(stock_ctx), db: Session = Depends(get_db)):
    perms, costs = _perms(db, c)
    bid = c.biz.id
    q = db.query(BusinessStockQuantity).filter_by(business_id=bid).with_for_update(read=True).first()     # the copy and the lines are read as one
    lines = [r.data for r in db.query(BusinessStockLine).filter_by(business_id=bid, folded=False).order_by(BusinessStockLine.received_at, BusinessStockLine.line_id)]
    qdata = dict(q.data) if q else {}
    if not costs:
        # the money paid to a supplier goes only to the person who recorded it (their phone needs it to undo it)
        mine = str(c.bu.id)
        lines = [_without_cost(x) if (x.get("by") or {}).get("id") == mine or x.get("type") != "SUPPLIER_BUY"
                 else {k: v for k, v in _without_cost(x).items() if k != "amount"} for x in lines]
        qdata = {k: _without_cost(v) if isinstance(v, dict) else v for k, v in qdata.items()}
    days = {}
    if c.is_owner or perms.get("receive_stock") or perms.get("items_prices"):     # for the suggested order; reports are the Owner's only
        since = date.today() - timedelta(days=DAYS_SENT)
        days = {d.day.isoformat(): d.data for d in db.query(BusinessStockDay).filter(BusinessStockDay.business_id == bid, BusinessStockDay.day >= since)}
        if not costs:
            days = {day: {i: {k: v for k, v in row.items() if k not in COST_DAY_KEYS} for i, row in items_.items()} for day, items_ in days.items()}
    extra = {"suppliers": _suppliers(db, bid, _is_canteen(c))}
    if _is_canteen(c):
        items = CP.stock_items(db, bid, _canteen_outlets(db, c))
        extra["reserved"] = CP.reserved(db, bid)
    else:
        items = [r.data for r in db.query(BusinessStockItem).filter_by(business_id=bid)]
    return {"business_id": str(bid), "server_time": _now().isoformat(), **extra,
            "items": items,
            "quantities": {"version": q.version if q else 0, "as_of": q.as_of.isoformat() if q else None, "data": qdata},
            "lines": lines, "days": days}


@router.post("/push")
def push_stock(body: PushIn, c: Ctx = Depends(stock_ctx), db: Session = Depends(get_db)):
    perms, _costs = _perms(db, c)
    bid, who = c.biz.id, {"id": str(c.bu.id), "name": (c.bu.full_name or "")[:80], "role": c.bu.role}
    out = {"items": [], "lines": [], "suppliers": [], "rejected": []}
    for sp in body.suppliers:                              # before the items and lines that name them
        there = None if c.is_owner else _supplier_there(db, bid, sp, _is_canteen(c))
        allowed = c.is_owner or TP.had_access(c.bu, "add_supplier", _aware(sp.updated_at))
        if allowed and there is True:                      # a Sales/Service Person adds suppliers; they never change one
            out["suppliers"].append(sp.id)
        elif allowed and there is None and _save_supplier(db, bid, sp, _is_canteen(c)):
            out["suppliers"].append(sp.id)
        else:
            out["rejected"].append({"id": sp.id, "reason": "NOT_ALLOWED"})
    for it in body.items:
        if _is_canteen(c):                                          # canteen items are kept in the canteen catalogue
            out["rejected"].append({"id": it.id, "reason": "NOT_ALLOWED"})
            continue
        if not c.is_owner and not TP.had_access(c.bu, "add_item", _aware(it.updated_at)):
            out["rejected"].append({"id": it.id, "reason": "NOT_ALLOWED"})
            continue
        row = db.query(BusinessStockItem).filter_by(business_id=bid, item_id=it.id).with_for_update().first()
        data = it.model_dump(mode="json")
        if row is None:
            data["created_by"] = who["id"]
            db.add(BusinessStockItem(business_id=bid, item_id=it.id, data=data, saved_at=_aware(it.updated_at), updated_by=who["name"]))
        else:
            old = row.data or {}
            newer = _aware(it.updated_at) >= _aware(row.saved_at)            # the latest save wins
            if not c.is_owner:
                if old.get("created_by") != who["id"]:                        # somebody else's item: only a late resend is quietly accepted
                    if _aware(it.updated_at) > _aware(row.saved_at):
                        out["rejected"].append({"id": it.id, "reason": "NOT_ALLOWED"})
                        continue
                    newer = False
                data["active"] = old.get("active", True)                      # removing an item from the list stays with the Owner
            if newer:
                if old.get("created_by"):
                    data["created_by"] = old["created_by"]
                row.data, row.saved_at, row.updated_by = data, _aware(it.updated_at), who["name"]
        out["items"].append(it.id)
    db.flush()
    have = {r[0] for r in db.query(BusinessStockLine.line_id).filter(BusinessStockLine.business_id == bid, BusinessStockLine.line_id.in_([x.id for x in body.lines]))}
    copy = db.query(BusinessStockQuantity).filter_by(business_id=bid).first()
    seen = copy.recent_line_fingerprints if copy else None
    received = _now()
    for n, ln in enumerate(body.lines):
        if ln.id in have or fp.contains(seen, ln.id):                       # sent before: counted once
            out["lines"].append(ln.id)
            continue
        buying = ln.type in ("PURCHASE", "SUPPLIER_BUY", "VOID") and c.was_allowed_at(PURCHASE, ln.at)        # Business Purchases is how stock comes in
        if not buying and not _may(db, c, perms, NEEDS[ln.type], ln.at) and not _staff_line(db, c, ln):
            out["rejected"].append({"id": ln.id, "reason": "NOT_ALLOWED"})
            continue
        data = ln.model_dump(mode="json", exclude_none=True, exclude={"before", "after"})
        data.update({k: v for k, v in (("before", ln.before), ("after", ln.after)) if v is not None})      # kept whole: "expiry cleared" is a null inside them
        data["by"] = who                                                    # who did it is what the server knows, not what the phone says
        db.add(BusinessStockLine(business_id=bid, line_id=ln.id, data=data, folded=False, received_at=received + timedelta(microseconds=n)))
        have.add(ln.id)
        out["lines"].append(ln.id)
    try:
        db.commit()
    except IntegrityError:                                                  # the same send arriving twice at once: the phone simply sends again
        db.rollback()
        raise HTTPException(409, {"code": "TRY_AGAIN", "message": "Please try again."})
    return out


class PhotoIn(BaseModel):
    id: str = Field(pattern=PHOTO_ID)
    data: str = Field(min_length=100, max_length=200_000)


@router.post("/photos")
def put_photo(body: PhotoIn, c: Ctx = Depends(stock_ctx), db: Session = Depends(get_db)):
    """One small JPEG taken on a phone. Only a person who may change items can add one."""
    perms, _costs = _perms(db, c)
    # a picture taken before "Add item" was switched off still arrives
    if not (c.is_owner or TP.access_of(c.bu)["add_item"] or "add_item" in ((c.bu.stock_access or {}).get("removed_at") or {})):
        raise HTTPException(403, {"code": "NOT_ALLOWED", "message": "Only the Business Owner can add item pictures."})
    if _is_canteen(c):
        raise HTTPException(422, {"code": "USE_CATALOGUE", "message": "Canteen pictures are kept with the canteen items."})
    try:
        raw = base64.b64decode(body.data, validate=True)
    except (ValueError, binascii.Error):
        raw = b""
    if not raw.startswith(b"\xff\xd8\xff"):
        raise HTTPException(422, {"code": "BAD_PICTURE", "message": "That is not a JPEG picture."})
    if not db.query(BusinessStockPhoto.photo_id).filter_by(business_id=c.biz.id, photo_id=body.id).first():
        if db.query(BusinessStockPhoto).filter_by(business_id=c.biz.id).count() >= MAX_PHOTOS:
            raise HTTPException(422, {"code": "TOO_MANY", "message": "This business has reached its picture limit."})
        db.add(BusinessStockPhoto(business_id=c.biz.id, photo_id=body.id, data=body.data, saved_at=_now()))
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
    return {"id": body.id}


@router.get("/photos")
def get_photos(ids: str, c: Ctx = Depends(stock_ctx), db: Session = Depends(get_db)):
    """The pictures asked for (at most 20 a call), for any member of this business."""
    wanted = [x for x in ids.split(",") if x][:20]
    rows = db.query(BusinessStockPhoto).filter(BusinessStockPhoto.business_id == c.biz.id, BusinessStockPhoto.photo_id.in_(wanted)).all()
    return {"business_id": str(c.biz.id), "photos": {r.photo_id: r.data for r in rows}}


@router.put("/quantities")
def put_quantities(body: QuantitiesIn, c: Ctx = Depends(stock_ctx), db: Session = Depends(get_db)):
    if not c.is_owner:
        raise HTTPException(403, {"code": "OWNER_ONLY", "message": "Only the Business Owner's phone can do this."})
    bid = c.biz.id
    conflict = HTTPException(409, {"code": "STALE", "message": "A newer copy is already there."})
    q = db.query(BusinessStockQuantity).filter_by(business_id=bid).with_for_update().first()
    if (q.version if q else 0) != body.version:
        raise conflict
    if q is None:
        q = BusinessStockQuantity(business_id=bid, version=0, data={}, as_of=_now())
        db.add(q)
    q.version, q.data, q.as_of = body.version + 1, body.data, _now()
    if body.folded:                                     # the day's record holds the figures now: the lines go, only an 8-byte fingerprint of each stays
        q.recent_line_fingerprints = fp.add(q.recent_line_fingerprints, date.today(), body.folded, IDS_KEPT)
        db.query(BusinessStockLine).filter(BusinessStockLine.business_id == bid, BusinessStockLine.line_id.in_(body.folded)).delete(synchronize_session=False)
    for key, data in body.days.items():
        try:
            day = date.fromisoformat(key)
        except ValueError:
            raise HTTPException(422, {"code": "BAD_DAY", "message": "A day is not a date."})
        row = db.query(BusinessStockDay).filter_by(business_id=bid, day=day).first()
        if row is None:
            db.add(BusinessStockDay(business_id=bid, day=day, data=data))
        else:
            row.data = data
    db.query(BusinessStockDay).filter(BusinessStockDay.business_id == bid, BusinessStockDay.day < date.today() - timedelta(days=DAYS_KEPT)).delete(synchronize_session=False)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise conflict
    return {"version": q.version}


@admin_router.get("/{business_id}/stock")
def admin_stock(business_id: str, db: Session = Depends(get_db)):
    """Read only. Quantities are as the Owner's phone last sent them; nothing is worked out here."""
    import uuid
    try:
        bid = uuid.UUID(business_id)
    except ValueError:
        raise HTTPException(404, "Business not found")
    if not db.query(Business.id).filter(Business.id == bid).first():
        raise HTTPException(404, "Business not found")
    q = db.query(BusinessStockQuantity).filter_by(business_id=bid).first()
    have = q.data if q else {}
    items = []
    biz = db.query(Business).filter(Business.id == bid).first()
    if biz.business_type_code == "school_canteen":
        from app.models import canteen as M
        outlets = {str(o.id): o.name for o in db.query(M.CanteenOutlet).filter_by(business_id=bid).all()}
        rows = [(d["id"], dict(d, name=f"{d['name']} ({outlets.get(d['outlet_id'], '?')})")) for d in CP.stock_items(db, bid)]
    else:
        rows = [(r.item_id, r.data) for r in db.query(BusinessStockItem).filter_by(business_id=bid)]
    for item_id, d in rows:
        n = have.get(item_id) or {}
        if d.get("active", True):
            items.append({"id": item_id, "name": d.get("name"), "category": d.get("category"), "kind": d.get("kind"), "price": d.get("price"),
                          "reorder": d.get("reorder"), "quantity": None if d.get("kind") == "SERVICE" or not n else n.get("qty_m", 0) / 1000,
                          "avg_cost": n.get("avg_cost"), "expiry": n.get("expiry") or d.get("catalogue_expiry"), "supplier_id": d.get("supplier_id")})
    waiting = db.query(BusinessStockLine).filter_by(business_id=bid, folded=False).count()
    # step 4d: the Administrator's phone or computer works out the advice; the server only hands over what it already holds
    since = date.today() - timedelta(days=DAYS_SENT)
    days = {d.day.isoformat(): d.data for d in db.query(BusinessStockDay).filter(BusinessStockDay.business_id == bid, BusinessStockDay.day >= since)}
    return {"as_of": q.as_of.isoformat() if q else None, "waiting": waiting, "items": sorted(items, key=lambda x: (x["name"] or "").lower()),
            "suppliers": _suppliers(db, bid, biz.business_type_code == "school_canteen"), "days": days}
