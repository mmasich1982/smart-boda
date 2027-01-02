# backend/app/services/canteen_catalog.py
# SMART BIZNA RELEASE 5.5 changes in this file: pictures come from the shared catalogue (one 320 px picture, public fingerprinted address in picture_url); every item, grid tile and search row also
#   carries reorder_level and stock_state (OUT/CRITICAL/LOW/NEAR/OK) so the sales screen can warn the Sales Person; set_image / remove_image delegate to services/catalogue.py.
# SMART BIZNA RELEASE 5.0 (School Canteen): the catalogue (units, categories, items, suppliers, price list, pictures), students, guardians and the CSV import, the starter catalogue,
# and what the sales screen reads (bootstrap, the 12-picture grid, search). Owner and Smart Bizna Admin write; everyone in the business reads. Every change is audited with who did it.
import csv
import io
import re
import uuid
from datetime import datetime, date, timedelta
from decimal import Decimal

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import canteen as M
from app.services import canteen_core as K, canteen_rules as R, canteen_image as IMG, catalogue as CAT, canteen_copy as CP   # RELEASE 5.5: catalogue = the one shared picture per product

# The starter catalogue (27 products from the school's own list). NO prices and NO pictures: the school sets prices, and packshots are supplied separately (white background).
# Mountain Dew and the Schweppes range are University-only (audience UNIVERSITY); everything else is for both. Names marked ? are to be confirmed with the school.
STARTER = [
    ("Crisps & Snacks", "Urban Bites", "BOTH", ["Urban Bites Trendy Tomato 30g", "Urban Bites Summer Salt 30g", "Urban Bites Nairobi Nyam Chom 30g", "Urban Bites Funky Fruit Chutney 30g"], None),
    ("Dairy & Breakfast", None, "BOTH", ["Mt Kenya Milk 200ml", "Weetabix"], None),
    ("Ice Cream", "Dairyland Fiesta", "BOTH", ["Fiesta Classic", "Fiesta Caramel with Nuts"], None),
    ("Soft Drinks", "Fanta", "BOTH", ["Fanta Orange", "Fanta Blackcurrant", "Fanta Passion"], None),
    ("Soft Drinks", "Mirinda", "BOTH", ["Mirinda Orange", "Mirinda Blackcurrant", "Mirinda Green Apple"], "Mirinda Blackcurrant: confirm the flavour name with the school"),
    ("Soft Drinks", None, "UNIVERSITY", ["Mountain Dew"], None),
    ("Soft Drinks", "Schweppes", "UNIVERSITY", ["Schweppes", "Schweppes Novida"], None),
    ("Cakes & Bakery", "Festive Half Pound Cake (200g)", "BOTH", ["Festive Blueberry Half Pound Cake", "Festive Marble Half Pound Cake", "Festive Chocolate Half Pound Cake", "Festive Coffee Half Pound Cake",
                                                                 "Festive Vanilla Half Pound Cake"], "Festive Marble Half Pound Cake: confirm the product name with the school"),
    ("Cakes & Bakery", "Festive Ring Cake", "BOTH", ["Festive Vanilla Ring Cake", "Festive Chocolate Ring Cake", "Festive Strawberry Ring Cake", "Festive Orange Ring Cake"], None),
    ("Energy & Sweet", None, "BOTH", ["Glucose 10g"], None),
]
STARTER_UNITS = ("Piece", "Pack", "Bottle", "Cup", "Slice")


def _name(v, field="Name", n=80):
    v = " ".join(str(v or "").split())
    if not v:
        raise K.CanteenError("NAME_REQUIRED", f"Enter the {field.lower()}.", 422)
    return v[:n]


def _commit(db, ok_msg_conflict="That name already exists."):
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise K.CanteenError("DUPLICATE", ok_msg_conflict)


def _only_owner(actor: K.Actor):
    if not actor.is_owner_or_admin:
        raise K.CanteenError("OWNER_ONLY", "Only the Owner (or the Smart Bizna Admin helping the school) can change this.", 403)


# ------------------------------------------------------------------------------------------------- simple lists
SIMPLE = {"units": (M.CanteenUnit, ("name", "short", "active")), "categories": (M.CanteenCategory, ("name", "sort_order", "active")),
          "suppliers": (M.CanteenSupplier, ("name", "phone", "email", "contact_person", "active"))}


def _dict(o, fields):
    return {"id": str(o.id), **{f: getattr(o, f) for f in fields}}


def list_simple(db: Session, business_id, what):
    model, f = SIMPLE[what]
    return [_dict(o, f) for o in db.query(model).filter_by(business_id=business_id).order_by(getattr(model, "sort_order", model.name) if what == "categories" else model.name).all()]


def _may_items(actor: K.Actor):
    """Items, prices and pictures: the Owner or the Administrator."""
    if not (actor.is_owner_or_admin or actor.items_prices):
        raise K.CanteenError("OWNER_ONLY", "Only the Business Owner can change this.", 403)


def _may_item(actor: K.Actor, item):
    """This one item: whoever may change items, or the Sales/Service Person who added it and may still add items."""
    if item is not None and actor.add_item and item.created_by == actor.id:
        return
    _may_items(actor)


