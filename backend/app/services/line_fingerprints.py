# backend/app/services/line_fingerprints.py
# SMART BIZNA RE-SEND GUARD, as compact fingerprints (replaces the business_record_tombstone table).
# Every night the server counts a day's lines into the day's summary and DELETES the lines. A phone that never got the server's reply sends the same line again later; with no
# record of it the server would count it twice. So the id of each line deleted at consolidation is remembered for FINGERPRINT_DAYS (7) days, NOT as a row per line in a table, but as an
# 8-byte fingerprint (a 64-bit hash of the client id) inside ONE binary field of the business's own row (business.recent_line_fingerprints):
#     about 8 bytes a line (a tombstone row was about 200 bytes with its indexes), no extra table, no index, nothing to delete line by line.
# Layout of the field: blocks of   day (uint16, days since 2020-01-01, the night the lines were deleted) | count (uint16) | count x 8-byte fingerprints.
# Plain functions on bytes: no database, so they are easy to test. A false match needs two different ids with the same 64-bit fingerprint: about 1 in 10^17 per line.
import hashlib
import struct
from datetime import date

FINGERPRINT_DAYS = 7
_EPOCH = date(2020, 1, 1)
_MAX_BLOCK = 0xFFFF


def day_number(day: date) -> int:
    return (day - _EPOCH).days


def fingerprint(client_id) -> bytes:
    return hashlib.blake2b(str(client_id).encode("utf-8"), digest_size=8).digest()


def decode(blob) -> dict:
    """{day_number: [fingerprint bytes, ...]}"""
    out, i, blob = {}, 0, bytes(blob or b"")
    while i + 4 <= len(blob):
        d, n = struct.unpack_from(">HH", blob, i)
        i += 4
        out.setdefault(d, []).extend(blob[i + 8 * k: i + 8 * (k + 1)] for k in range(n))
        i += 8 * n
    return out


def encode(blocks: dict) -> bytes:
    parts = []
    for d in sorted(blocks):
        fps = blocks[d]
        for s in range(0, len(fps), _MAX_BLOCK):
            chunk = fps[s:s + _MAX_BLOCK]
            parts.append(struct.pack(">HH", d, len(chunk)) + b"".join(chunk))
    return b"".join(parts)


def trim(blob, today: date, keep_days: int = FINGERPRINT_DAYS) -> bytes:
    """Drop the fingerprints remembered for more than keep_days."""
    t = day_number(today)
    return encode({d: v for d, v in decode(blob).items() if t - d <= keep_days})


def add(blob, today: date, client_ids, keep_days: int = FINGERPRINT_DAYS) -> bytes:
    """Remember `client_ids` as deleted tonight, and forget what is older than keep_days. Returns the new field (b'' when nothing is left)."""
    blocks = decode(trim(blob, today, keep_days))
    mine = blocks.setdefault(day_number(today), [])
    have = set(mine)
    for cid in client_ids:
        fp = fingerprint(cid)
        if fp not in have:
            mine.append(fp)
            have.add(fp)
    return encode({d: v for d, v in blocks.items() if v})


def contains(blob, client_id) -> bool:
    """Was this client id remembered? A byte search over the field (no decoding), fast even for a very busy business."""
    return bool(blob) and bytes(blob).find(fingerprint(client_id)) >= 0
