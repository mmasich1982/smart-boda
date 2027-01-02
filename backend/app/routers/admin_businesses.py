# backend/app/routers/admin_businesses.py
# SMART BIZNA (admin side): the Administrator registers a business and its users. No code or password is given out: each user
# just opens the app and types their number in Setup My Profile (routers/setup_profile.py finds the record).
#   GET    /admin/businesses/phone-check?phone=   -> {available, message, where}
#   GET    /admin/businesses                      -> {total, pending, activated, items:[business + users]}
#   POST   /admin/businesses                      -> registers a business; user 1 is the Business Owner, the rest Sales/Service Persons
#   DELETE /admin/businesses/{id}                 -> only while nobody in it has set up yet (typo clean-up)
#   GET    /admin/businesses/map?q=&status=&business_type_code=  -> BUSINESSES MAP: every business with a GPS position, plus the ones still without one
# LOCATION (migration 004): a new business is registered with its GPS position (latitude, longitude, accuracy, source) captured by the
# Administrator; County / Sub-county / Ward are no longer asked or accepted. Businesses registered before keep their place name and have no position until
# the Administrator captures one (PATCH). There is NO transition: an old admin app build that sends no GPS position is refused with a clear message.
# Changing a business later (journey L of the scope document):
#   PATCH  /admin/businesses/{id}                       -> name and the two business tile defaults (Purchases / Expenses)
#   POST   /admin/businesses/{id}/deactivate | /reactivate   -> switch the whole business off / on
#   POST   /admin/businesses/{id}/users                 -> add a Sales/Service Person to an existing business
#   PATCH  /admin/businesses/{id}/users/{uid}           -> name / phone (only while the person has not set up) and the person's own tile choices
#   DELETE /admin/businesses/{id}/users/{uid}           -> only while the person has not set up (never the Owner)
#   POST   /admin/businesses/{id}/users/{uid}/deactivate | /reactivate
#   POST   /admin/businesses/{id}/change-owner          -> names another user the Owner in ONE step (never none, never two)
#   GET    /admin/businesses/{id}/performance?view=&periods=  -> BUSINESS PERFORMANCE tab: daily / monthly / quarterly / half_yearly / yearly figures,
#                                                              trend, payment methods, cost breakdown, people, Lipa Later exposure, activity and advice prompts (read only)
#                                                              RELEASE 4.4 (one-year retention): only periods the stored data fully covers are listed; the reply also carries data_since,
#                                                              kept_note, headline.comparison and the Lipa Later records to be removed within 30 days.
# Rules: exactly one Owner (the first user); NO maximum number of users; a mobile number must exist nowhere in Smart Boda
# (same check as individual riders, extended to business users); Purchases / Expenses tile choices are saved (business default
# + optional per-person Yes/No) but only enforced in a later release.
import math
import re
import uuid
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Optional, Literal
from uuid import UUID as RowId   # NOT "UUID": star-imports of the models bring SQLAlchemy's UUID column type into scope
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import object_session, Session
from app.auth import require_admin
from app.database import get_db
from app.models.admin_user import AdminUser
from app.models.canteen import CanteenUserPerm
from app.models.business import (BusinessUserPermission, Business, BusinessUser, BusinessTypeMaster, OWNER, SALES_PERSON, AWAITING, REGISTERED, INACTIVE,
                                 PENDING_SETUP, ACTIVATED)
from app.routers.mobile_number import validate_mobile_number
from app.services.group_roles import phone_key
from app.services.individual_rider_service import find_phone_conflict
from app.services.business_service import existing_owner, business_memberships, existing_staff, owner_key, lock_number
from app.services import business_performance_service as perf
from app.services import team_permissions as TP
from app.routers.business_ops import TeamPermsIn
from app.services import business_net_profit_service as npf

router = APIRouter(prefix="/admin/businesses", tags=["admin-businesses"], dependencies=[Depends(require_admin)])


def _name(v):
    v = re.sub(r"\s+", " ", v or "").strip()
    if len(v) < 2:
        raise ValueError("Enter a name of at least 2 characters.")
    return v


class BusinessUserIn(BaseModel):
    full_name: str = Field(min_length=2, max_length=80)
    mobile_number: str = Field(min_length=9, max_length=20)
    can_see_purchases: Optional[bool] = None       # per-person choice for a Sales/Service Person; None = Same as business
    can_see_expenses: Optional[bool] = None
    permissions: Optional[TeamPermsIn] = None      # RELEASE 5.5 build 2: Team permissions of a Sales/Service Person; left out = may sell, nothing else
    same_owner: bool = False                       # MULTIPLE BUSINESSES, user 1 only: the Administrator confirmed this number is an EXISTING Owner getting another business
    same_staff: bool = False                       # the Administrator confirmed this is a Sales/Service Person who already works for THIS Owner in another business

    @field_validator("full_name")
    @classmethod
    def _n(cls, v):
        return _name(v)

    @field_validator("mobile_number")
    @classmethod
    def _m(cls, v):
        ok, normalized, err = validate_mobile_number(v)
        if not ok:
            raise ValueError(err or "Enter a valid Kenyan mobile number, e.g. 0712345678.")
        return normalized


