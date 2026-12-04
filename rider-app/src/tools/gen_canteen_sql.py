# tools/gen_canteen_sql.py - writes database/smart_bizna/010_school_canteen.sql from backend/app/models/canteen.py so the script and the models can never disagree.
import os, sys, warnings
warnings.filterwarnings("ignore")
os.environ.setdefault("JWT_SECRET_KEY", "x"); os.environ.setdefault("DATABASE_URL", "postgresql://u:p@localhost:5432/d")
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(root, "backend"))
from app.models import business, business_ops, canteen  # noqa
from app.database import Base
from sqlalchemy.schema import CreateTable, CreateIndex
from sqlalchemy.dialects import postgresql
d = postgresql.dialect()
names = [n for n in canteen.__dict__.values() if isinstance(n, type) and issubclass(n, Base) and n is not Base]
tables = sorted({c.__table__ for c in names}, key=lambda t: t.name)
done, ordered = set(), []
def visit(t):
    if t.name in done or not t.name.startswith("canteen_"): return
    done.add(t.name)
    for fk in t.foreign_keys: visit(fk.column.table)
    ordered.append(t)
for t in tables: visit(t)
out = ["-- database/smart_bizna/010_school_canteen.sql",
       "-- SMART BIZNA RELEASE 5.0: School Canteen / Tuck Shop tables. Generated from backend/app/models/canteen.py (tools/gen_canteen_sql.py). Safe to run twice.",
       "-- Needs: business, business_user, business_sale (earlier releases). Rollback: 010_school_canteen_rollback.sql", "BEGIN;", ""]
for t in ordered:
    out.append(str(CreateTable(t, if_not_exists=True).compile(dialect=d)).strip() + ";")
    for ix in sorted(t.indexes, key=lambda i: i.name):
        out.append(str(CreateIndex(ix, if_not_exists=True).compile(dialect=d)).strip() + ";")
    out.append("")
out += ["-- the business type for a school canteen",
        "INSERT INTO business_type_master (code, display_name, is_active, sort_order) SELECT 'school_canteen', 'School Canteen / Tuck Shop', TRUE, 90 WHERE NOT EXISTS (SELECT 1 FROM business_type_master WHERE code = 'school_canteen');",
        "", "COMMIT;", ""]
open(os.path.join(root, "database/smart_bizna/010_school_canteen.sql"), "w").write("\n".join(out))
rb = ["-- database/smart_bizna/010_school_canteen_rollback.sql: removes the canteen tables (DATA LOSS: take a backup first).", "BEGIN;"]
rb += [f"DROP TABLE IF EXISTS {t.name} CASCADE;" for t in reversed(ordered)]
rb += ["DELETE FROM business_type_master WHERE code = 'school_canteen' AND NOT EXISTS (SELECT 1 FROM business WHERE business_type_code = 'school_canteen');", "COMMIT;", ""]
open(os.path.join(root, "database/smart_bizna/010_school_canteen_rollback.sql"), "w").write("\n".join(rb))
print(len(ordered), "tables")
