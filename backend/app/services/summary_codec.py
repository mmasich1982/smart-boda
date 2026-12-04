# backend/app/services/summary_codec.py
# SMART BIZNA COMPACT DAILY SUMMARY. The breakdowns of a business-day row (payment methods, cost lines, each person's figures) used to be stored as JSON with every key and every
# name repeated on every row of every day. They are now packed in a small binary field (business_daily_summary.detail_bin): whole cents as variable-length integers, the payment
# method as a bit, a cost label as a one-byte code when it is a common one (else the text), a person as the 16 bytes of the user id. NO names are stored: a person's name and role are
# read from the business's own team list when a row is read (a person can only be deleted before they ever set up, so no summary row can point to a deleted person).
# Layout (version 1):  0x01 | method mask (1 byte: CASH=1 MPESA=2 CARD=4 LIPA_LATER=8 WALLET=16, release 5.0) then per set bit: count, cents | cost lines: n, then per line: label code (0 = text follows:
# length, UTF-8) , cents | people: n, then per person: 16-byte user id, income, sales_count, purchases, expenses, purchases_count, expenses_count   (every number a varint).
# Plain functions on bytes: no database.
import uuid

VERSION = 1
METHODS = ("CASH", "MPESA", "CARD", "LIPA_LATER", "WALLET")      # RELEASE 5.0: WALLET appended as bit 16 (append only: rows written by 4.5 decode unchanged)
# Common cost labels as one-byte codes. APPEND ONLY: never reorder or remove (stored rows refer to the position + 1).
COMMON_LABELS = ("Household", "Electricity", "Water", "City Council", "Hospital", "Rent", "Shop Rent", "Security", "Transport", "Transport & Deliveries", "Airtime & Data",
                 "Airtime & Internet", "Salaries", "Others", "Other", "Packaging", "Cleaning & Supplies", "Business Licence", "Refrigeration Repairs", "Repairs", "Stock", "Wages",
                 "Fuel", "Internet", "Loan Repayment", "Taxes", "Insurance", "Marketing", "Maintenance", "Stationery", "Delivery", "Licence")
_CODE = {l: i + 1 for i, l in enumerate(COMMON_LABELS)}               # exact text only, so a label always comes back exactly as it was typed


def _cents(v) -> int:
    return int(round(float(v or 0) * 100))


def _put(buf: bytearray, n: int):
    n = int(n)
    assert n >= 0
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            buf.append(b | 0x80)
        else:
            buf.append(b)
            return


def _get(data: bytes, i: int):
    n = shift = 0
    while True:
        b = data[i]
        i += 1
        n |= (b & 0x7F) << shift
        if not b & 0x80:
            return n, i
        shift += 7


def encode(by_payment_method=(), cost_breakdown=(), by_person=()) -> bytes:
    """The three breakdowns of a row as bytes. Amounts are in KSh (floats), stored as whole cents."""
    buf = bytearray([VERSION])
    present = {m["method"]: m for m in by_payment_method if m.get("method") in METHODS}
    mask = sum(1 << i for i, m in enumerate(METHODS) if m in present)
    buf.append(mask)
    for i, m in enumerate(METHODS):
        if m in present:
            _put(buf, int(present[m].get("count") or 0)); _put(buf, _cents(present[m].get("amount")))
    _put(buf, len(cost_breakdown))
    for c in cost_breakdown:
        label = " ".join(str(c.get("label") or "").split()) or "Other"
        code = _CODE.get(label, 0)
        _put(buf, code)
        if not code:
            raw = label.encode("utf-8")[:120]
            _put(buf, len(raw)); buf.extend(raw)
        _put(buf, _cents(c.get("amount")))
    _put(buf, len(by_person))
    for p in by_person:
        buf.extend(uuid.UUID(str(p["user_id"])).bytes)
        _put(buf, _cents(p.get("income")))
        _put(buf, int(p.get("sales_count") or 0))
        _put(buf, _cents(p.get("purchases"))); _put(buf, _cents(p.get("expenses")))
        _put(buf, int(p.get("purchases_count") or 0)); _put(buf, int(p.get("expenses_count") or 0))
    return bytes(buf)


def decode(blob) -> dict:
    """{by_payment_method, cost_breakdown, by_person} as before, except a person carries no full_name / role (see attach_people)."""
    data, out = bytes(blob or b""), {"by_payment_method": [], "cost_breakdown": [], "by_person": []}
    if not data:
        return out
    if data[0] != VERSION:
        raise ValueError(f"unknown summary format {data[0]}")
    mask, i = data[1], 2
    for k, m in enumerate(METHODS):
        if mask & (1 << k):
            n, i = _get(data, i); c, i = _get(data, i)
            out["by_payment_method"].append({"method": m, "count": n, "amount": c / 100})
    n, i = _get(data, i)
    for _ in range(n):
        code, i = _get(data, i)
        if code:
            label = COMMON_LABELS[code - 1]
        else:
            ln, i = _get(data, i); label = data[i:i + ln].decode("utf-8"); i += ln
        c, i = _get(data, i)
        out["cost_breakdown"].append({"label": label, "amount": c / 100})
    n, i = _get(data, i)
    for _ in range(n):
        uid = str(uuid.UUID(bytes=data[i:i + 16])); i += 16
        income, i = _get(data, i); sales, i = _get(data, i); pu, i = _get(data, i); ex, i = _get(data, i); pc, i = _get(data, i); ec, i = _get(data, i)
        out["by_person"].append({"user_id": uid, "income": income / 100, "sales_count": sales, "purchases": pu / 100, "expenses": ex / 100, "purchases_count": pc, "expenses_count": ec})
    return out


def attach_people(by_person, users) -> list:
    """Put each person's name and role back from the business's team list: users = [{id, full_name, role}]. Someone not in the list is shown as 'Team member'."""
    names = {str(u["id"]): u for u in (users or [])}
    return [dict(p, full_name=(names.get(str(p["user_id"])) or {}).get("full_name") or "Team member", role=(names.get(str(p["user_id"])) or {}).get("role") or "SALES_PERSON") for p in by_person]


def pack_legacy(detail: dict) -> bytes:
    """The packed bytes of a legacy JSON detail, or ValueError if they would not decode back to the same figures."""
    d = detail or {}
    blob = encode(d.get("by_payment_method", []), d.get("cost_breakdown", []), d.get("by_person", []))
    back = decode(blob)
    cents = lambda v: int(round(float(v or 0) * 100))  # noqa: E731
    same = (sorted((m["method"], int(m["count"]), cents(m["amount"])) for m in d.get("by_payment_method", [])) == sorted((m["method"], m["count"], cents(m["amount"])) for m in back["by_payment_method"])
            and sorted((" ".join(str(c["label"]).split()) or "Other", cents(c["amount"])) for c in d.get("cost_breakdown", [])) == sorted((c["label"], cents(c["amount"])) for c in back["cost_breakdown"])
            and sorted((str(p["user_id"]), cents(p.get("income")), int(p.get("sales_count") or 0), cents(p.get("purchases")), cents(p.get("expenses"))) for p in d.get("by_person", []))
            == sorted((p["user_id"], cents(p["income"]), p["sales_count"], cents(p["purchases"]), cents(p["expenses"])) for p in back["by_person"]))
    if not same:
        raise ValueError("does not decode back to the same figures")
    return blob