def save_simple(db: Session, business_id, what, body: dict, actor: K.Actor, obj_id=None):
    if what == "suppliers":          # the Administrator sees suppliers but does not create or change them
        if not actor.is_owner and not (actor.add_supplier and not obj_id):
            raise K.CanteenError("OWNER_ONLY", "Only the Business Owner can add or change suppliers.", 403)
    else:
        _may_items(actor)
    model, fields = SIMPLE[what]
    o = db.query(model).filter_by(id=obj_id, business_id=business_id).first() if obj_id else None
    if obj_id and not o:
        raise K.CanteenError("NOT_FOUND", "Not found.", 404)
    if not o:
        o = model(business_id=business_id, name=_name(body.get("name")))
        db.add(o)
    for f in fields:
        if f in body and body[f] is not None:
            v = _name(body[f]) if f == "name" else body[f]
            if f == "email" and v and "@" not in str(v):
                raise K.CanteenError("BAD_EMAIL", "Enter a valid e-mail address.", 422)
            if f == "phone" and v:
                from app.routers.mobile_number import validate_mobile_number
                ok, norm, err = validate_mobile_number(v)
                if not ok:
                    raise K.CanteenError("BAD_PHONE", err or "Enter a valid phone number.", 422)
                v = norm
            setattr(o, f, v)
    db.flush()
    K.audit(db, business_id, actor, "SAVE_" + what.upper(), "canteen_" + what, o.id, {k: body.get(k) for k in fields if k in body})
    _commit(db)
    return _dict(o, fields)


# ------------------------------------------------------------------------------------------------- items
def item_dict(it: M.CanteenItem, price=None, qty=None, has_image=False, supplier_prices=None, prices=None, fingerprint=None):
    d = {"id": str(it.id), "name": it.name, "sku": it.sku, "category_id": str(it.category_id) if it.category_id else None, "unit_id": str(it.unit_id) if it.unit_id else None, "family": it.family,
         "audience": it.audience, "active": it.active, "reorder_level": float(it.reorder_level), "reorder_qty": float(it.reorder_qty), "expiry_date": it.expiry_date.isoformat() if it.expiry_date else None,
         "pinned_outlets": it.pinned_outlets or [], "note": it.note, "created_by": it.created_by, "has_image": bool(has_image or fingerprint),
         "picture_url": CAT.picture_url(fingerprint), "picture_version": fingerprint[:12] if fingerprint else None}
    if qty is not None:
        d["stock_state"] = R.stock_state(qty, it.reorder_level)
    if price is not None:
        d["price"] = float(price)
    if qty is not None:
        d["qty"] = float(qty)
    if supplier_prices is not None:
        d["supplier_prices"] = supplier_prices
    if prices is not None:
        d["prices"] = prices
    return d


ITEM_FIELDS = ("sku", "category_id", "unit_id", "family", "audience", "reorder_level", "reorder_qty", "expiry_date", "pinned_outlets", "active", "note")


def save_item(db: Session, business_id, body: dict, actor: K.Actor, item_id=None):
    # a new item made on the phone before "Add item" was switched off still arrives: its stock and sales wait for it
    if not actor.add_item and not item_id and body.get("id") and body.get("made_at") and actor.had_add_item:
        try:
            actor.add_item = actor.had_add_item(datetime.fromisoformat(str(body["made_at"]).replace("Z", "+00:00")))
        except ValueError:
            pass
    if not actor.add_item:
        _may_items(actor)
    it = db.query(M.CanteenItem).filter_by(id=item_id, business_id=business_id).first() if item_id else None
    if item_id and not it:
        raise K.CanteenError("NOT_FOUND", "Item not found.", 404)
    body = dict(body)
    # RELEASE 5.5 build 2 step 4d: a phone makes new items with or without internet. It names the item itself (body["id"]), so sending it again never makes a second one.
    new_id = None
    if not item_id and body.get("id"):
        try:
            new_id = uuid.UUID(str(body.pop("id")))
        except ValueError:
            raise K.CanteenError("BAD_ID", "The item could not be read.", 422)
        it = db.query(M.CanteenItem).filter_by(id=new_id).first()
        if it and str(it.business_id) != str(business_id):
            raise K.CanteenError("DUPLICATE", "This item could not be saved.", 409)
        item_id = new_id if it else None
    if it:
        _may_item(actor, it)
    staff = not actor.is_owner_or_admin and not actor.items_prices
    if staff and it:
        body.pop("active", None)                                 # removing an item stays with the Owner
    if body.get("audience") in (None, "", "ALL"):              # the phone's "All"
        body.pop("audience", None) if it else body.update(audience="BOTH")
    for f in ("reorder_level", "reorder_qty"):                 # left blank = none
        if f in body and body[f] in (None, ""):
            body[f] = 0
    if new_id:
        # made without internet: nothing may stop it arriving, because its stock and sales follow it
        body["name"] = _free_name(db, business_id, _name(body.get("name")), new_id)
        for f, model in (("category_id", M.CanteenCategory), ("unit_id", M.CanteenUnit)):
            if body.get(f) and not db.query(model.id).filter_by(id=body[f], business_id=business_id).first():
                body[f] = None
    if not it:
        it = M.CanteenItem(business_id=business_id, name=_name(body.get("name")), audience=body.get("audience") or "BOTH", reorder_level=0, reorder_qty=0, active=True, pinned_outlets=[])
        if new_id:
            it.id = new_id
        if actor.type == "USER":
            it.created_by = actor.id
        db.add(it)
    elif body.get("name"):
        it.name = _name(body["name"])
    for f in ITEM_FIELDS:
        if f not in body:
            continue
        v = body[f]
        if f == "audience" and v not in ("SCHOOL", "UNIVERSITY", "BOTH"):
            raise K.CanteenError("BAD_AUDIENCE", "Audience must be School, University or Both.", 422)
        if f in ("category_id", "unit_id") and v:
            model = M.CanteenCategory if f == "category_id" else M.CanteenUnit
            if not db.query(model.id).filter_by(id=v, business_id=business_id).first():
                raise K.CanteenError("NOT_FOUND", "That unit or category is not in this school.", 404)
        if f in ("reorder_level", "reorder_qty") and Decimal(str(v or 0)) < 0:
            raise K.CanteenError("BAD_QTY", "Reorder values cannot be negative.", 422)
        if f == "expiry_date" and isinstance(v, str):
            v = date.fromisoformat(v) if v else None
        setattr(it, f, v)
    db.flush()
    CAT.link_if_catalogue_exists(db, it)          # RELEASE 5.5: a product already in the shared catalogue brings its picture
    for p in body.get("prices") or []:                         # a new item may arrive with its selling prices
        K.outlet_of(db, business_id, p.get("outlet_id"), actor.perm, need_active=False)
        if p.get("selling_price") is None or Decimal(str(p["selling_price"])) < 0:
            raise K.CanteenError("BAD_PRICE", "Enter a selling price of zero or more.", 422)
        row = db.query(M.CanteenItemPrice).filter_by(item_id=it.id, outlet_id=p["outlet_id"]).first() or M.CanteenItemPrice(business_id=business_id, item_id=it.id, outlet_id=p["outlet_id"])
        row.selling_price = Decimal(str(p["selling_price"]))
        db.add(row)
    if body.get("supplier_id"):
        sup = db.query(M.CanteenSupplier).filter_by(id=body["supplier_id"], business_id=business_id).first()
        if sup and not db.query(M.CanteenItemSupplier).filter_by(item_id=it.id, supplier_id=sup.id).first():
            db.add(M.CanteenItemSupplier(business_id=business_id, item_id=it.id, supplier_id=sup.id, buy_price=Decimal(0), preferred=True))
    K.audit(db, business_id, actor, "SAVE_ITEM", "canteen_item", it.id, {k: str(body.get(k)) for k in body})
    _commit(db, "An item with this name already exists.")
    return item_dict(it)