class BusinessIn(BaseModel):
    business_name: str = Field(min_length=2, max_length=80)
    sales_can_see_purchases: bool = False          # business default for every Sales/Service Person (always saved, never empty)
    sales_can_see_expenses: bool = False
    business_type_code: str                                # the Administrator chooses the Business Type at pre-registration (required)
    sale_mode: Literal["CALCULATOR", "ITEMS", "BOTH"]      # RELEASE 5.5 build 2: how sales and purchases are captured (required)
    offering: Literal["GOODS", "SERVICES", "BOTH"] = "BOTH"
    latitude: Optional[float] = None                       # the business GPS position, captured by the Administrator (required unless an old app sends the three place ids)
    longitude: Optional[float] = None
    location_accuracy_m: Optional[float] = None            # metres, as reported by the device (omit for a typed position)
    location_source: Optional[str] = None                  # 'gps' (taken from the device) or 'manual' (typed / pasted); anything else is stored as 'manual'
    users: List[BusinessUserIn] = Field(min_length=1)      # no maximum

    @field_validator("business_name")
    @classmethod
    def _bn(cls, v):
        return _name(v)


def _check_type(db: Session, code):
    """The Business Type is chosen from the Administrator's list (active types only). No business user ever chooses it."""
    bt = db.query(BusinessTypeMaster).filter_by(code=code, is_active=True).first()
    if not bt:
        raise HTTPException(422, "Choose a valid business type.")
    return bt.code


def _check_gps(latitude, longitude, accuracy=None, source=None):
    """Server-side rules for a captured position. Returns (lat, lng, accuracy, source) rounded to 6 / 1 decimals, or raises 422.
    Both coordinates together; finite; inside the world; never 0,0 (the value a phone reports when it has no fix at all)."""
    if latitude is None or longitude is None:
        raise HTTPException(422, "Send the latitude and the longitude together.")
    if not (math.isfinite(latitude) and math.isfinite(longitude)):
        raise HTTPException(422, "The location is not a valid position.")
    if not (-90 <= latitude <= 90) or not (-180 <= longitude <= 180):
        raise HTTPException(422, "The location is outside the world: latitude must be between -90 and 90, longitude between -180 and 180.")
    if latitude == 0 and longitude == 0:
        raise HTTPException(422, "The location 0, 0 is what a phone reports when it has no GPS fix. Capture the location again.")
    lat = Decimal(str(latitude)).quantize(Decimal("0.000001"), ROUND_HALF_UP)
    lng = Decimal(str(longitude)).quantize(Decimal("0.000001"), ROUND_HALF_UP)
    acc = None
    if accuracy is not None:
        if not math.isfinite(accuracy) or accuracy < 0 or accuracy > 99999:
            raise HTTPException(422, "The location accuracy is not valid.")
        acc = Decimal(str(accuracy)).quantize(Decimal("0.1"), ROUND_HALF_UP)
    return lat, lng, acc, (source if source in ("gps", "manual") else "manual")


def _set_gps(b: Business, latitude, longitude, accuracy, source):
    b.latitude, b.longitude, b.location_accuracy_m, b.location_source = _check_gps(latitude, longitude, accuracy, source)
    b.location_captured_at = datetime.now(timezone.utc)


def working_permissions(u: BusinessUser, b: Business):
    """What this person can really see: the Owner always sees both tiles; a Sales/Service Person uses their own Yes / No, or the
    business choice when theirs is empty ("Same as business")."""
    if u.role == OWNER:
        return True, True
    return (b.sales_can_see_purchases if u.can_see_purchases is None else u.can_see_purchases,
            b.sales_can_see_expenses if u.can_see_expenses is None else u.can_see_expenses)


def _apply_roles(u: BusinessUser, changes: dict):
    """The two roles that can be switched (Sell is always on). Work saved on the phone before a role was taken away is still accepted."""
    for role, column in (("purchases", "can_see_purchases"), ("expenses", "can_see_expenses")):
        if role in changes:
            setattr(u, column, changes[role])
            u.perm_changed_at = datetime.now(timezone.utc)
    TP.set_access(u, changes)


def _who(admin) -> str:
    return (getattr(admin, "name", None) or "Administrator")[:80]


def _user_row(u: BusinessUser, b: Business, perms: dict) -> dict:
    purchases, expenses = working_permissions(u, b)
    return {"id": str(u.id), "full_name": u.full_name, "mobile_number": u.mobile_number, "role": u.role, "status": u.status,
            "can_see_purchases": u.can_see_purchases, "can_see_expenses": u.can_see_expenses,           # NULL = Same as business
            "purchases_allowed": purchases, "expenses_allowed": expenses,                                # the working answer
            "permissions": perms, "can_see_costs": TP.sees_costs(perms, u.role == OWNER) or TP.access_of(u)["buying_prices"],
            "stock_access": TP.access_stored(u),
            "registered_at": u.registered_at.isoformat() if u.registered_at else None}


def _place(b: Business, places=None) -> dict:
    """The business LOCATION: its GPS position (new), and the County / Sub-county / Ward it was given before the change (kept as they were)."""
    names = (places or {})
    gps = b.latitude is not None and b.longitude is not None
    return {"latitude": float(b.latitude) if gps else None, "longitude": float(b.longitude) if gps else None, "has_gps": gps,
            "location_accuracy_m": float(b.location_accuracy_m) if b.location_accuracy_m is not None else None,
            "location_source": b.location_source if gps else None,
            "location_captured_at": b.location_captured_at.isoformat() if b.location_captured_at else None,
            "county_id": b.county_id, "sub_county_id": b.sub_county_id, "ward_id": b.ward_id, "county": names.get(("c", b.county_id)),
            "sub_county": names.get(("s", b.sub_county_id)), "ward": names.get(("w", b.ward_id))}


