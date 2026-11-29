# backend/app/jobs/preview_retention.py
# READ ONLY. Shows what the nightly job would delete under the one-year rule, per business, WITHOUT deleting anything. Run it before the first night after deploying release 4.4:
#   python -m app.jobs.preview_retention
from app.database import SessionLocal
from app.models.business import Business
from app.services.business_daily_service import preview_retention

if __name__ == "__main__":
    db = SessionLocal()
    try:
        r = preview_retention(db)
        names = {str(b.id): b.business_name for b in db.query(Business).all()}
        print(f"Today {r['today']}: the nightly job keeps data from {r['keeps_from']} onward and would delete:")
        tot = {"summaries": 0, "lipa_customers": 0, "lipa_suppliers": 0, "old_lines": 0}
        for bid, v in sorted(r["businesses"].items(), key=lambda kv: names.get(kv[0], "")):
            print(f"  {names.get(bid, bid)}: {v['summaries']} summaries, {v['old_lines']} old lines, "
                  f"{v['lipa_customers']} customer Lipa Later record(s) (KSh {v['lipa_customers_ksh']:,.0f}), {v['lipa_suppliers']} supplier record(s) (KSh {v['lipa_suppliers_ksh']:,.0f})")
            for k in tot:
                tot[k] += v[k]
        print(f"TOTAL: {tot['summaries']} summaries, {tot['old_lines']} old lines, {tot['lipa_customers']} customer and {tot['lipa_suppliers']} supplier Lipa Later records. Nothing was deleted.")
    finally:
        db.close()