def _free_name(db: Session, business_id, name: str, item_id) -> str:
    """The name, or "name (2)", "name (3)"... when another item (made on another phone) already has it."""
    taken = {n.lower() for (n,) in db.query(M.CanteenItem.name).filter(M.CanteenItem.business_id == business_id, M.CanteenItem.id != item_id)}
    out, n = name, 2
    while out.lower() in taken:
        tail = f" ({n})"
        out, n = name[:80 - len(tail)] + tail, n + 1
    return out


def set_prices(db: Session, business_id, item_id, body: dict, actor: K.Actor):
    """body: prices [{outlet_id, selling_price}], supplier_prices [{supplier_id, buy_price, preferred}]. Price list is per outlet; the buying price is per item and supplier."""
    it = db.query(M.CanteenItem).filter_by(id=item_id, business_id=business_id).first()
    _may_item(actor, it)
    if not it:
        raise K.CanteenError("NOT_FOUND", "Item not found.", 404)
    if body.get("supplier_prices") and not (actor.is_owner_or_admin or actor.items_prices or actor.buying_prices):
        raise K.CanteenError("OWNER_ONLY", "Only the Business Owner can change buying prices.", 403)
    for p in body.get("prices") or []:
        K.outlet_of(db, business_id, p["outlet_id"], actor.perm, need_active=False)          # a staff member prices only their own outlets
        if p.get("selling_price") is None or Decimal(str(p["selling_price"])) < 0:
            raise K.CanteenError("BAD_PRICE", "Enter a selling price of zero or more.", 422)
        row = db.query(M.CanteenItemPrice).filter_by(item_id=it.id, outlet_id=p["outlet_id"]).first() or M.CanteenItemPrice(business_id=business_id, item_id=it.id, outlet_id=p["outlet_id"])
        old = row.selling_price
        row.selling_price = Decimal(str(p["selling_price"]))
        db.add(row)
        K.audit(db, business_id, actor, "PRICE", "canteen_item", it.id, {"outlet": str(p["outlet_id"]), "from": float(old) if old is not None else None, "to": float(row.selling_price)})
    for sp in body.get("supplier_prices") or []:
        if not db.query(M.CanteenSupplier.id).filter_by(id=sp["supplier_id"], business_id=business_id).first():
            raise K.CanteenError("NOT_FOUND", "Supplier not found.", 404)
        if Decimal(str(sp["buy_price"])) < 0:
            raise K.CanteenError("BAD_PRICE", "Enter a buying price of zero or more.", 422)
        row = db.query(M.CanteenItemSupplier).filter_by(item_id=it.id, supplier_id=sp["supplier_id"]).first() or M.CanteenItemSupplier(business_id=business_id, item_id=it.id, supplier_id=sp["supplier_id"])
        row.buy_price, row.preferred = Decimal(str(sp["buy_price"])), bool(sp.get("preferred"))
        db.add(row)
        K.audit(db, business_id, actor, "BUY_PRICE", "canteen_item", it.id, {"supplier": str(sp["supplier_id"]), "to": float(row.buy_price)})
    _commit(db)
    return item_detail(db, business_id, it.id)