def _place_names(db: Session, rows) -> dict:
    from app.models.location_models import County, SubCounty, Ward
    out = {}
    for model, key, col in ((County, "c", "county_name"), (SubCounty, "s", "sub_county_name"), (Ward, "w", "ward_name")):
        ids = {getattr(b, {"c": "county_id", "s": "sub_county_id", "w": "ward_id"}[key]) for b in rows} - {None}
        if ids:
            for r in db.query(model).filter(model.id.in_(ids)).all():
                out[(key, r.id)] = getattr(r, col)
    return out


def _row(b: Business, users, type_name=None, places=None, also=None) -> dict:
    users = sorted(users, key=lambda u: (u.role != OWNER, u.created_at or 0))
    also = also or {}
    db = object_session(b)
    rows = {r.business_user_id: r for r in db.query(BusinessUserPermission).filter_by(business_id=b.id).all()}
    canteen = ({r.business_user_id: r for r in db.query(CanteenUserPerm).filter_by(business_id=b.id).all()}
               if b.business_type_code == TP.CANTEEN_TYPE else {})
    perms = {u.id: TP.permissions_of(u, b.business_type_code, rows.get(u.id), canteen.get(u.id)) for u in users}
    keys = [u.phone_key for u in users if u.role != OWNER]
    elsewhere = {}
    if keys:
        for k, name in (db.query(BusinessUser.phone_key, Business.business_name).join(Business, Business.id == BusinessUser.business_id)
                        .filter(BusinessUser.phone_key.in_(keys), BusinessUser.business_id != b.id).all()):
            elsewhere.setdefault(k, []).append(name)
    return {"also_owns": also.get(b.id, []), "id": str(b.id), "business_name": b.business_name, "business_type_code": b.business_type_code, "business_type": type_name, **_place(b, places),
            "status": b.status, "sales_can_see_purchases": b.sales_can_see_purchases, "sales_can_see_expenses": b.sales_can_see_expenses,
            "created_at": b.created_at.isoformat() if b.created_at else None, "sale_mode": b.sale_mode, "offering": b.offering, "users": [{**_user_row(u, b, perms[u.id]), "also_in": sorted(elsewhere.get(u.phone_key, []))} for u in users]}


def _type_name(db: Session, b: Business):
    t = db.query(BusinessTypeMaster.display_name).filter_by(code=b.business_type_code).first() if b.business_type_code else None
    return t[0] if t else None


def _also_owns(db: Session, rows) -> dict:
    """MULTIPLE BUSINESSES: for each business, the NAMES of the other businesses its Owner also owns (empty for most). Shown to the Administrator only."""
    ids = [b.id for b in rows]
    if not ids:
        return {}
    owners = db.query(BusinessUser).filter(BusinessUser.business_id.in_(ids), BusinessUser.role == OWNER).all()
    keys = {o.phone_key for o in owners}
    if not keys:
        return {}
    others = (db.query(BusinessUser.phone_key, Business.id, Business.business_name).join(Business, Business.id == BusinessUser.business_id)
              .filter(BusinessUser.phone_key.in_(keys), BusinessUser.role == OWNER).all())
    out = {}
    for o in owners:
        out[o.business_id] = sorted(n for k, bid_, n in others if k == o.phone_key and bid_ != o.business_id)
    return {k: v for k, v in out.items() if v}


def _full(db: Session, b: Business) -> dict:
    return _row(b, db.query(BusinessUser).filter_by(business_id=b.id).all(), _type_name(db, b), _place_names(db, [b]), _also_owns(db, [b]))


def _get(db: Session, business_id) -> Business:
    b = db.get(Business, business_id)
    if not b:
        raise HTTPException(404, "Business not found.")
    return b


def _get_user(db: Session, b: Business, user_id) -> BusinessUser:
    u = db.get(BusinessUser, user_id)
    if not u or u.business_id != b.id:
        raise HTTPException(404, "User not found in this business.")
    return u


def _staff_may_join(db: Session, phone, owner_phone_key, name="This person"):
    """The existing Sales/Service Person behind this number, when they may also work for the Owner with `owner_phone_key`; otherwise a 409."""
    staff = existing_staff(db, phone)
    if not staff or find_phone_conflict(db, phone, allow_staff_reuse=True):
        raise HTTPException(409, f"{name}: this number is not an existing Sales/Service Person, so it cannot be used for 'same person'.")
    if not owner_phone_key or staff["owner_keys"] != {owner_phone_key}:
        raise HTTPException(409, f"{name}: this person works for a different Owner. A person can only work in several businesses of the same Owner.")
    return staff


def _staff_person(db: Session, b: Business, staff, u: BusinessUserIn) -> BusinessUser:
    """One more membership for a person who already works for this Owner: same name, same account, no second registration."""
    now = datetime.now(timezone.utc)
    person = BusinessUser(business_id=b.id, full_name=staff["full_name"], mobile_number=u.mobile_number, phone_key=phone_key(u.mobile_number), role=SALES_PERSON,
                          status=REGISTERED if staff["registered"] else AWAITING, rider_id=staff["rider_id"], registered_at=now if staff["registered"] else None,
                          can_see_purchases=u.can_see_purchases, can_see_expenses=u.can_see_expenses)          # roles are chosen for EACH business
    if staff["registered"]:
        b.status = ACTIVATED
    return person


