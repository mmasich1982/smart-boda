# backend/app/services/canteen_copy.py
# SMART BIZNA RELEASE 5.5 build 2 step 4: the canteen's stock is kept on the phones. The server only READS the copy the Owner's phone last sent
# (business_stock_quantity) so that cost of sales, reports, parents and students can show it. Nothing here changes a quantity.
# In the copy, and in every stock change line, a canteen item is "<outlet id>|<item id>": each outlet holds its own quantities.
import uuid
from collections import namedtuple
from decimal import Decimal

from sqlalchemy.orm import Session

from app.models import canteen as M
from app.models.business import BusinessStockQuantity, BusinessStockLine

Level = namedtuple("Level", "outlet_id item_id qty avg_cost expiry")
MEASURES = {"kg", "kgs", "kilogram", "g", "gram", "grams", "l", "ltr", "litre", "litres", "liter", "ml"}


def key(outlet_id, item_id) -> str:
    return f"{outlet_id}|{item_id}"


def split(k):
    """(outlet uuid, item uuid), or None for a key that is not a canteen one."""
    try:
        o, i = str(k).split("|")
        return uuid.UUID(o), uuid.UUID(i)
    except ValueError:
        return None


def copy_of(db: Session, business_id):
    return db.query(BusinessStockQuantity).filter_by(business_id=business_id).first()


def as_of(db: Session, business_id):
    c = copy_of(db, business_id)
    return c.as_of.isoformat() if c else None


def levels(db: Session, business_id, outlet_id=None) -> list:
    c = copy_of(db, business_id)
    out = []
    for k, v in (c.data if c else {}).items():
        ids = split(k)
        if ids and (outlet_id is None or str(ids[0]) == str(outlet_id)):
            out.append(Level(ids[0], ids[1], Decimal(int(v.get("qty_m") or 0)) / 1000, Decimal(str(v.get("avg_cost") or 0)), v.get("expiry")))
    return out


def expiries(db: Session, business_id, outlet_id) -> dict:
    """{item id: "YYYY-MM-DD"} of the stock actually on the shelf of one outlet, as the phones see it. An item not here goes by the date in the catalogue."""
    levels_ = {str(v.item_id): v for v in levels(db, business_id, outlet_id)}
    out = {i: v.expiry for i, v in levels_.items() if v.expiry and v.qty > 0}
    for line in db.query(BusinessStockLine).filter_by(business_id=business_id, folded=False).order_by(BusinessStockLine.received_at):
        d = line.data or {}
        ids = split(d.get("item_id"))
        if not ids or str(ids[0]) != str(outlet_id) or d.get("type") not in ("OPENING", "RECEIVE", "PURCHASE"):
            continue
        item, date_ = str(ids[1]), d.get("expiry")
        if item not in levels_ or levels_[item].qty <= 0:          # nothing older on the shelf: the new delivery's date counts
            out.pop(item, None)
            if date_:
                out[item] = date_
    return out


def reserved(db: Session, business_id) -> dict:
    """{key: thousandths} held for accepted pre-orders that are not yet collected."""
    out = {}
    for p in db.query(M.CanteenPreorder).filter(M.CanteenPreorder.business_id == business_id, M.CanteenPreorder.status == "HELD", M.CanteenPreorder.accepted_at.isnot(None)).all():
        for l in p.lines or []:
            k = key(p.outlet_id, l["item_id"])
            out[k] = out.get(k, 0) + int(round(float(l["qty"]) * 1000))
    return out


def unit_cost(db: Session, business_id, outlet_id, item_id, known: dict) -> Decimal:
    """The average buying price in the copy; else the preferred supplier's price; else nothing."""
    lv = known.get(str(item_id))
    if lv and lv.avg_cost:
        return lv.avg_cost
    link = db.query(M.CanteenItemSupplier).filter_by(item_id=item_id).order_by(M.CanteenItemSupplier.preferred.desc(), M.CanteenItemSupplier.buy_price).first()
    return Decimal(str(link.buy_price)) if link else Decimal(0)


def stock_items(db: Session, business_id, outlet_ids=None) -> list:
    """The canteen catalogue in the shape the phones keep stock items: one per outlet that sells it (has a price there)."""
    from app.services import canteen_rules as R
    outlets = {o.id: o for o in db.query(M.CanteenOutlet).filter_by(business_id=business_id).all() if o.active and (outlet_ids is None or str(o.id) in outlet_ids)}
    items = {i.id: i for i in db.query(M.CanteenItem).filter_by(business_id=business_id).all()}
    cats = {c.id: c.name for c in db.query(M.CanteenCategory).filter_by(business_id=business_id).all()}
    units = {u.id: (u.short or u.name or "").strip().lower() for u in db.query(M.CanteenUnit).filter_by(business_id=business_id).all()}
    supplier = {}
    for link in db.query(M.CanteenItemSupplier).filter_by(business_id=business_id).order_by(M.CanteenItemSupplier.preferred):
        supplier[link.item_id] = str(link.supplier_id)                 # the preferred one is read last, so it wins
    out = []
    for p in db.query(M.CanteenItemPrice).filter_by(business_id=business_id).all():
        it, o = items.get(p.item_id), outlets.get(p.outlet_id)
        if not it or not o or not R.audience_ok(it.audience, o.level):
            continue
        out.append({"id": key(o.id, it.id), "outlet_id": str(o.id), "catalogue_id": str(it.id), "name": it.name, "category": cats.get(it.category_id, "Other"),
                    "kind": "BY_MEASURE" if units.get(it.unit_id) in MEASURES else "GOODS", "price": float(p.selling_price), "active": bool(it.active), "supplier_id": supplier.get(it.id),
                    "reorder": float(it.reorder_level) if it.reorder_level else None, "catalogue_expiry": it.expiry_date.isoformat() if it.expiry_date else None,
                    "created_by": it.created_by, "updated_at": it.updated_at.isoformat() if it.updated_at else None})
    return out
