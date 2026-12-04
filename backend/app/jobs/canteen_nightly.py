# backend/app/jobs/canteen_nightly.py
# Run hourly (or at least nightly):   python -m app.jobs.canteen_nightly
# Releases pre-orders nobody collected, expires old loyalty points, writes the Owner's low-stock / expiry notices, delivers pending WhatsApp and e-mail rows, applies the one-year retention
# (with a "balance brought forward" row per wallet) and checks every wallet against its ledger. Safe to run as often as wanted.
from app.database import SessionLocal
from app.services import canteen_jobs

if __name__ == "__main__":
    db = SessionLocal()
    try:
        r = canteen_jobs.run_all(db)
        print(f"canteen: {r['businesses']} schools, {r['released']} pre-orders released, {r['points_expired']} points expired, {r['alerts']} notices, delivered {r['delivered']}, wallet mismatches: {r['wallet_mismatches']}")
        if r["wallet_mismatches"]:
            raise SystemExit(2)
    finally:
        db.close()