@router.get("/phone-check")
def phone_check(phone: str, business_id: Optional[str] = None, owner_phone: Optional[str] = None, db: Session = Depends(get_db)):
    """`business_id` (adding a person to a business) or `owner_phone` (the Owner typed on the registration form) says whose staff may be reused."""
    ok, normalized, err = validate_mobile_number(phone)
    if not ok:
        raise HTTPException(400, err or "Enter a valid Kenyan mobile number.")
    owner = existing_owner(db, normalized)               # MULTIPLE BUSINESSES: an existing Business Owner may be given another business
    if owner and not find_phone_conflict(db, normalized, allow_owner_reuse=True):
        names = ", ".join(b["business_name"] for b in owner["businesses"])
        return {"available": False, "can_add_as_owner": True, "mobile_number": normalized, "where": "business_owner",
                "owner_name": owner["full_name"], "owner_of": owner["businesses"],
                "message": f"This person ({owner['full_name']}) already owns: {names}. You can register this business under the same Owner. For a Sales/Service Person this number cannot be used."}
    staff = existing_staff(db, normalized)
    if staff and not find_phone_conflict(db, normalized, allow_staff_reuse=True):
        key, target = None, None
        if business_id:
            try:
                target = db.get(Business, uuid.UUID(business_id))
            except ValueError:
                target = None
            key = owner_key(db, target.id) if target else None
        elif owner_phone and validate_mobile_number(owner_phone)[0]:
            key = phone_key(owner_phone)
        if key and staff["owner_keys"] == {key} and (target is None or target.id not in staff["business_ids"]):
            names = ", ".join(b["business_name"] for b in staff["businesses"])
            return {"available": False, "can_add_as_owner": False, "can_add_as_staff": True, "mobile_number": normalized, "where": "business_staff",
                    "staff_name": staff["full_name"], "works_in": staff["businesses"],
                    "message": f"{staff['full_name']} already works for this Owner in: {names}. You can add the same person to this business too."}
    c = find_phone_conflict(db, normalized)
    if c:
        return {"available": False, "can_add_as_owner": False, "mobile_number": normalized, "where": c["where"], "message": c["message"]}
    return {"available": True, "can_add_as_owner": False, "mobile_number": normalized, "message": "This number is available."}


def _filtered(db: Session, q=None, status=None):
    """The search used by both the Businesses and Users list and the Businesses Map (name, person or phone; and status)."""
    qry = db.query(Business)
    if q and q.strip():
        like = f"%{q.strip()}%"
        d = re.sub(r"\D", "", q)
        d = d[3:] if d.startswith("254") else d[1:] if d.startswith("0") else d
        sub = db.query(BusinessUser.business_id).filter(or_(BusinessUser.full_name.ilike(like),
                                                          *( [BusinessUser.phone_key.like(f"%{d[-9:]}%")] if d else [] )))
        qry = qry.filter(or_(Business.business_name.ilike(like), Business.id.in_(sub)))
    if status in (PENDING_SETUP, ACTIVATED, INACTIVE):
        qry = qry.filter(Business.status == status)
    return qry


MAP_MAX_PINS = 5000          # one map never needs more; a tighter filter narrows it
MAP_MAX_MISSING = 500


@router.get("/map")
def businesses_map(q: str = None, status: str = None, business_type_code: str = None, db: Session = Depends(get_db)):
    """BUSINESSES MAP (console and Admin App). Every matching business that has a GPS position (pins), and a short list of the ones that do not
    yet (so the Administrator can go and capture them). Read only; no phone numbers are returned, only the Owner's name."""
    qry = _filtered(db, q, status)
    if business_type_code:
        qry = qry.filter(Business.business_type_code == business_type_code)
    located_q = qry.filter(Business.latitude.isnot(None), Business.longitude.isnot(None))
    missing_q = qry.filter(or_(Business.latitude.is_(None), Business.longitude.is_(None)))
    n_located, n_missing = located_q.count(), missing_q.count()
    pins = located_q.order_by(Business.business_name).limit(MAP_MAX_PINS).all()
    missing = missing_q.order_by(Business.business_name).limit(MAP_MAX_MISSING).all()
    shown = pins + missing
    ids = [b.id for b in shown]
    owners, counts = {}, {}
    if ids:
        for bid, name in db.query(BusinessUser.business_id, BusinessUser.full_name).filter(
                BusinessUser.business_id.in_(ids), BusinessUser.role == OWNER, BusinessUser.status != INACTIVE).all():
            owners[bid] = name
        counts = dict(db.query(BusinessUser.business_id, func.count(BusinessUser.id)).filter(BusinessUser.business_id.in_(ids)).group_by(BusinessUser.business_id).all())
    types = dict(db.query(BusinessTypeMaster.code, BusinessTypeMaster.display_name).all())
    places = _place_names(db, shown)

    def item(b):
        p = _place(b, places)
        return {"id": str(b.id), "business_name": b.business_name, "business_type": types.get(b.business_type_code), "status": b.status,
                "owner_name": owners.get(b.id), "users": int(counts.get(b.id, 0)),
                "latitude": p["latitude"], "longitude": p["longitude"], "location_accuracy_m": p["location_accuracy_m"],
                "location_source": p["location_source"], "location_captured_at": p["location_captured_at"],
                "place": ", ".join(x for x in (p["ward"], p["sub_county"], p["county"]) if x) or None}      # the old County / Sub-county / Ward text, if it has one
    return {"total": n_located + n_missing, "located": n_located, "not_located": n_missing,
            "items": [item(b) for b in pins], "missing": [item(b) for b in missing], "pins_truncated": n_located > len(pins), "missing_truncated": n_missing > len(missing)}


