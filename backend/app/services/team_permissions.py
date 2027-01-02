# backend/app/services/team_permissions.py
# SMART BIZNA RELEASE 5.5 build 2 (step 1): what each Sales/Service Person may do, and the business's sale mode.
# One place decides, for every business type:
#   * the six Team permissions (the Owner ticks them on the Team screen; the Administrator can set the same ones; the latest change wins);
#   * who may see BUYING PRICES: the Owner, the Administrator, and a Sales/Service Person who holds a stock permission. Nobody else, ever.
# The Owner always may do everything, so no row is kept for the Owner.
# A school canteen already keeps four of these flags in canteen_user_perm (release 5.0); they stay there for a canteen, so the canteen screens and the Team
# screen always show the same answer.
from datetime import datetime, timedelta, timezone

from sqlalchemy.orm import Session

from app.models.business import BusinessUser, OWNER, BusinessUserPermission
from app.models.canteen import CanteenUserPerm

CANTEEN_TYPE = "school_canteen"

SALE_MODES = ("CALCULATOR", "ITEMS", "BOTH")
PERMISSIONS = ("sell", "receive_stock", "writeoff", "count_stock", "view_reports", "items_prices")
STOCK_PERMISSIONS = ("receive_stock", "writeoff", "count_stock", "items_prices")   # any one of them means the person handles stock, so sees buying prices
DEFAULTS = {p: p == "sell" for p in PERMISSIONS}
CANTEEN_COLUMN = {"receive_stock": "can_receive_stock", "writeoff": "can_writeoff", "count_stock": "can_count", "view_reports": "can_view_reports"}


def permissions_of(bu: BusinessUser, business_type_code, row=None, canteen_row=None) -> dict:
    """The working answer for one person, from rows already loaded."""
    if bu.role == OWNER:
        return {p: True for p in PERMISSIONS}
    # step 4d: a Sales/Service Person has exactly three roles: Sell (always on), Business Purchases and Business Expenses
    # (the last two are kept on the person, see business_user). Items, stock and reports are the Owner's alone.
    return dict(DEFAULTS)


def load(db: Session, bu: BusinessUser, business_type_code) -> dict:
    if bu.role == OWNER:
        return permissions_of(bu, business_type_code)
    row = db.query(BusinessUserPermission).filter_by(business_user_id=bu.id).first()
    canteen = db.query(CanteenUserPerm).filter_by(business_user_id=bu.id).first() if business_type_code == CANTEEN_TYPE else None
    return permissions_of(bu, business_type_code, row, canteen)


def sees_costs(permissions: dict, is_owner: bool = False) -> bool:
    return is_owner or any(permissions.get(p) for p in STOCK_PERMISSIONS)


def save(db: Session, biz, bu: BusinessUser, changes: dict, changed_by: str) -> dict:
    """`changes` holds only the permissions being changed. The caller has already checked who is asking; the caller commits."""
    row = db.query(BusinessUserPermission).filter_by(business_user_id=bu.id).first()
    current = load(db, bu, biz.business_type_code)
    if not row:
        row = BusinessUserPermission(business_user_id=bu.id, business_id=biz.id, **current)
        db.add(row)
    now = datetime.now(timezone.utc)
    removed = dict(row.removed_at or {})
    removed.update({p: now.isoformat() for p, value in changes.items() if current[p] and not value})      # empty now; kept for older rows
    row.removed_at = removed
    canteen = None
    if biz.business_type_code == CANTEEN_TYPE:
        canteen = db.query(CanteenUserPerm).filter_by(business_user_id=bu.id).first()
        if not canteen and set(changes) & set(CANTEEN_COLUMN):
            canteen = CanteenUserPerm(business_user_id=bu.id, business_id=biz.id, outlet_ids=[])
            db.add(canteen)
    for p, value in changes.items():
        value = DEFAULTS[p]                                # nothing here can be switched: Sell stays on, the rest stay off
        if p == "sell" and bool(value) != current["sell"]:
            row.sell_changed_at = now                       # a sale saved offline BEFORE Sell was taken away is still accepted
        setattr(row, p, bool(value))
        if canteen is not None and p in CANTEEN_COLUMN:
            setattr(canteen, CANTEEN_COLUMN[p], bool(value))
    row.changed_by, row.changed_at = changed_by, now
    db.flush()
    return load(db, bu, biz.business_type_code)


