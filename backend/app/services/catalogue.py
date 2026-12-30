# backend/app/services/catalogue.py
# SMART BIZNA RELEASE 5.5: the shared catalogue and the ONE picture per product (scope sections 2, 3, 7.1 and 8).
#   * a picture is processed once (white-edge and 600 px checks as in 5.0), kept as ONE 320 x 320 WebP and stored by content fingerprint, so the same picture is one row however many products/schools use it;
#   * a school's own item (canteen_item) is LINKED to its catalogue product by name (link table canteen_item_catalogue); the picture shown on the sales grid is the catalogue product's picture;
#   * the address of a picture is public and fingerprinted (/catalogue/pictures/<fingerprint>.webp): a product photo is not private, a browser <img> cannot send a sign-in header, and a
#     fingerprinted address can be cached for ever (it changes only when the picture changes). This is what makes a picture appear on the sales screen straight after the Administrator uploads it;
#   * pictures stored by 5.0 (canteen_item_image, three sizes per school per item) are converted here, in small batches, and are left in place (frozen) until a clean-up script is run.
# No route code here; routers/catalogue.py and routers/canteen.py call these functions.
import base64
import io
import re
import zipfile
from typing import Optional

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import canteen as M
from app.models.catalogue import CataloguePicture, CatalogueItem, CanteenItemCatalogue
from app.services import canteen_core as K, canteen_image as IMG

PICTURE_PATH = "/catalogue/pictures"
KINDS = ("GOODS", "SERVICE", "BY_MEASURE")


def name_key(name) -> str:
    return re.sub(r"\s+", " ", str(name or "").strip()).lower()[:120]


def picture_url(fingerprint) -> Optional[str]:
    return f"{PICTURE_PATH}/{fingerprint}.webp" if fingerprint else None


def _clean_name(name, n=120):
    v = re.sub(r"\s+", " ", str(name or "").strip())
    if len(v) < 2:
        raise K.CanteenError("BAD_NAME", "Type a name of at least 2 characters.", 422)
    return v[:n]


# ------------------------------------------------------------------------------------------------- pictures
def store_picture(db: Session, data: bytes, who: str = None, camera: bool = False):
    """Check and shrink an upload to the one 320 px picture and store it once (by fingerprint). -> (CataloguePicture, info dict). Raises CanteenError (IMAGE_* codes, 422)."""
    try:
        info = IMG.process_one(data, camera)
    except IMG.ImageRefused as e:
        raise K.CanteenError(e.code, e.message, 422)
    return _save_picture(db, info, who), info


def _save_picture(db: Session, info: dict, who: str = None) -> CataloguePicture:
    pic = db.query(CataloguePicture).filter_by(fingerprint=info["fingerprint"]).first()
    if pic:
        return pic
    pic = CataloguePicture(fingerprint=info["fingerprint"], webp=info["webp"], width=info.get("width"), height=info.get("height"), white_pct=info.get("white_pct"),
                           size_bytes=len(info["webp"]), uploaded_by=(who or "")[:80] or None)
    db.add(pic)
    db.flush()
    return pic


def picture_bytes(db: Session, fingerprint: str) -> Optional[bytes]:
    if not re.fullmatch(r"[0-9a-f]{64}", str(fingerprint or "")):
        return None
    row = db.query(CataloguePicture.webp).filter_by(fingerprint=fingerprint).first()
    return bytes(row[0]) if row else None


def drop_orphan_pictures(db: Session, picture_ids) -> int:
    n = 0
    for pid in {p for p in picture_ids if p}:
        if not db.query(CatalogueItem.id).filter_by(picture_id=pid).first():
            n += db.query(CataloguePicture).filter_by(id=pid).delete(synchronize_session=False)
    return n


# ------------------------------------------------------------------------------------------------- catalogue products
def item_row(ci: CatalogueItem, fingerprint=None, used_by=None) -> dict:
    d = {"id": str(ci.id), "name": ci.name, "category": ci.category, "unit": ci.unit, "kind": ci.kind, "perishable": bool(ci.perishable), "shelf_life_days": ci.shelf_life_days,
         "source": ci.source, "active": bool(ci.active), "has_picture": bool(fingerprint), "picture_url": picture_url(fingerprint), "picture_version": fingerprint[:12] if fingerprint else None}
    if used_by is not None:
        d["used_by"] = int(used_by)
    return d