@router.get("")
def list_businesses(q: str = None, status: str = None, page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
                    db: Session = Depends(get_db)):
    qry = _filtered(db, q, status)
    total = qry.count()
    rows = qry.order_by(Business.created_at.desc()).offset((page - 1) * page_size).limit(page_size).all()
    users = db.query(BusinessUser).filter(BusinessUser.business_id.in_([b.id for b in rows])).all() if rows else []
    counts = dict(db.query(Business.status, func.count(Business.id)).group_by(Business.status).all())
    names = dict(db.query(BusinessTypeMaster.code, BusinessTypeMaster.display_name).all())
    places = _place_names(db, rows)
    also = _also_owns(db, rows)
    return {"total": total, "page": page, "page_size": page_size, "pending": counts.get(PENDING_SETUP, 0),
            "activated": counts.get(ACTIVATED, 0), "inactive": counts.get(INACTIVE, 0),
            "items": [_row(b, [u for u in users if u.business_id == b.id], names.get(b.business_type_code), places, also) for b in rows]}


@router.post("", status_code=201)
def create_business(body: BusinessIn, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)):
    seen = {}
    for i, u in enumerate(body.users, start=1):                       # the same number twice in one form
        k = phone_key(u.mobile_number)
        if k in seen:
            raise HTTPException(422, f"User {i} has the same mobile number as user {seen[k]}. Each person needs their own number.")
        seen[k] = i
    for u in sorted(body.users, key=lambda x: phone_key(x.mobile_number)):
        lock_number(db, u.mobile_number)
    owner_info, staff_info = None, {}
    for i, u in enumerate(body.users, start=1):                       # every number must exist nowhere in Smart Boda ...
        reuse = i == 1 and u.same_owner                               # ... except user 1 when the Administrator confirmed an EXISTING Owner
        if reuse:
            owner_info = existing_owner(db, u.mobile_number)
            if not owner_info:
                raise HTTPException(409, f"User 1 ({u.full_name}): this number is not an existing Business Owner, so it cannot be used for 'same Owner'.")
        elif i > 1 and u.same_owner:
            raise HTTPException(409, f"User {i} ({u.full_name}): only the Business Owner (user 1) can be an existing Owner. A Sales/Service Person needs a number that exists nowhere in Smart Boda.")
        if u.same_staff:                                              # ... or a Sales/Service Person who already works for this same Owner
            if i == 1 or not owner_info:
                raise HTTPException(409, f"User {i} ({u.full_name}): 'same person' is only for a Sales/Service Person of an existing Owner.")
            staff_info[i - 1] = _staff_may_join(db, u.mobile_number, phone_key(body.users[0].mobile_number), f"User {i} ({u.full_name})")
            continue
        c = find_phone_conflict(db, u.mobile_number, allow_owner_reuse=reuse)
        if c:
            raise HTTPException(409, f"User {i} ({u.full_name}): {c['message']} Use a different number.")
        if i == 1 and not reuse and existing_owner(db, u.mobile_number):
            raise HTTPException(409, f"User 1 ({u.full_name}): this number already belongs to a Business Owner. Confirm 'same Owner' to register this business under them.")
    if body.latitude is None and body.longitude is None:
        raise HTTPException(422, "Capture the business location (GPS) before registering.")
    _check_gps(body.latitude, body.longitude, body.location_accuracy_m, body.location_source)      # refuse a bad position before anything is saved
    type_code = _check_type(db, body.business_type_code)
    b = Business(business_name=body.business_name, status=PENDING_SETUP, created_by_admin_id=admin.id, business_type_code=type_code, sale_mode=body.sale_mode, offering=body.offering,
                 sales_can_see_purchases=body.sales_can_see_purchases, sales_can_see_expenses=body.sales_can_see_expenses)
    _set_gps(b, body.latitude, body.longitude, body.location_accuracy_m, body.location_source)         # new registrations store the position, never the three place ids
    db.add(b)
    db.flush()
    for i, u in enumerate(body.users):
        owner = i == 0                                                # user 1 is the Business Owner; there is always exactly one
        if owner and owner_info:                                      # an EXISTING Owner: same person, same account, no second registration
            now = datetime.now(timezone.utc)
            db.add(BusinessUser(business_id=b.id, full_name=owner_info["full_name"], mobile_number=u.mobile_number, phone_key=phone_key(u.mobile_number),
                                role=OWNER, status=REGISTERED if owner_info["registered"] else AWAITING, rider_id=owner_info["rider_id"],
                                registered_at=now if owner_info["registered"] else None))
            if owner_info["registered"]:
                b.status = ACTIVATED                                  # they have already set up: the new business is live at once
            continue
        if i in staff_info:
            person = _staff_person(db, b, staff_info[i], u)
            db.add(person)
            if u.permissions:
                _apply_roles(person, u.permissions.changes())
            continue
        person = BusinessUser(business_id=b.id, full_name=u.full_name, mobile_number=u.mobile_number, phone_key=phone_key(u.mobile_number),
                              role=OWNER if owner else SALES_PERSON, status=AWAITING,
                              can_see_purchases=None if owner else u.can_see_purchases,      # the Owner always sees both tiles
                              can_see_expenses=None if owner else u.can_see_expenses)
        db.add(person)
        if not owner and u.permissions:
            _apply_roles(person, u.permissions.changes())
    try:
        db.commit()
    except IntegrityError:                                            # two saves at once: the unique index wins
        db.rollback()
        raise HTTPException(409, "One of these numbers was just taken by another registration. Check the numbers and try again.")
    db.refresh(b)
    return _full(db, b)