def item_detail(db: Session, business_id, item_id):
    it = db.query(M.CanteenItem).filter_by(id=item_id, business_id=business_id).first()
    if not it:
        raise K.CanteenError("NOT_FOUND", "Item not found.", 404)
    prices = [{"outlet_id": str(p.outlet_id), "selling_price": float(p.selling_price)} for p in db.query(M.CanteenItemPrice).filter_by(item_id=it.id).all()]
    sup = [{"supplier_id": str(s.supplier_id), "buy_price": float(s.buy_price), "preferred": s.preferred} for s in db.query(M.CanteenItemSupplier).filter_by(item_id=it.id).all()]
    fp = CAT.fingerprint_for_item(db, it.id)
    if not fp and db.query(M.CanteenItemImage.id).filter_by(item_id=it.id).first():      # a 5.0 picture not converted yet: convert it now
        CAT.convert_item_legacy(db, it)
        db.commit()
        fp = CAT.fingerprint_for_item(db, it.id)
    d = item_dict(it, supplier_prices=sup, prices=prices, has_image=bool(fp), fingerprint=fp)
    d["image_segments"] = ["DEFAULT"] if fp else []      # one picture per product from 5.5 (the three segments of 5.0 are gone)
    return d


def list_items(db: Session, business_id, outlet=None):
    items = db.query(M.CanteenItem).filter_by(business_id=business_id).order_by(M.CanteenItem.name).all()
    fps = CAT.fingerprints_for_business(db, business_id)
    legacy = {str(r[0]) for r in db.query(M.CanteenItemImage.item_id).filter_by(business_id=business_id).all()} - set(fps)
    if legacy:                                          # 5.0 pictures of this school not yet converted: convert a small batch now, the rest on the next reads
        CAT.convert_legacy(db, business_id, limit=40)
        fps = CAT.fingerprints_for_business(db, business_id)
    prices = {p.item_id: p.selling_price for p in db.query(M.CanteenItemPrice).filter_by(outlet_id=outlet.id).all()} if outlet else {}
    levels = {v.item_id: v.qty for v in CP.levels(db, business_id, outlet.id)} if outlet else {}
    out = []
    for it in items:
        if outlet and not R.audience_ok(it.audience, outlet.level):
            continue
        out.append(item_dict(it, prices.get(it.id), levels.get(it.id, 0) if outlet else None, False, fingerprint=fps.get(str(it.id))))
    if outlet:                                          # the date of the stock on the shelf, as the phones see it
        shelf = CP.expiries(db, business_id, outlet.id)
        for i in out:
            i["expiry_date"] = shelf.get(i["id"], i.get("expiry_date"))
    return out


def set_image(db: Session, business_id, item_id, segment, data: bytes, actor: K.Actor, camera: bool = False):
    """RELEASE 5.5: ONE picture per product. `segment` is still accepted (5.0 phones send it) and ignored. Returns the new picture's public address as well, so the screen can show it at once."""
    it = db.query(M.CanteenItem).filter_by(id=item_id, business_id=business_id).first()
    # the first picture of an item they added still arrives after "Add item" was switched off
    if not (it and actor.ever_add_item and it.created_by == actor.id and not CAT.fingerprint_for_item(db, it.id)):
        _may_item(actor, it)
    return CAT.set_business_item_picture(db, business_id, item_id, data, actor, camera)


def remove_image(db: Session, business_id, item_id, segment, actor: K.Actor):
    _may_item(actor, db.query(M.CanteenItem).filter_by(id=item_id, business_id=business_id).first())
    return CAT.remove_business_item_picture(db, business_id, item_id, actor)


def image_bytes(db: Session, business_id, item_id, size, level):
    """The picture of an item for the 5.0 address /canteen/images/{item}/{size}.webp (kept so phones still on 5.0 keep working): the catalogue's one 320 px picture at any size,
    else the item's 5.0 picture (level's own first, then DEFAULT)."""
    if not db.query(M.CanteenItem.id).filter_by(id=item_id, business_id=business_id).first():
        return None
    fp = CAT.fingerprint_for_item(db, item_id)
    if fp:
        return CAT.picture_bytes(db, fp)
    col = {512: "img_512", 256: "img_256", 96: "img_96"}.get(int(size))
    if not col:
        return None
    rows = {r.segment: r for r in db.query(M.CanteenItemImage).filter_by(item_id=item_id, business_id=business_id).all()}
    for seg in (level, "DEFAULT", "SCHOOL" if level != "SCHOOL" else "UNIVERSITY"):
        if seg in rows:
            return getattr(rows[seg], col)
    return None


# ------------------------------------------------------------------------------------------------- starter catalogue
def load_starter(db: Session, business_id, actor: K.Actor) -> dict:
    """Adds the 27 starter products (and the usual units and categories) that do not exist yet. No prices, no pictures. Safe to run twice."""
    _only_owner(actor)
    for u in STARTER_UNITS:
        if not db.query(M.CanteenUnit.id).filter_by(business_id=business_id, name=u).first():
            db.add(M.CanteenUnit(business_id=business_id, name=u))
    cats, made = {}, 0
    unit = db.query(M.CanteenUnit).filter_by(business_id=business_id, name="Piece").first()
    for order, (cat, family, aud, names, note) in enumerate(STARTER):
        c = cats.get(cat) or db.query(M.CanteenCategory).filter_by(business_id=business_id, name=cat).first()
        if not c:
            c = M.CanteenCategory(business_id=business_id, name=cat, sort_order=len(cats))
            db.add(c)
            db.flush()
        cats[cat] = c
        for n in names:
            if not db.query(M.CanteenItem.id).filter_by(business_id=business_id, name=n).first():
                db.add(M.CanteenItem(business_id=business_id, name=n, category_id=c.id, unit_id=unit.id if unit else None, family=family, audience=aud, reorder_level=0, reorder_qty=0,
                                     active=True, pinned_outlets=[], note=note if note and n in note else None))
                made += 1
    K.audit(db, business_id, actor, "STARTER_CATALOGUE", "canteen_item", None, {"created": made})
    db.commit()
    CAT.seed_starter(db)                          # RELEASE 5.5: the 27 products are catalogue products too; link this school's copies so one picture serves every school
    CAT.link_all_by_name(db)
    return {"created": made, "total_in_list": sum(len(s[3]) for s in STARTER)}