def _fp_of(db: Session, ci: CatalogueItem):
    if not ci.picture_id:
        return None
    r = db.query(CataloguePicture.fingerprint).filter_by(id=ci.picture_id).first()
    return r[0] if r else None


def get_or_create(db: Session, name, category=None, unit=None, source="ADMIN", kind="GOODS", perishable=False, shelf_life_days=None) -> CatalogueItem:
    key = name_key(_clean_name(name))
    ci = db.query(CatalogueItem).filter_by(name_key=key).first()
    if ci:
        return ci
    ci = CatalogueItem(name=_clean_name(name), name_key=key, category=(category or None) and str(category)[:60], unit=(unit or None) and str(unit)[:30], kind=kind if kind in KINDS else "GOODS",
                       perishable=bool(perishable), shelf_life_days=shelf_life_days, source=source, active=True)
    db.add(ci)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        ci = db.query(CatalogueItem).filter_by(name_key=key).first()
    return ci


def link_business_item(db: Session, item: M.CanteenItem, source="BUSINESS") -> CatalogueItem:
    """The catalogue product of a school's item: the existing link, else the product with the same name, else a new (private) one. Always linked on return."""
    link = db.query(CanteenItemCatalogue).filter_by(item_id=item.id).first()
    if link:
        ci = db.query(CatalogueItem).filter_by(id=link.catalogue_item_id).first()
        if ci:
            return ci
    cat = db.query(M.CanteenCategory.name).filter_by(id=item.category_id).first() if item.category_id else None
    unit = db.query(M.CanteenUnit.name).filter_by(id=item.unit_id).first() if item.unit_id else None
    ci = get_or_create(db, item.name, cat[0] if cat else None, unit[0] if unit else None, source=source)
    if link:
        link.catalogue_item_id = ci.id
    else:
        db.add(CanteenItemCatalogue(item_id=item.id, catalogue_item_id=ci.id))
    db.flush()
    return ci


def link_if_catalogue_exists(db: Session, item: M.CanteenItem) -> bool:
    """When a school's new item has the name of a product already in the catalogue, link it (so the Administrator's picture shows at once). Never creates a product. True when linked."""
    if db.query(CanteenItemCatalogue.item_id).filter_by(item_id=item.id).first():
        return False
    ci = db.query(CatalogueItem).filter_by(name_key=name_key(item.name)).first()
    if not ci:
        return False
    db.add(CanteenItemCatalogue(item_id=item.id, catalogue_item_id=ci.id))
    db.flush()
    return True


def fingerprints_for_business(db: Session, business_id) -> dict:
    """{item_id (str): fingerprint} for every item of the business that has a catalogue picture. One query, no picture bytes are read."""
    rows = (db.query(CanteenItemCatalogue.item_id, CataloguePicture.fingerprint)
            .join(M.CanteenItem, M.CanteenItem.id == CanteenItemCatalogue.item_id)
            .join(CatalogueItem, CatalogueItem.id == CanteenItemCatalogue.catalogue_item_id)
            .join(CataloguePicture, CataloguePicture.id == CatalogueItem.picture_id)
            .filter(M.CanteenItem.business_id == business_id).all())
    return {str(i): fp for i, fp in rows}


def fingerprint_for_item(db: Session, item_id) -> Optional[str]:
    r = (db.query(CataloguePicture.fingerprint).join(CatalogueItem, CatalogueItem.picture_id == CataloguePicture.id)
         .join(CanteenItemCatalogue, CanteenItemCatalogue.catalogue_item_id == CatalogueItem.id).filter(CanteenItemCatalogue.item_id == item_id).first())
    return r[0] if r else None