def held_until(row, permission):
    """When this permission was last taken away from the person, or None if it never was."""
    t = (getattr(row, "removed_at", None) or {}).get(permission) if row else None
    return datetime.fromisoformat(t) if t else None


def may_sell(db: Session, biz, bu: BusinessUser, when=None) -> bool:
    """Sell is on, or the sale was saved on the phone (`when`) before Sell was taken away: an offline sale is never lost."""
    if load(db, bu, biz.business_type_code)["sell"]:
        return True
    row = db.query(BusinessUserPermission).filter_by(business_user_id=bu.id).first()
    if not (row and row.sell_changed_at and when):
        return False
    changed = row.sell_changed_at
    if when.tzinfo is None:
        when = when.replace(tzinfo=timezone(timedelta(hours=3)))          # a time with no zone is the phone's own, East Africa Time
    if changed.tzinfo is None:
        changed = changed.replace(tzinfo=timezone.utc)
    return when < changed


# ------------------------------------------------------------------------------------------------ Items and Stock for a Sales/Service Person
# All off until the Owner or the Administrator switches them on, one by one, per business. The six menus under Items & Stock need the main
# switch too; "Add new supplier" and "See buying prices" stand on their own (they also apply to Business Purchases). Reports are never given.
STOCK_MENUS = ("items", "add_item", "stock_count", "write_off", "suggested_order", "suppliers")
EXTRA_ACCESS = ("add_supplier", "buying_prices")
ACCESS = ("items_stock",) + STOCK_MENUS + EXTRA_ACCESS


def access_stored(bu: BusinessUser) -> dict:
    """The switches as they are set (what the Team screens show)."""
    saved = bu.stock_access or {}
    return {k: bool(saved.get(k)) for k in ACCESS}


def access_of(bu: BusinessUser) -> dict:
    """What the person can really do. The Owner can do everything."""
    if bu.role == OWNER:
        return {k: True for k in ACCESS}
    a = access_stored(bu)
    return {k: a[k] and (k not in STOCK_MENUS or a["items_stock"]) for k in ACCESS}


def set_access(bu: BusinessUser, changes: dict):
    """`changes` holds only the switches being changed. The caller commits."""
    changes = {k: bool(v) for k, v in changes.items() if k in ACCESS}
    if not changes or bu.role == OWNER:
        return
    before = access_of(bu)
    saved = dict(bu.stock_access or {})
    saved.update(changes)
    removed = dict(saved.get("removed_at") or {})
    bu.stock_access = saved
    after = access_of(bu)
    now = datetime.now(timezone.utc).isoformat()
    removed.update({k: now for k in ACCESS if before[k] and not after[k]})
    bu.stock_access = dict(saved, removed_at=removed)


def had_access(bu: BusinessUser, key: str, when=None) -> bool:
    """Switched on now, or the work was saved on the phone (`when`) before it was switched off: offline work is never lost."""
    if access_of(bu)[key]:
        return True
    taken = ((bu.stock_access or {}).get("removed_at") or {}).get(key)
    if not (taken and when):
        return False
    if when.tzinfo is None:
        when = when.replace(tzinfo=timezone(timedelta(hours=3)))
    return when < datetime.fromisoformat(taken)


COST_KEYS = {"cost", "margin", "avg_cost", "unit_cost", "value"}           # report columns that are, or are worked out from, buying prices


def without_costs(report: dict) -> dict:
    """A report as a person who may not see buying prices gets it: the cost columns, and their totals, are not sent at all."""
    columns = [c for c in report["columns"] if c["key"] not in COST_KEYS]
    return dict(report, columns=columns, rows=[{k: v for k, v in r.items() if k not in COST_KEYS} for r in report["rows"]],
                totals={k: v for k, v in (report.get("totals") or {}).items() if k not in COST_KEYS and k != "gross_profit"})