@router.delete("/{business_id}")
def remove_business(business_id: RowId, db: Session = Depends(get_db)):
    b = db.get(Business, business_id)
    if not b:
        raise HTTPException(404, "Business not found.")
    users = db.query(BusinessUser).filter_by(business_id=b.id).all()
    if any(u.status != AWAITING for u in users):
        raise HTTPException(409, "Someone in this business has already set up in the app, so it cannot be removed.")
    for u in users:
        db.delete(u)
    db.delete(b)
    db.commit()
    return {"removed": True}


# ====================================================================================================================
# Changing a business later (journey L)
# ====================================================================================================================
class BusinessPatch(BaseModel):
    business_name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    sales_can_see_purchases: Optional[bool] = None          # the business default: always a Yes or a No, never empty
    sales_can_see_expenses: Optional[bool] = None
    business_type_code: Optional[str] = None                # the Administrator may correct the Business Type
    sale_mode: Optional[Literal["CALCULATOR", "ITEMS", "BOTH"]] = None
    offering: Optional[Literal["GOODS", "SERVICES", "BOTH"]] = None
    latitude: Optional[float] = None                        # capture the GPS position again (or for the first time, for a business registered before the change): send both
    longitude: Optional[float] = None
    location_accuracy_m: Optional[float] = None
    location_source: Optional[str] = None

    @field_validator("business_name")
    @classmethod
    def _bn(cls, v):
        return None if v is None else _name(v)


class UserPatch(BaseModel):
    full_name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    mobile_number: Optional[str] = Field(default=None, min_length=9, max_length=20)
    can_see_purchases: Optional[bool] = None                # send null to go back to "Same as business"
    can_see_expenses: Optional[bool] = None
    permissions: Optional[TeamPermsIn] = None               # only the permissions being changed

    @field_validator("full_name")
    @classmethod
    def _n(cls, v):
        return None if v is None else _name(v)

    @field_validator("mobile_number")
    @classmethod
    def _m(cls, v):
        if v is None:
            return None
        ok, normalized, err = validate_mobile_number(v)
        if not ok:
            raise ValueError(err or "Enter a valid Kenyan mobile number, e.g. 0712345678.")
        return normalized


class ChangeOwnerIn(BaseModel):
    user_id: RowId


@router.patch("/{business_id}")
def update_business(business_id: RowId, body: BusinessPatch, db: Session = Depends(get_db)):
    """Changing the business choice moves everyone who is on "Same as business"; people with their own Yes / No keep it."""
    b = _get(db, business_id)
    sent = body.model_fields_set
    if "business_name" in sent and body.business_name is not None:
        b.business_name = body.business_name
    if "business_type_code" in sent:
        if not body.business_type_code:
            raise HTTPException(422, "Choose a valid business type.")
        b.business_type_code = _check_type(db, body.business_type_code)
    if "sale_mode" in sent:
        if not body.sale_mode:
            raise HTTPException(422, "Choose how sales are captured: Calculator, Stock / Items, or Both.")
        b.sale_mode = body.sale_mode
    if "offering" in sent and body.offering:
        b.offering = body.offering
    if sent & {"latitude", "longitude"}:                                          # the Administrator captures the GPS position (both together)
        _set_gps(b, body.latitude, body.longitude, body.location_accuracy_m, body.location_source)
    for f in ("sales_can_see_purchases", "sales_can_see_expenses"):
        if f in sent:
            if getattr(body, f) is None:
                raise HTTPException(422, "The business choice must be Yes or No.")
            if getattr(b, f) != getattr(body, f):
                b.perm_changed_at = datetime.now(timezone.utc)
            setattr(b, f, getattr(body, f))
    db.commit()
    db.refresh(b)
    return _full(db, b)


@router.post("/{business_id}/deactivate")
def deactivate_business(business_id: RowId, db: Session = Depends(get_db)):
    b = _get(db, business_id)
    if b.status == INACTIVE:
        raise HTTPException(409, "This business is already switched off.")
    b.status = INACTIVE
    db.commit()
    return _full(db, b)


@router.post("/{business_id}/reactivate")
def reactivate_business(business_id: RowId, db: Session = Depends(get_db)):
    b = _get(db, business_id)
    if b.status != INACTIVE:
        raise HTTPException(409, "This business is not switched off.")
    anyone = db.query(BusinessUser.id).filter(BusinessUser.business_id == b.id, BusinessUser.rider_id.isnot(None)).first()
    b.status = ACTIVATED if anyone else PENDING_SETUP
    db.commit()
    return _full(db, b)