# ------------------------------------------------------------------------------------------------- sales screen reads
def best_sellers(db: Session, business_id, outlet_id, today, days=30) -> dict:
    rows = db.query(M.CanteenItemDay.item_id, func.sum(M.CanteenItemDay.qty)).filter(M.CanteenItemDay.business_id == business_id, M.CanteenItemDay.outlet_id == outlet_id,
                                                                                    M.CanteenItemDay.day > today - timedelta(days=days)).group_by(M.CanteenItemDay.item_id).all()
    return {str(i): float(q or 0) for i, q in rows}


def grid(db: Session, business_id, outlet: M.CanteenOutlet, today) -> dict:
    """The first sales screen: 11 individual products (pinned first, then the best sellers of the last 30 days at this outlet, then A-Z) + the 12th tile More Options."""
    sellable = [i for i in list_items(db, business_id, outlet) if i["active"] and i.get("price") is not None and not R.is_expired(date.fromisoformat(i["expiry_date"]) if i["expiry_date"] else None, today)]
    sold = best_sellers(db, business_id, outlet.id, today)
    pinned = [i["id"] for i in sellable if str(outlet.id) in (i["pinned_outlets"] or [])]
    top = R.build_grid(sellable, sold, pinned, 11)
    tiles = [dict(kind="item", item_id=i["id"], name=i["name"], price=i["price"], qty=i["qty"], has_image=i["has_image"], category_id=i["category_id"], pinned=i["id"] in pinned,
                  image_url=i["picture_url"], picture_url=i["picture_url"], picture_version=i["picture_version"], reorder_level=i["reorder_level"], stock_state=i.get("stock_state"),
                  family=i["family"], expiry_date=i["expiry_date"]) for i in top]
    return {"tiles": tiles + [{"kind": "more"}], "outlet_id": str(outlet.id), "level": outlet.level}


def search(db: Session, business_id, outlet, today, q=None, category_id=None, page=1, page_size=11, image_base=None) -> dict:
    items = [i for i in list_items(db, business_id, outlet) if i["active"] and i.get("price") is not None]
    if category_id:
        items = [i for i in items if i["category_id"] == str(category_id)]
    if q:
        terms = [t for t in re.split(r"\s+", q.lower().strip()) if t]
        items = [i for i in items if all(t in i["name"].lower() or t in (i["family"] or "").lower() for t in terms)]
    page_rows, page, pages = R.page_of(items, page, page_size)
    for i in page_rows:
        # staff: the public fingerprinted picture address. Student/Parent API (image_base given): their own signed-in picture route, as in 5.0 (picture_url is also there for apps that prefer it).
        i["image_url"] = (f"{image_base}/{i['id']}/256.webp?outlet_id={outlet.id}" if i["has_image"] else None) if image_base else i["picture_url"]
        i["expired"] = R.is_expired(date.fromisoformat(i["expiry_date"]) if i["expiry_date"] else None, today)
    return {"items": page_rows, "page": page, "pages": pages, "total": len(items), "categories": list_simple(db, business_id, "categories")}


def bootstrap(db: Session, business_id, bu, outlet_id=None, today=None) -> dict:
    today = today or R.eat_day(K.now())
    s = K.settings_of(db, business_id)
    outlets = db.query(M.CanteenOutlet).filter_by(business_id=business_id).order_by(M.CanteenOutlet.sort_order, M.CanteenOutlet.name).all()
    perm = K.perm_of(db, bu) if bu else None
    mine = [o for o in outlets if o.active and (not perm or perm.outlet_ok(o.id))]
    outlet = next((o for o in mine if str(o.id) == str(outlet_id)), mine[0] if mine else None)
    return {"settings": settings_dict(s), "outlets": [{"id": str(o.id), "name": o.name, "level": o.level, "active": o.active} for o in outlets], "outlet_id": str(outlet.id) if outlet else None,
            "perm": perm.as_dict() if perm else None, "units": list_simple(db, business_id, "units"), "categories": list_simple(db, business_id, "categories"),
            "items": list_items(db, business_id, outlet) if outlet else [], "students_count": db.query(func.count(M.CanteenStudent.id)).filter_by(business_id=business_id, status="active").scalar(),
            "server_time": K.now().isoformat()}


# ------------------------------------------------------------------------------------------------- settings and outlets
SETTING_FIELDS = ("default_level", "low_balance_alert", "topup_approval_limit", "loyalty_enabled", "loyalty_ksh_per_point", "loyalty_point_value", "loyalty_expiry_months",
                  "student_app_default", "pickup_window_end", "purchase_email_cc")


def settings_dict(s: M.CanteenSettings) -> dict:
    d = {f: getattr(s, f) for f in SETTING_FIELDS}
    for k in ("low_balance_alert", "topup_approval_limit", "loyalty_ksh_per_point", "loyalty_point_value"):
        d[k] = float(d[k]) if d[k] is not None else None
    return d


