# backend/app/jobs/compact_business_summaries.py
# RELEASE 4.5. Packs the daily summaries written BEFORE the compact design (their breakdowns are JSON in `detail`) into the compact binary field `detail_bin`, about 6 times smaller,
# and empties the JSON. New rows are written compact by the nightly job, so this is only for the history already stored. Resumable and safe to run more than once: it only touches rows
# that are not packed yet, in batches, and checks each row decodes back to the same figures before changing it (a row that does not is left as it is and reported).
#   python -m app.jobs.compact_business_summaries              pack everything not packed yet
#   python -m app.jobs.compact_business_summaries --dry-run    count what it would pack, change nothing
#   python -m app.jobs.compact_business_summaries --batch 500  rows per commit (default 1000)
#   python -m app.jobs.compact_business_summaries --unpack     the reverse (back to JSON), only needed to go back to the code of release 4.4 or earlier
# Space freed by the packed rows is reused by the table by itself as the database cleans up; to give it back to the disk at once, run VACUUM FULL business_daily_summary in a quiet hour.
import sys

from sqlalchemy import func

from app.database import SessionLocal
from app.models.business import BusinessUser
from app.models.business_daily import BusinessDailySummary as S
from app.services import summary_codec as sc


pack = sc.pack_legacy                                                   # the verified packing lives in services/summary_codec.py (plain functions, tested without a database)


def run(batch: int = 1000, dry: bool = False, unpack: bool = False) -> dict:
    db = SessionLocal()
    done = skipped = 0
    try:
        todo = (S.detail_bin.isnot(None)) if unpack else (S.detail_bin.is_(None) & S.detail.isnot(None))
        total = db.query(func.count()).select_from(S).filter(todo).scalar()
        if dry:
            return {"to_do": total, "done": 0, "skipped": 0}
        bad = set()
        while True:
            q = db.query(S).filter(todo)
            for k in bad:
                q = q.filter((S.business_id != k[0]) | (S.day != k[1]))
            rows = q.order_by(S.business_id, S.day).limit(batch).all()
            if not rows:
                break
            teams = {}
            for r in rows:
                try:
                    if unpack:
                        team = teams.setdefault(r.business_id, [{"id": u.id, "full_name": u.full_name, "role": u.role} for u in db.query(BusinessUser).filter_by(business_id=r.business_id).all()])
                        d = sc.decode(r.detail_bin); d["by_person"] = sc.attach_people(d["by_person"], team)
                        r.detail, r.detail_bin = d, None
                    else:
                        r.detail_bin, r.detail = pack(r.detail), None
                    done += 1
                except Exception as e:                                           # noqa: BLE001
                    skipped += 1; bad.add((r.business_id, r.day)); print(f"  left as it is: {r.business_id} {r.day}: {e}")
            db.commit()
            print(f"  {done} rows {'unpacked' if unpack else 'packed'} so far")
        return {"to_do": total, "done": done, "skipped": skipped}
    finally:
        db.close()


if __name__ == "__main__":
    a = sys.argv[1:]
    r = run(int(a[a.index("--batch") + 1]) if "--batch" in a else 1000, "--dry-run" in a, "--unpack" in a)
    print(r)