@router.post("/{business_id}/users", status_code=201)
def add_user(business_id: RowId, body: BusinessUserIn, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)):
    """A new Sales/Service Person for an existing business. They set up like everyone else; the Business Type is pre-selected."""
    b = _get(db, business_id)
    if b.status == INACTIVE:
        raise HTTPException(409, "This business is switched off. Reactivate it before adding people.")
    lock_number(db, body.mobile_number)
    if body.same_staff:
        staff = _staff_may_join(db, body.mobile_number, owner_key(db, b.id), body.full_name)
        if b.id in staff["business_ids"]:
            raise HTTPException(409, f"{staff['full_name']} is already in this business.")
        person = _staff_person(db, b, staff, body)
    else:
        c = find_phone_conflict(db, body.mobile_number)
        if c:
            raise HTTPException(409, c["message"] + " Use a different number.")
        person = BusinessUser(business_id=b.id, full_name=body.full_name, mobile_number=body.mobile_number, phone_key=phone_key(body.mobile_number),
                              role=SALES_PERSON, status=AWAITING, can_see_purchases=body.can_see_purchases, can_see_expenses=body.can_see_expenses)
    db.add(person)
    try:
        if body.permissions:
            _apply_roles(person, body.permissions.changes())
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "This number was just taken by another registration. Check the number and try again.")
    return _full(db, b)


@router.patch("/{business_id}/users/{user_id}")
def update_user(business_id: RowId, user_id: RowId, body: UserPatch, db: Session = Depends(get_db), admin: AdminUser = Depends(require_admin)):
    b = _get(db, business_id)
    u = _get_user(db, b, user_id)
    sent = body.model_fields_set
    if ({"full_name", "mobile_number"} & sent) and u.status != AWAITING:
        raise HTTPException(409, "This person has already set up in the app, so the name and number cannot be edited here. "
                                 "A phone change goes through the normal PIN recovery path.")
    if ({"full_name", "mobile_number"} & sent) and db.query(BusinessUser.id).filter(BusinessUser.phone_key == u.phone_key, BusinessUser.id != u.id).first():
        raise HTTPException(409, "This person is in more than one business, so the name and number are shared and cannot be edited here.")   # one person, one number
    if ({"can_see_purchases", "can_see_expenses"} & sent) and u.role == OWNER:
        raise HTTPException(422, "The Business Owner always sees both tiles, so there is nothing to choose.")
    if "permissions" in sent and body.permissions is not None and body.permissions.changes():
        if u.role == OWNER:
            raise HTTPException(422, "The Business Owner can always do everything, so there is nothing to choose.")
        _apply_roles(u, body.permissions.changes())
    if "full_name" in sent and body.full_name is not None:
        u.full_name = body.full_name
    if "mobile_number" in sent and body.mobile_number is not None and phone_key(body.mobile_number) != u.phone_key:
        c = find_phone_conflict(db, body.mobile_number)           # the person's OWN current number is not a clash (skipped above)
        if c:
            raise HTTPException(409, c["message"] + " Use a different number.")
        u.mobile_number, u.phone_key = body.mobile_number, phone_key(body.mobile_number)
    for f in ("can_see_purchases", "can_see_expenses"):
        if f in sent:
            if getattr(u, f) != getattr(body, f):
                u.perm_changed_at = datetime.now(timezone.utc)
            setattr(u, f, getattr(body, f))                       # True, False, or None = Same as business
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "This number was just taken by another registration. Check the number and try again.")
    return _full(db, b)


@router.delete("/{business_id}/users/{user_id}")
def remove_user(business_id: RowId, user_id: RowId, db: Session = Depends(get_db)):
    b = _get(db, business_id)
    u = _get_user(db, b, user_id)
    if u.role == OWNER:
        raise HTTPException(409, "The Business Owner cannot be removed. Name another Owner first, or remove the whole business.")
    if u.status != AWAITING:
        raise HTTPException(409, "This person has already set up in the app, so they cannot be removed. Switch them off instead.")
    db.delete(u)
    db.commit()
    return _full(db, b)


@router.post("/{business_id}/users/{user_id}/deactivate")
def deactivate_user(business_id: RowId, user_id: RowId, db: Session = Depends(get_db)):
    b = _get(db, business_id)
    u = _get_user(db, b, user_id)
    if u.status == INACTIVE:
        raise HTTPException(409, "This person is already switched off.")
    if u.role == OWNER:
        raise HTTPException(409, "The Business Owner cannot be switched off on their own. Name another Owner first, or switch off the whole business.")
    u.status = INACTIVE
    db.commit()
    return _full(db, b)


@router.post("/{business_id}/users/{user_id}/reactivate")
def reactivate_user(business_id: RowId, user_id: RowId, db: Session = Depends(get_db)):
    b = _get(db, business_id)
    u = _get_user(db, b, user_id)
    if u.status != INACTIVE:
        raise HTTPException(409, "This person is not switched off.")
    if b.status == INACTIVE:
        raise HTTPException(409, "The business is switched off. Reactivate the business first.")
    if u.role == SALES_PERSON:                                    # the Owners may have changed while they were switched off
        lock_number(db, u.mobile_number)
        _same_owner_only(db, u, owner_key(db, b.id))
    u.status = REGISTERED if u.rider_id else AWAITING             # back to where they were: set up, or still waiting to set up
    db.commit()
    return _full(db, b)