def save_settings(db: Session, business_id, body: dict, actor: K.Actor) -> dict:
    _only_owner(actor)
    s = K.settings_of(db, business_id, lock=True)
    for f in SETTING_FIELDS:
        if f not in body:
            continue
        v = body[f]
        if f in ("low_balance_alert", "topup_approval_limit", "loyalty_ksh_per_point", "loyalty_point_value") and (v is None or Decimal(str(v)) < 0):
            raise K.CanteenError("BAD_VALUE", "Amounts cannot be negative.", 422)
        if f == "loyalty_expiry_months" and (int(v) < 1 or int(v) > 60):
            raise K.CanteenError("BAD_VALUE", "Loyalty expiry must be 1 to 60 months.", 422)
        if f == "pickup_window_end" and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", str(v)):
            raise K.CanteenError("BAD_VALUE", "Use a time like 16:00.", 422)
        if f == "default_level" and v not in ("SCHOOL", "UNIVERSITY"):
            raise K.CanteenError("BAD_VALUE", "Level must be School or University.", 422)
        setattr(s, f, v)
    s.updated_by = actor.name
    K.audit(db, business_id, actor, "SETTINGS", "canteen_settings", business_id, {k: body.get(k) for k in SETTING_FIELDS if k in body})
    db.commit()
    return settings_dict(s)


def save_outlet(db: Session, business_id, body: dict, actor: K.Actor, outlet_id=None) -> dict:
    _only_owner(actor)
    o = db.query(M.CanteenOutlet).filter_by(id=outlet_id, business_id=business_id).first() if outlet_id else None
    if outlet_id and not o:
        raise K.CanteenError("NOT_FOUND", "Outlet not found.", 404)
    if not o:
        o = M.CanteenOutlet(business_id=business_id, name=_name(body.get("name"), "outlet name", 80), level=body.get("level") or K.settings_of(db, business_id).default_level)
        db.add(o)
    if body.get("name") and outlet_id:
        o.name = _name(body["name"])
    if "level" in body:
        if body["level"] not in ("SCHOOL", "UNIVERSITY"):
            raise K.CanteenError("BAD_VALUE", "Level must be School or University.", 422)
        o.level = body["level"]
    if "active" in body:
        o.active = bool(body["active"])
    if "sort_order" in body:
        o.sort_order = int(body["sort_order"])
    db.flush()
    K.audit(db, business_id, actor, "SAVE_OUTLET", "canteen_outlet", o.id, body)
    _commit(db, "An outlet with this name already exists.")
    return {"id": str(o.id), "name": o.name, "level": o.level, "active": o.active}


def save_user_perm(db: Session, business_id, business_user_id, body: dict, actor: K.Actor) -> dict:
    _only_owner(actor)
    from app.models.business import BusinessUser
    bu = db.query(BusinessUser).filter_by(id=business_user_id, business_id=business_id).first()
    if not bu:
        raise K.CanteenError("NOT_FOUND", "Person not found.", 404)
    row = db.query(M.CanteenUserPerm).filter_by(business_user_id=bu.id).first() or M.CanteenUserPerm(business_user_id=bu.id, business_id=business_id, outlet_ids=[])
    for f in K.Perm.FLAGS:
        if f in body:
            setattr(row, f, bool(body[f]))
    if "outlet_ids" in body:
        ids = [str(x) for x in body["outlet_ids"] or []]
        ok = {str(o.id) for o in db.query(M.CanteenOutlet).filter_by(business_id=business_id).all()}
        if not set(ids) <= ok:
            raise K.CanteenError("NOT_FOUND", "An outlet is not in this school.", 404)
        row.outlet_ids = ids
    db.add(row)
    db.flush()
    from app.services import team_permissions as TP
    team = {p: bool(body[col]) for p, col in TP.CANTEEN_COLUMN.items() if col in body}
    if "can_sell" in body:
        team["sell"] = bool(body["can_sell"])
    if team and bu.role != "OWNER":          # RELEASE 5.5 build 2: kept on the Team permissions too, with when and by whom
        from app.models.business import Business
        TP.save(db, db.query(Business).filter_by(id=business_id).first(), bu, team, (actor.name or "Owner")[:80])
    K.audit(db, business_id, actor, "USER_PERM", "business_user", bu.id, body)
    db.commit()
    return K.perm_of(db, bu).as_dict()


# ------------------------------------------------------------------------------------------------- students
LIMIT_FIELDS = ("daily_limit", "per_txn_limit", "blocked_item_ids", "blocked_category_ids")
STUDENT_FIELDS = ("full_name", "class_name", "level", "student_app_enabled", "student_mobile", "allergy_note", "whatsapp_consent")


def student_dict(st: M.CanteenStudent, guardians=None, app_on=None) -> dict:
    d = {"id": str(st.id), "admission_no": st.admission_no, "full_name": st.full_name, "class_name": st.class_name, "level": st.level, "status": st.status,
         "student_app_enabled": st.student_app_enabled, "student_mobile": st.student_mobile, "whatsapp_consent": st.whatsapp_consent, "allergy_note": st.allergy_note,
         "daily_limit": float(st.daily_limit) if st.daily_limit is not None else None, "per_txn_limit": float(st.per_txn_limit) if st.per_txn_limit is not None else None,
         "blocked_item_ids": st.blocked_item_ids or [], "blocked_category_ids": st.blocked_category_ids or [],
         "wallet_balance": float(st.wallet_balance), "held_amount": float(st.held_amount), "loyalty_points": st.loyalty_points}
    if guardians is not None:
        d["guardians"] = guardians
    return d


def student_app_is_on(st: M.CanteenStudent, settings: M.CanteenSettings) -> bool:
    """Student app: optional per student; when the student has no choice it follows the business default, which is On for University and Off for School."""
    if st.student_app_enabled is not None:
        return bool(st.student_app_enabled)
    if settings.student_app_default is not None:
        return bool(settings.student_app_default)
    return st.level == "UNIVERSITY"