def set_business_item_picture(db: Session, business_id, item_id, data: bytes, actor: K.Actor, camera: bool = False) -> dict:
    """The Administrator (any product) or an Owner (only a private product of their own school) sets the picture of a school's item. The product's ONE picture is replaced for everybody who sells it."""
    it = db.query(M.CanteenItem).filter_by(id=item_id, business_id=business_id).first()
    if not it:
        raise K.CanteenError("NOT_FOUND", "Item not found.", 404)
    ci = link_business_item(db, it)
    if not actor.is_admin:
        shared = db.query(func.count(CanteenItemCatalogue.item_id)).filter_by(catalogue_item_id=ci.id).scalar() or 0
        if ci.source in ("STARTER", "ADMIN") or shared > 1:
            raise K.CanteenError("PICTURE_MANAGED_BY_ADMIN", "This product's picture is kept by Smart Bizna. Ask the Administrator to change it.", 403)
    old = ci.picture_id
    pic, info = store_picture(db, data, actor.name, camera)
    ci.picture_id = pic.id
    if old and old != pic.id:
        drop_orphan_pictures(db, [old])
    K.audit(db, business_id, actor, "IMAGE_SET", "canteen_item", item_id, {"fp": pic.fingerprint[:12], "w": info["width"], "h": info["height"], "white_pct": info["white_pct"]})
    db.commit()
    return {"ok": True, "width": info["width"], "height": info["height"], "white_pct": info["white_pct"], "warning": info["warning"],
            "picture_url": picture_url(pic.fingerprint), "picture_version": pic.fingerprint[:12], "catalogue_item_id": str(ci.id)}


def remove_business_item_picture(db: Session, business_id, item_id, actor: K.Actor) -> dict:
    it = db.query(M.CanteenItem).filter_by(id=item_id, business_id=business_id).first()
    if not it:
        raise K.CanteenError("NOT_FOUND", "Item not found.", 404)
    removed = 0
    link = db.query(CanteenItemCatalogue).filter_by(item_id=item_id).first()
    ci = db.query(CatalogueItem).filter_by(id=link.catalogue_item_id).first() if link else None
    if ci and ci.picture_id:
        if not actor.is_admin:
            shared = db.query(func.count(CanteenItemCatalogue.item_id)).filter_by(catalogue_item_id=ci.id).scalar() or 0
            if ci.source in ("STARTER", "ADMIN") or shared > 1:
                raise K.CanteenError("PICTURE_MANAGED_BY_ADMIN", "This product's picture is kept by Smart Bizna. Ask the Administrator to change it.", 403)
        old, ci.picture_id = ci.picture_id, None
        db.flush()
        drop_orphan_pictures(db, [old])
        removed = 1
    removed += db.query(M.CanteenItemImage).filter_by(item_id=item_id, business_id=business_id).delete(synchronize_session=False)    # a 5.0 picture must not come back
    K.audit(db, business_id, actor, "IMAGE_REMOVE", "canteen_item", item_id, {})
    db.commit()
    return {"removed": removed}


# ------------------------------------------------------------------------------------------------- 5.0 pictures -> one picture
def convert_item_legacy(db: Session, item: M.CanteenItem, rows=None) -> bool:
    """Convert the 5.0 picture(s) of one item (DEFAULT first) into the catalogue's one picture. The 5.0 rows are kept. False when there was nothing to convert."""
    rows = rows if rows is not None else db.query(M.CanteenItemImage).filter_by(item_id=item.id).all()
    if not rows:
        return False
    best = sorted(rows, key=lambda r: {"DEFAULT": 0, "SCHOOL": 1, "UNIVERSITY": 2}.get(r.segment, 3))[0]
    try:
        info = IMG.shrink_existing(bytes(best.img_512))
    except IMG.ImageRefused:
        return False
    ci = link_business_item(db, item, source="LEGACY")
    if ci.picture_id:                                   # the product already has its picture (another school's, or the Administrator's): that one wins
        return True
    ci.picture_id = _save_picture(db, info, best.uploaded_by).id
    db.flush()
    return True


def convert_legacy(db: Session, business_id=None, limit=200) -> dict:
    """Convert up to `limit` items that have a 5.0 picture but no catalogue picture yet (all businesses, or one). Safe to repeat. -> {converted, remaining}."""
    have = db.query(CanteenItemCatalogue.item_id).join(CatalogueItem, CatalogueItem.id == CanteenItemCatalogue.catalogue_item_id).filter(CatalogueItem.picture_id.isnot(None))
    q = db.query(M.CanteenItem).filter(M.CanteenItem.id.in_(db.query(M.CanteenItemImage.item_id)), ~M.CanteenItem.id.in_(have))
    if business_id is not None:
        q = q.filter(M.CanteenItem.business_id == business_id)
    todo = q.limit(limit + 1).all()
    n = 0
    for it in todo[:limit]:
        if convert_item_legacy(db, it):
            n += 1
    db.commit()
    return {"converted": n, "remaining": max(0, len(todo) - limit)}


