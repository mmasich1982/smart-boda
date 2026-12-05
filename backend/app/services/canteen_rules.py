# backend/app/services/canteen_rules.py
# SMART BIZNA RELEASE 5.0 (School Canteen): the pure money / stock / loyalty rules. NO database, so they are tested on their own and the sales, wallet and report code all agree.
# All money in whole cents (int); quantities as Decimal with 3 places.
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from math import ceil

EAT = timezone(timedelta(hours=3))
Q3 = Decimal("0.001")


def cents(v) -> int:
    return int((Decimal(str(v or 0)) * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def money(c: int) -> float:
    return c / 100.0


def qty(v) -> Decimal:
    return Decimal(str(v or 0)).quantize(Q3, rounding=ROUND_HALF_UP)


# ------------------------------------------------------------------------------------------------- wallet
class WalletError(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code, self.message = code, message


def wallet_apply(balance_c: int, held_c: int, kind: str, amount_c: int):
    """(new_balance_c, new_held_c) after one wallet movement; raises WalletError when it would overspend.
    TOPUP/OPENING/REFUND-in add or take whole amounts; SPEND needs (balance - held) >= amount; HOLD needs the same and raises held; RELEASE lowers held (money stays in the wallet);
    a pre-order COLLECT is a SPEND taken from the held part (use spend_from_hold)."""
    if amount_c < 0:
        raise WalletError("BAD_AMOUNT", "The amount must be above zero.")
    free = balance_c - held_c
    if kind in ("TOPUP", "OPENING"):
        return balance_c + amount_c, held_c
    if kind in ("SPEND", "REFUND"):
        if amount_c > free:
            raise WalletError("INSUFFICIENT_WALLET", "The wallet balance is not enough.")
        return balance_c - amount_c, held_c
    if kind == "HOLD":
        if amount_c > free:
            raise WalletError("INSUFFICIENT_WALLET", "The wallet balance is not enough to hold for this pre-order.")
        return balance_c, held_c + amount_c
    if kind == "RELEASE":
        return balance_c, max(0, held_c - amount_c)
    if kind == "SPEND_HELD":
        if amount_c > held_c:
            raise WalletError("HOLD_MISSING", "The held amount is not there.")
        return balance_c - amount_c, held_c - amount_c
    raise WalletError("BAD_KIND", "Unknown wallet movement.")


def needs_topup_approval(amount_c: int, limit_ksh) -> bool:
    """A top-up above the Owner's limit waits for approval. A limit of 0 (or none) switches the rule off."""
    lim = cents(limit_ksh)
    return lim > 0 and amount_c > lim


def crossed_low_balance(before_c: int, after_c: int, alert_ksh) -> bool:
    """True once, when a spend takes the wallet from at/above the alert level to below it (so the parent is not alerted on every purchase)."""
    a = cents(alert_ksh)
    return a > 0 and before_c >= a and after_c < a


def check_sale_limits(total_c: int, spent_today_c: int, per_txn_limit, daily_limit, student_blocked_items, blocked_categories, lines):
    """Raise WalletError for a blocked item, the per-purchase limit or the daily limit. lines: [{item_id, category_id, name}]."""
    bi = {str(x) for x in (student_blocked_items or [])}
    bc = {str(x) for x in (blocked_categories or [])}
    for ln in lines:
        if str(ln["item_id"]) in bi or (ln.get("category_id") and str(ln["category_id"]) in bc):
            raise WalletError("ITEM_BLOCKED", f"{ln.get('name') or 'This item'} is blocked for this student by the school.")
    pt, dl = cents(per_txn_limit), cents(daily_limit)
    if pt and total_c > pt:
        raise WalletError("TXN_LIMIT", "This purchase is above the limit the school set for one purchase.")
    if dl and spent_today_c + total_c > dl:
        raise WalletError("DAILY_LIMIT", "This would take the student above the daily limit the school set.")


# ------------------------------------------------------------------------------------------------- loyalty
def points_earned(total_c: int, ksh_per_point) -> int:
    per = cents(ksh_per_point)
    return total_c // per if per > 0 else 0


def points_value_c(points: int, point_value_ksh) -> int:
    return int(points) * cents(point_value_ksh)


def max_redeemable(points: int, point_value_ksh, total_c: int) -> int:
    """Points that can be used on a bill: never more than the points held, never more than the bill."""
    v = cents(point_value_ksh)
    return min(int(points), total_c // v) if v > 0 else 0


def expire_at(earned_at: datetime, months: int) -> datetime:
    y, m = divmod(earned_at.month - 1 + months, 12)
    year, month = earned_at.year + y, m + 1
    day = min(earned_at.day, [31, 29 if year % 4 == 0 and (year % 100 or year % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1])
    return earned_at.replace(year=year, month=month, day=day)


def redeem_fifo(earn_rows, points: int):
    """earn_rows: [{id, remaining, expires_at}] -> [(id, take)] oldest expiry first. Raises WalletError if not enough points."""
    left, out = points, []
    for r in sorted(earn_rows, key=lambda r: (r["expires_at"], str(r["id"]))):
        if left <= 0:
            break
        t = min(left, int(r["remaining"]))
        if t > 0:
            out.append((r["id"], t))
            left -= t
    if left > 0:
        raise WalletError("NOT_ENOUGH_POINTS", "Not enough loyalty points.")
    return out


# ------------------------------------------------------------------------------------------------- stock
def avg_cost_after_receive(old_qty, old_avg, in_qty, in_cost):
    """Moving average cost. A negative or zero old quantity does not drag the average (it is replaced by the new cost)."""
    oq, ia = max(Decimal(str(old_qty)), Decimal(0)), Decimal(str(in_qty))
    if ia <= 0:
        return Decimal(str(old_avg))
    total = oq * Decimal(str(old_avg)) + ia * Decimal(str(in_cost))
    return (total / (oq + ia)).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)


def cogs_cents(qty_sold, avg_cost) -> int:
    return int((Decimal(str(qty_sold)) * Decimal(str(avg_cost)) * 100).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def is_expired(expiry: date, today: date) -> bool:
    """One expiry date per item: from the day AFTER that date the item cannot be sold."""
    return bool(expiry) and today > expiry


def expiring_soon(expiry: date, today: date, days=14) -> bool:
    return bool(expiry) and today <= expiry <= today + timedelta(days=days)


def needs_reorder(qty_now, reorder_level) -> bool:
    return Decimal(str(reorder_level or 0)) > 0 and Decimal(str(qty_now)) <= Decimal(str(reorder_level))


def stock_state(qty_now, reorder_level) -> str:
    """RELEASE 5.5, the friendly notice on a sales-screen item card (the phone has the same rule in utils/canteenRules.js stockState):
    UNKNOWN (no quantity known) | OUT (none left) | CRITICAL (at or below the reorder level AND half of it or 2 or fewer) | LOW (at or below the reorder level) |
    NEAR (within a quarter, or one unit, above the reorder level: running down) | OK. An item with no reorder level is only ever OUT or OK."""
    if qty_now is None:
        return "UNKNOWN"
    q, lvl = Decimal(str(qty_now)), Decimal(str(reorder_level or 0))
    if q <= 0:
        return "OUT"
    if lvl <= 0:
        return "OK"
    if q <= lvl:
        return "CRITICAL" if (q <= lvl / 2 or q <= 2) else "LOW"
    if q <= max(lvl * Decimal("1.25"), lvl + 1):
        return "NEAR"
    return "OK"


def suggest_order_qty(qty_now, reorder_level, reorder_qty):
    """The item's reorder quantity (as the scope says), at least enough to get back above the level."""
    rq = Decimal(str(reorder_qty or 0))
    gap = Decimal(str(reorder_level or 0)) - Decimal(str(qty_now))
    if rq <= 0:
        return max(gap, Decimal(0)).quantize(Q3)
    return (rq * max(Decimal(1), Decimal(ceil(gap / rq)) if gap > 0 else Decimal(1))).quantize(Q3)


def count_variance(system_qty, counted_qty):
    return qty(counted_qty) - qty(system_qty)


# ------------------------------------------------------------------------------------------------- grid
def audience_ok(audience: str, level: str) -> bool:
    return audience == "BOTH" or audience == level


def build_grid(items, sold_30d, pinned_ids, size=11):
    """items: [{id, name, ...}] already filtered; sold_30d: {item_id: qty}. Pinned first (in the order pinned), then best sellers, then by name.
    Returns up to `size` items; the 12th tile (More Options) is added by the caller."""
    pinned = [str(p) for p in pinned_ids]
    pin_rank = {p: i for i, p in enumerate(pinned)}
    def key(it):
        i = str(it["id"])
        return (0, pin_rank[i], 0, "") if i in pin_rank else (1, 0, -float(sold_30d.get(i, 0)), it["name"].lower())
    return sorted(items, key=key)[:size]


def page_of(rows, page, page_size=11):
    pages = max(1, ceil(len(rows) / page_size))
    page = min(max(1, int(page or 1)), pages)
    return rows[(page - 1) * page_size: page * page_size], page, pages


def eat_day(dt: datetime) -> date:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(EAT).date()


def receipt_text(prefix: str, n: int) -> str:
    return f"{prefix}-{n:06d}"