def guardians_of(db: Session, student_id) -> list:
    rows = db.query(M.CanteenGuardianLink, M.CanteenGuardian).join(M.CanteenGuardian, M.CanteenGuardian.id == M.CanteenGuardianLink.guardian_id).filter(
        M.CanteenGuardianLink.student_id == student_id, M.CanteenGuardianLink.status == "active").order_by(M.CanteenGuardianLink.position).all()
    return [{"guardian_id": str(g.id), "full_name": g.full_name, "mobile_number": g.mobile_number, "email": g.email, "relationship": l.relationship, "position": l.position,
             "whatsapp_opt_in": l.whatsapp_opt_in, "has_pin": bool(g.pin_hash)} for l, g in rows]


def save_student(db: Session, business_id, bu, body: dict, actor: K.Actor, student_id=None, commit=True) -> dict:
    """Owner / Smart Bizna Admin, or a Sales/Service Person allowed to manage students (never the limits or blocked items: those are the school's and the Admin's alone)."""
    if not actor.is_owner_or_admin:
        K.perm_of(db, bu).need("can_manage_students")
        if any(f in body for f in LIMIT_FIELDS):
            raise K.CanteenError("LIMITS_OWNER_ONLY", "Limits and blocked items are set by the school (the Owner) or the Smart Bizna Admin only.", 403)
    st = db.query(M.CanteenStudent).filter_by(id=student_id, business_id=business_id).first() if student_id else None
    if student_id and not st:
        raise K.CanteenError("NOT_FOUND", "Student not found.", 404)
    if not st:
        adm = " ".join(str(body.get("admission_no") or "").split())
        if not adm:
            raise K.CanteenError("ADM_REQUIRED", "Enter the admission number.", 422)
        st = M.CanteenStudent(business_id=business_id, admission_no=adm[:30], full_name=_name(body.get("full_name")), level=body.get("level") or K.settings_of(db, business_id).default_level,
                              blocked_item_ids=[], blocked_category_ids=[], wallet_balance=0, held_amount=0, loyalty_points=0)
        db.add(st)
    for f in STUDENT_FIELDS:
        if f not in body:
            continue
        v = body[f]
        if f == "full_name":
            v = _name(v)
        if f == "level" and v not in ("SCHOOL", "UNIVERSITY"):
            raise K.CanteenError("BAD_VALUE", "Level must be School or University.", 422)
        if f == "student_mobile":
            if v:
                from app.routers.mobile_number import validate_mobile_number
                ok, norm, err = validate_mobile_number(v)
                if not ok:
                    raise K.CanteenError("BAD_PHONE", err or "Enter a valid phone number.", 422)
                if _phone_used_in_smart_bizna(db, norm):
                    raise K.CanteenError("PHONE_ALREADY_IN_SMART_BIZNA", "This number is already used in Smart Bizna.")
                st.student_mobile, st.student_phone_key = norm, norm[-9:]
            else:
                st.student_mobile = st.student_phone_key = None
            continue
        if f == "whatsapp_consent":
            if bool(v) != bool(st.whatsapp_consent):
                st.whatsapp_consent, st.whatsapp_consent_at, st.whatsapp_consent_by = bool(v), K.now(), actor.name
            continue
        setattr(st, f, v)
    for f in LIMIT_FIELDS:
        if f in body:
            v = body[f]
            if f.endswith("_limit"):
                v = None if v in (None, "", 0) else Decimal(str(v))
                if v is not None and v < 0:
                    raise K.CanteenError("BAD_VALUE", "A limit cannot be negative.", 422)
            else:
                v = [str(x) for x in (v or [])]
            setattr(st, f, v)
            K.audit(db, business_id, actor, "STUDENT_LIMIT", "canteen_student", st.id if st.id else None, {f: body[f] if f.endswith("_limit") else len(v)})
    db.flush()
    K.audit(db, business_id, actor, "SAVE_STUDENT", "canteen_student", st.id, {k: body.get(k) for k in STUDENT_FIELDS if k in body})
    if commit:
        _commit(db, "A student with this admission number or phone already exists.")
    return student_dict(st, guardians_of(db, st.id))


def _phone_used_in_smart_bizna(db: Session, normalized) -> bool:
    """Parent (and student) numbers must be NEW to Smart Bizna: not a rider, a business user, an administrator or another parent."""
    from app.models.business import BusinessUser
    key = normalized[-9:]
    if db.query(BusinessUser.id).filter(BusinessUser.phone_key == key).first():
        return True
    if db.query(M.CanteenGuardian.id).filter(M.CanteenGuardian.phone_key == key).first():
        return True
    return _rider_has_phone(db, key)


def _rider_has_phone(db: Session, key) -> bool:
    """PostgreSQL-only look-up (right / regexp_replace), the same one login_service uses. The SQLite test harness replaces it; it is verified on PostgreSQL only."""
    from app.models.rider import Rider
    return db.query(Rider.id).filter(func.right(func.regexp_replace(Rider.mobile_number, r"\D", "", "g"), 9) == key).first() is not None