@router.post("/{business_id}/change-owner")
def change_owner(business_id: RowId, body: ChangeOwnerIn, db: Session = Depends(get_db)):
    """One step: the old Owner becomes a Sales/Service Person (their own records stay with them; their tile choices start at
    "Same as business") and the named person becomes the Owner. There is never no Owner and never two."""
    b = _get(db, business_id)
    if b.status == INACTIVE:
        raise HTTPException(409, "This business is switched off. Reactivate it first.")
    new = _get_user(db, b, body.user_id)
    if new.role == OWNER:
        raise HTTPException(409, "This person is already the Business Owner.")
    if new.status == INACTIVE:
        raise HTTPException(409, "This person is switched off. Reactivate them first, or choose someone else.")
    old = db.query(BusinessUser).filter(BusinessUser.business_id == b.id, BusinessUser.role == OWNER, BusinessUser.status != INACTIVE).first()
    if old and db.query(BusinessUser.id).filter(BusinessUser.phone_key == old.phone_key, BusinessUser.id != old.id).first():
        raise HTTPException(409, f"{old.full_name} also owns another business, so they cannot stay in this one as a Sales/Service Person. A person is either an Owner or staff, never both.")
    if db.query(BusinessUser.id).filter(BusinessUser.phone_key == new.phone_key, BusinessUser.id != new.id).first():
        raise HTTPException(409, f"{new.full_name} also works in another business as a Sales/Service Person, so they cannot become an Owner. A person is either an Owner or staff, never both.")
    people = db.query(BusinessUser).filter(BusinessUser.business_id == b.id, BusinessUser.role == SALES_PERSON, BusinessUser.status != INACTIVE, BusinessUser.id != new.id).all()
    for person in people:                                         # staff who also work elsewhere must still be working for ONE Owner
        _same_owner_only(db, person, new.phone_key)
    if old:
        old.role, old.can_see_purchases, old.can_see_expenses = SALES_PERSON, None, None
        old.perm_changed_at = datetime.now(timezone.utc)
        db.flush()                                                # the database allows one active Owner: free the seat first
    new.role, new.can_see_purchases, new.can_see_expenses = OWNER, None, None
    db.commit()
    return _full(db, b)


def _same_owner_only(db: Session, u: BusinessUser, owner_phone_key):
    """Every OTHER business this Sales/Service Person is switched on in must have the Owner `owner_phone_key`."""
    others = (db.query(BusinessUser, Business).join(Business, Business.id == BusinessUser.business_id)
              .filter(BusinessUser.phone_key == u.phone_key, BusinessUser.id != u.id, BusinessUser.status != INACTIVE).all())
    for other, ob in others:
        if other.role == OWNER or owner_key(db, ob.id) != owner_phone_key:
            raise HTTPException(409, f"{u.full_name} also works in \u201c{ob.business_name}\u201d, which would then have a different Owner. "
                                     "Switch them off in one of the businesses first.")


def _lipa_rows(db: Session, business_id):
    """What is still owed: customers to the business and the business to its suppliers (pending records, balance = amount minus payments)."""
    from app.models.business_lipa_later import (BusinessLipaLaterRecord, BusinessLipaLaterPayment, BusinessSupplierLipaRecord,
                                                BusinessSupplierLipaPayment)
    rows = []
    for kind, Rec, Pay in (("customer", BusinessLipaLaterRecord, BusinessLipaLaterPayment), ("supplier", BusinessSupplierLipaRecord, BusinessSupplierLipaPayment)):
        paid = dict(db.query(Pay.lipa_later_id, func.coalesce(func.sum(Pay.amount_ksh), 0)).filter(Pay.business_id == business_id).group_by(Pay.lipa_later_id).all())
        for r in db.query(Rec).filter(Rec.business_id == business_id, Rec.status == "pending").all():
            sold = r.sale_date if kind == "customer" else r.purchase_date
            rows.append({"kind": kind, "balance": max(0.0, float(r.amount) - float(paid.get(r.id, 0) or 0)), "due_date": r.due_date,
                         "record_day": sold.astimezone(npf.EAT).date() if sold else None})          # the sale / purchase day: one year after it the record is removed
    return rows


@router.get("/{business_id}/performance")
def business_performance(business_id: RowId, view: str = Query("monthly"), periods: Optional[int] = Query(None, ge=1, le=90), db: Session = Depends(get_db)):
    """BUSINESS PERFORMANCE of one business for the Administrator (console and Admin app). Read only. Uses the same money formula as the Owner's reports."""
    from app.services.business_daily_service import SummaryView
    b = _get(db, business_id)
    if view not in perf.VIEWS:
        raise HTTPException(422, "view must be one of: " + ", ".join(perf.VIEWS))
    sv = SummaryView(db, b.id)                      # the figures come from the daily summaries (the lines are no longer stored on the server)
    users = sv.users
    first_day = b.created_at.astimezone(npf.EAT).date() if getattr(b, "created_at", None) else None      # periods before the business began are not listed
    out = perf.build_performance(view, datetime.now(timezone.utc), sv, [], users, [], _lipa_rows(db, b.id), periods, first_day=first_day)
    out["business"] = {"id": str(b.id), "business_name": b.business_name, "status": b.status, "people": len(users)}
    return out
