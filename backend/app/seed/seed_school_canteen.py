# backend/app/seed/seed_school_canteen.py
# SMART BIZNA RELEASE 5.0: the School Canteen / Tuck Shop business type. Safe to run again. The starter catalogue (27 products, no prices, no pictures) is loaded per school by the
# Owner / Smart Bizna Admin ("Load starter catalogue"), not here, because every school's catalogue is its own.
#   python -m app.seed.seed_school_canteen
from app.database import SessionLocal
from app.models.business import BusinessTypeMaster

CODE, NAME = "school_canteen", "School Canteen / Tuck Shop"

# Lukenya brand presets per outlet level (the phone app and admin console carry the same tokens, with the logos).
BRAND_PRESETS = {"SCHOOL": {"name": "Lukenya Schools", "primary": "#5B2A86", "logo": "lukenya-schools-logo.png"},
                 "UNIVERSITY": {"name": "Lukenya University", "primary": "#1F7A3E", "logo": "lukenya-university-logo.png"}}


def run():
    db = SessionLocal()
    try:
        row = db.query(BusinessTypeMaster).filter_by(code=CODE).first()
        if not row:
            top = max([r.sort_order or 0 for r in db.query(BusinessTypeMaster).all()] or [0])
            db.add(BusinessTypeMaster(code=CODE, display_name=NAME, is_active=True, sort_order=top + 1))
            print(f"added business type {CODE}")
        else:
            print(f"business type {CODE} already there")
        db.commit()
    finally:
        db.close()


if __name__ == "__main__":
    run()