def add_guardian(db: Session, business_id, bu, student_id, body: dict, actor: K.Actor, commit=True) -> dict:
    if not actor.is_owner_or_admin:
        K.perm_of(db, bu).need("can_manage_students")
    st = K.student_of(db, business_id, student_id)
    from app.routers.mobile_number import validate_mobile_number
    ok, norm, err = validate_mobile_number(body.get("mobile_number") or "")
    if not ok:
        raise K.CanteenError("BAD_PHONE", err or "Enter a valid phone number.", 422)
    existing = db.query(M.CanteenGuardian).filter_by(phone_key=norm[-9:]).first()
    links = db.query(M.CanteenGuardianLink).filter_by(student_id=st.id, status="active").all()
    if len(links) >= 2 and not (existing and any(l.guardian_id == existing.id for l in links)):
        raise K.CanteenError("TWO_GUARDIANS_MAX", "A student can have two guardians at most.")
    if existing:
        if any(l.guardian_id == existing.id for l in links):
            raise K.CanteenError("ALREADY_LINKED", "This parent is already linked to this student.")
        g = existing                                                              # one parent account, many children
    else:
        if _phone_used_in_smart_bizna(db, norm):
            raise K.CanteenError("PHONE_ALREADY_IN_SMART_BIZNA", "This number is already used in Smart Bizna, so it cannot be a parent account. Use a different number.")
        g = M.CanteenGuardian(full_name=_name(body.get("full_name")), mobile_number=norm, phone_key=norm[-9:], email=(body.get("email") or None))
        db.add(g)
        db.flush()
    pos = body.get("position") or next(p for p in (1, 2) if p not in {l.position for l in links})
    db.add(M.CanteenGuardianLink(business_id=business_id, guardian_id=g.id, student_id=st.id, relationship=(body.get("relationship") or "PARENT").upper()[:20], position=pos,
                                 whatsapp_opt_in=bool(body.get("whatsapp_opt_in"))))
    K.audit(db, business_id, actor, "GUARDIAN_ADD", "canteen_student", st.id, {"guardian": str(g.id)})
    if commit:
        _commit(db, "That position is taken.")
    return {"guardian_id": str(g.id), "student": student_dict(st, guardians_of(db, st.id))}


def remove_guardian(db: Session, business_id, student_id, guardian_id, actor: K.Actor):
    _only_owner(actor)
    n = db.query(M.CanteenGuardianLink).filter_by(business_id=business_id, student_id=student_id, guardian_id=guardian_id).delete()
    K.audit(db, business_id, actor, "GUARDIAN_REMOVE", "canteen_student", student_id, {"guardian": str(guardian_id)})
    db.commit()
    return {"removed": n}


def lookup_students(db: Session, business_id, q, limit=20) -> list:
    q = (q or "").strip()
    query = db.query(M.CanteenStudent).filter_by(business_id=business_id, status="active")
    if q:
        like = f"%{q.lower()}%"
        query = query.filter(func.lower(M.CanteenStudent.full_name).like(like) | func.lower(M.CanteenStudent.admission_no).like(like))
    return [student_dict(s) for s in query.order_by(M.CanteenStudent.full_name).limit(limit).all()]


CSV_COLUMNS = ("admission_no", "full_name", "class_name", "level", "guardian1_name", "guardian1_mobile", "guardian2_name", "guardian2_mobile", "whatsapp_consent")


def import_students(db: Session, business_id, bu, csv_text, actor: K.Actor, dry_run=True) -> dict:
    """CSV with a header row: admission_no, full_name, class_name, level, guardian1_name, guardian1_mobile, guardian2_name, guardian2_mobile, whatsapp_consent (yes/no).
    A row with the same admission number updates the student; guardians are added when the number is new. dry_run=True checks everything and saves nothing."""
    if not actor.is_owner_or_admin:
        K.perm_of(db, bu).need("can_manage_students")
    rdr = csv.DictReader(io.StringIO((csv_text or "").lstrip("﻿")))
    if not rdr.fieldnames or "admission_no" not in [h.strip() for h in rdr.fieldnames] or "full_name" not in [h.strip() for h in rdr.fieldnames]:
        raise K.CanteenError("BAD_CSV", "The first row must have the columns admission_no and full_name.", 422)
    created = updated = 0
    errors = []
    seen = set()
    for n, row in enumerate(rdr, start=2):
        row = {(k or "").strip(): (v or "").strip() for k, v in row.items()}
        if not any(row.values()):
            continue
        sp = db.begin_nested()
        try:
            adm = row.get("admission_no", "")
            if adm in seen:
                raise K.CanteenError("DUP_ROW", "This admission number appears twice in the file.")
            seen.add(adm)
            ex = db.query(M.CanteenStudent).filter_by(business_id=business_id, admission_no=adm).first()
            data = {"admission_no": adm, "full_name": row.get("full_name"), "class_name": row.get("class_name") or None}
            if row.get("level"):
                data["level"] = row["level"].upper()
            if row.get("whatsapp_consent"):
                data["whatsapp_consent"] = row["whatsapp_consent"].lower() in ("yes", "y", "true", "1")
            st = save_student(db, business_id, bu, data, actor, ex.id if ex else None, commit=False)
            for i in (1, 2):
                if row.get(f"guardian{i}_mobile") and not ex:
                    add_guardian(db, business_id, bu, st["id"], {"full_name": row.get(f"guardian{i}_name"), "mobile_number": row[f"guardian{i}_mobile"], "position": i}, actor, commit=False)
            db.flush()
            created, updated = (created + 1, updated) if not ex else (created, updated + 1)
            sp.commit() if not dry_run else sp.rollback()
        except K.CanteenError as e:
            sp.rollback()
            errors.append({"row": n, "message": e.message})
        except IntegrityError:
            sp.rollback()
            errors.append({"row": n, "message": "This row clashes with an existing student or phone number."})
    if dry_run:
        db.rollback()
    else:
        K.audit(db, business_id, actor, "STUDENT_IMPORT", "canteen_student", None, {"created": created, "updated": updated, "errors": len(errors)})
        db.commit()
    return {"dry_run": dry_run, "created": created, "updated": updated, "errors": errors}