# ------------------------------------------------------------------------------------------------- Administrator: catalogue pages
def list_catalogue(db: Session, q=None, category=None, has_picture=None, page=1, page_size=50) -> dict:
    qry = db.query(CatalogueItem, CataloguePicture.fingerprint).outerjoin(CataloguePicture, CataloguePicture.id == CatalogueItem.picture_id)
    if q:
        for t in [t for t in re.split(r"\s+", q.lower().strip()) if t]:
            qry = qry.filter(CatalogueItem.name_key.like(f"%{t}%"))
    if category:
        qry = qry.filter(CatalogueItem.category == category)
    if has_picture is True:
        qry = qry.filter(CatalogueItem.picture_id.isnot(None))
    elif has_picture is False:
        qry = qry.filter(CatalogueItem.picture_id.is_(None))
    total = qry.count()
    page_size = max(1, min(int(page_size or 50), 200))
    pages = max(1, -(-total // page_size))
    page = min(max(1, int(page or 1)), pages)
    rows = qry.order_by(CatalogueItem.category, CatalogueItem.name).offset((page - 1) * page_size).limit(page_size).all()
    used = dict(db.query(CanteenItemCatalogue.catalogue_item_id, func.count(CanteenItemCatalogue.item_id)).filter(CanteenItemCatalogue.catalogue_item_id.in_([r[0].id for r in rows] or [None])).group_by(CanteenItemCatalogue.catalogue_item_id).all()) if rows else {}
    return {"items": [item_row(ci, fp, used.get(ci.id, 0)) for ci, fp in rows], "page": page, "pages": pages, "total": total, "coverage": coverage(db)}


def coverage(db: Session) -> dict:
    total = db.query(func.count(CatalogueItem.id)).scalar() or 0
    withp = db.query(func.count(CatalogueItem.id)).filter(CatalogueItem.picture_id.isnot(None)).scalar() or 0
    cats = db.query(CatalogueItem.category, func.count(CatalogueItem.id), func.count(CatalogueItem.picture_id)).group_by(CatalogueItem.category).order_by(CatalogueItem.category).all()
    return {"total": total, "with_picture": withp, "without_picture": total - withp, "by_category": [{"category": c or "(none)", "total": t, "with_picture": p} for c, t, p in cats]}


def save_catalogue_item(db: Session, body: dict, actor: K.Actor, item_id=None) -> dict:
    ci = db.query(CatalogueItem).filter_by(id=item_id).first() if item_id else None
    if item_id and not ci:
        raise K.CanteenError("NOT_FOUND", "Catalogue product not found.", 404)
    if not ci:
        key = name_key(_clean_name(body.get("name")))
        if db.query(CatalogueItem.id).filter_by(name_key=key).first():
            raise K.CanteenError("DUPLICATE", "A catalogue product with this name already exists.", 409)
        ci = CatalogueItem(name=_clean_name(body.get("name")), name_key=key, source="ADMIN", active=True)
        db.add(ci)
    elif body.get("name"):
        new = _clean_name(body["name"])
        k = name_key(new)
        if k != ci.name_key and db.query(CatalogueItem.id).filter(CatalogueItem.name_key == k, CatalogueItem.id != ci.id).first():
            raise K.CanteenError("DUPLICATE", "A catalogue product with this name already exists.", 409)
        ci.name, ci.name_key = new, k
    for f in ("category", "unit"):
        if f in body:
            setattr(ci, f, (str(body[f]).strip()[:60] or None) if body[f] else None)
    if "kind" in body and body["kind"] in KINDS:
        ci.kind = body["kind"]
    if "perishable" in body:
        ci.perishable = bool(body["perishable"])
    if "shelf_life_days" in body:
        ci.shelf_life_days = int(body["shelf_life_days"]) if body["shelf_life_days"] not in (None, "") else None
    if "active" in body:
        ci.active = bool(body["active"])
    db.flush()
    K.audit(db, None, actor, "SAVE_CATALOGUE_ITEM", "catalogue_item", ci.id, {k: str(v) for k, v in body.items() if k != "data_base64"})
    db.commit()
    return item_row(ci, _fp_of(db, ci))


def set_catalogue_picture(db: Session, item_id, data: bytes, actor: K.Actor) -> dict:
    ci = db.query(CatalogueItem).filter_by(id=item_id).first()
    if not ci:
        raise K.CanteenError("NOT_FOUND", "Catalogue product not found.", 404)
    old = ci.picture_id
    pic, info = store_picture(db, data, actor.name)
    ci.picture_id = pic.id
    db.flush()
    if old and old != pic.id:
        drop_orphan_pictures(db, [old])
    K.audit(db, None, actor, "CATALOGUE_PICTURE_SET", "catalogue_item", ci.id, {"fp": pic.fingerprint[:12], "w": info["width"], "h": info["height"]})
    db.commit()
    return {"ok": True, "width": info["width"], "height": info["height"], "white_pct": info["white_pct"], "warning": info["warning"],
            "picture_url": picture_url(pic.fingerprint), "picture_version": pic.fingerprint[:12], "item": item_row(ci, pic.fingerprint)}


def remove_catalogue_picture(db: Session, item_id, actor: K.Actor) -> dict:
    ci = db.query(CatalogueItem).filter_by(id=item_id).first()
    if not ci:
        raise K.CanteenError("NOT_FOUND", "Catalogue product not found.", 404)
    old, ci.picture_id = ci.picture_id, None
    db.flush()
    n = 1 if old else 0
    if old:
        drop_orphan_pictures(db, [old])
    K.audit(db, None, actor, "CATALOGUE_PICTURE_REMOVE", "catalogue_item", ci.id, {})
    db.commit()
    return {"removed": n}


def seed_starter(db: Session) -> dict:
    """The 27 starter products become catalogue products (no pictures yet). Safe to repeat."""
    from app.services.canteen_catalog import STARTER
    made = 0
    for cat, _family, _aud, names, _note in STARTER:
        for n in names:
            if not db.query(CatalogueItem.id).filter_by(name_key=name_key(n)).first():
                get_or_create(db, n, cat, "Piece", source="STARTER", perishable=("Cake" in cat or "Dairy" in cat or "Ice" in cat))
                made += 1
    db.commit()
    return {"created": made, "total": db.query(func.count(CatalogueItem.id)).scalar() or 0}


def link_all_by_name(db: Session, limit=2000) -> int:
    """Link every school item that has the same name as a catalogue product (the 27 starter products in particular). Safe to repeat."""
    have = db.query(CanteenItemCatalogue.item_id)
    items = db.query(M.CanteenItem).filter(~M.CanteenItem.id.in_(have)).limit(limit).all()
    keys = {name_key(it.name): it for it in items}
    n = 0
    if keys:
        for ci in db.query(CatalogueItem).filter(CatalogueItem.name_key.in_(list(keys))).all():
            it = keys[ci.name_key]
            db.add(CanteenItemCatalogue(item_id=it.id, catalogue_item_id=ci.id))
            n += 1
    db.commit()
    return n


def bulk_zip(db: Session, zip_bytes: bytes, actor: K.Actor, max_files=300) -> dict:
    """A zip of pictures named like the products ('Fanta Orange.jpg', or the catalogue id). Each picture is checked like a single upload. -> per-file report."""
    try:
        z = zipfile.ZipFile(io.BytesIO(zip_bytes))
    except Exception:
        raise K.CanteenError("BAD_ZIP", "That file is not a zip.", 422)
    report, done = [], 0
    for info in z.infolist():
        if info.is_dir() or info.filename.startswith("__MACOSX") or not re.search(r"\.(jpe?g|png|webp)$", info.filename, re.I):
            continue
        if done >= max_files:
            report.append({"file": info.filename, "ok": False, "message": f"Stopped after {max_files} pictures; upload the rest in another zip."})
            break
        done += 1
        stem = re.sub(r"\.[^.]+$", "", info.filename.split("/")[-1])
        ci = None
        if re.fullmatch(r"[0-9a-f-]{36}", stem.lower()):
            ci = db.query(CatalogueItem).filter_by(id=stem.lower()).first()
        if not ci:
            ci = db.query(CatalogueItem).filter_by(name_key=name_key(stem.replace("_", " "))).first()
        if not ci:
            report.append({"file": info.filename, "ok": False, "message": "No catalogue product with this name."})
            continue
        try:
            set_catalogue_picture(db, ci.id, z.read(info), actor)
            report.append({"file": info.filename, "ok": True, "product": ci.name})
        except K.CanteenError as e:
            db.rollback()
            report.append({"file": info.filename, "ok": False, "message": e.message})
    return {"results": report, "saved": sum(1 for r in report if r["ok"]), "refused": sum(1 for r in report if not r["ok"])}
