# backend/app/routers/canteen_parent.py
# SMART BIZNA RELEASE 5.0: the PARENT API (/parent/v1, versioned, VIEW ONLY) and the STUDENT API (/student/v1).
# The Parent app uses it now; the Mizizi integration will use the SAME endpoints later (an integration client sends X-Integration-Key + X-Guardian-Ref). Nothing here calls Mizizi.
# A parent sees only the children linked to them. Limits and blocked items are shown read-only: only the school and the Smart Bizna Admin change them.
import hashlib
import hmac
from datetime import date
from typing import List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import canteen as M
from app.services import canteen_core as K, canteen_catalog as C, canteen_sales as CS, canteen_parent as P, canteen_rules as R

parent_router = APIRouter(prefix="/parent/v1", tags=["Parent API v1 (view only)"])
student_router = APIRouter(prefix="/student/v1", tags=["Student API v1"])


class PinBody(BaseModel):
    mobile_number: str
    pin: str


class QueryBody(BaseModel):
    student_id: str
    ref_type: str
    ref_id: str
    message: str


class Line(BaseModel):
    item_id: str
    qty: float = Field(gt=0)


class StudentPreorderBody(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    outlet_id: str
    pickup_day: date
    lines: List[Line]


def _bearer(authorization: Optional[str]) -> str:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise K.CanteenError("BAD_TOKEN", "Please sign in.", 401)
    return authorization.split(" ", 1)[1].strip()


def integration_ok(db: Session, key: str) -> Optional[M.CanteenIntegrationClient]:
    """An outside system (Mizizi) is accepted only when the Smart Bizna Admin created and ACTIVATED a client for it. None exist until an integration is agreed."""
    h = hashlib.sha256(key.encode()).hexdigest()
    for c in db.query(M.CanteenIntegrationClient).filter_by(active=True).all():
        if hmac.compare_digest(c.key_hash, h):
            return c
    return None


def guardian(authorization: Optional[str] = Header(None), x_integration_key: Optional[str] = Header(None), x_guardian_ref: Optional[str] = Header(None), db: Session = Depends(get_db)) -> M.CanteenGuardian:
    if x_integration_key:
        client = integration_ok(db, x_integration_key)
        if not client or "parent:read" not in (client.scopes or []):
            raise K.CanteenError("BAD_KEY", "Integration key not accepted.", 401)
        link = db.query(M.CanteenGuardianLink).filter_by(external_ref=x_guardian_ref, status="active").first() if x_guardian_ref else None
        g = db.query(M.CanteenGuardian).filter_by(id=link.guardian_id, status="active").first() if link else None
        if not g or (client.business_ids and str(link.business_id) not in [str(b) for b in client.business_ids]):
            raise K.CanteenError("NOT_FOUND", "Parent not found.", 404)
        return g
    return P.guardian_of(db, P.read_token(_bearer(authorization), "parent"))


def student_user(authorization: Optional[str] = Header(None), db: Session = Depends(get_db)) -> M.CanteenStudent:
    return P.student_self(db, P.read_token(_bearer(authorization), "student"))


# ------------------------------------------------------------------------------------------------- parent
@parent_router.post("/auth/set-pin")
def p_set_pin(body: PinBody, db: Session = Depends(get_db)):
    return P.set_pin(db, "parent", body.mobile_number, body.pin)


@parent_router.post("/auth/login")
def p_login(body: PinBody, db: Session = Depends(get_db)):
    return P.login(db, "parent", body.mobile_number, body.pin)


@parent_router.get("/me")
def p_me(g: M.CanteenGuardian = Depends(guardian)):
    return {"id": str(g.id), "full_name": g.full_name, "mobile_number": g.mobile_number}


@parent_router.get("/children")
def p_children(g: M.CanteenGuardian = Depends(guardian), db: Session = Depends(get_db)):
    return P.children(db, g)


@parent_router.get("/children/{student_id}/summary")
def p_summary(student_id: str, g: M.CanteenGuardian = Depends(guardian), db: Session = Depends(get_db)):
    return P.child_card(db, P.child_of(db, g, student_id))


@parent_router.get("/children/{student_id}/purchases")
def p_purchases(student_id: str, frm: Optional[date] = Query(None, alias="from"), to: Optional[date] = None, page: int = 1, g: M.CanteenGuardian = Depends(guardian), db: Session = Depends(get_db)):
    return P.purchases(db, P.child_of(db, g, student_id), frm, to, page)


@parent_router.get("/children/{student_id}/wallet")
def p_wallet(student_id: str, frm: Optional[date] = Query(None, alias="from"), to: Optional[date] = None, page: int = 1, g: M.CanteenGuardian = Depends(guardian), db: Session = Depends(get_db)):
    return P.wallet_rows(db, P.child_of(db, g, student_id), frm, to, None, page)


@parent_router.get("/children/{student_id}/payments")
def p_payments(student_id: str, frm: Optional[date] = Query(None, alias="from"), to: Optional[date] = None, page: int = 1, g: M.CanteenGuardian = Depends(guardian), db: Session = Depends(get_db)):
    return P.payments(db, P.child_of(db, g, student_id), frm, to, page)


@parent_router.get("/children/{student_id}/preorders")
def p_preorders(student_id: str, g: M.CanteenGuardian = Depends(guardian), db: Session = Depends(get_db)):
    return P.preorders(db, P.child_of(db, g, student_id))


@parent_router.get("/children/{student_id}/menu")
def p_menu(student_id: str, outlet_id: Optional[str] = None, q: Optional[str] = None, category_id: Optional[str] = None, page: int = 1, g: M.CanteenGuardian = Depends(guardian), db: Session = Depends(get_db)):
    """View only: what the child's canteen sells and how much was there at the "as of" time. Parents do not order."""
    st = P.child_of(db, g, student_id)
    return P.menu(db, st.business_id, _outlet(db, st, outlet_id), q, category_id, page)


@parent_router.get("/children/{student_id}/loyalty")
def p_loyalty(student_id: str, g: M.CanteenGuardian = Depends(guardian), db: Session = Depends(get_db)):
    return P.loyalty(db, P.child_of(db, g, student_id))


@parent_router.get("/children/{student_id}/statement.pdf")
def p_statement(student_id: str, frm: Optional[date] = Query(None, alias="from"), to: Optional[date] = None, g: M.CanteenGuardian = Depends(guardian), db: Session = Depends(get_db)):
    st = P.child_of(db, g, student_id)
    return Response(P.statement_pdf(db, st, frm, to), media_type="application/pdf", headers={"Content-Disposition": f'inline; filename="wallet-statement-{st.admission_no}.pdf"'})


@parent_router.get("/alerts")
def p_alerts(page: int = 1, g: M.CanteenGuardian = Depends(guardian), db: Session = Depends(get_db)):
    return P.alerts(db, "GUARDIAN", g.id, page)


@parent_router.post("/alerts/{alert_id}/read")
def p_alert_read(alert_id: str, g: M.CanteenGuardian = Depends(guardian), db: Session = Depends(get_db)):
    P.mark_read(db, "GUARDIAN", g.id, alert_id)
    return {"ok": True}


@parent_router.post("/queries")
def p_query(body: QueryBody, g: M.CanteenGuardian = Depends(guardian), db: Session = Depends(get_db)):
    return P.raise_query(db, g, body.model_dump())


@parent_router.get("/queries")
def p_queries(g: M.CanteenGuardian = Depends(guardian), db: Session = Depends(get_db)):
    return P.my_queries(db, g)


# ------------------------------------------------------------------------------------------------- student
@student_router.post("/auth/set-pin")
def s_set_pin(body: PinBody, db: Session = Depends(get_db)):
    return P.set_pin(db, "student", body.mobile_number, body.pin)


@student_router.post("/auth/login")
def s_login(body: PinBody, db: Session = Depends(get_db)):
    return P.login(db, "student", body.mobile_number, body.pin)


@student_router.get("/me")
def s_me(st: M.CanteenStudent = Depends(student_user), db: Session = Depends(get_db)):
    return P.child_card(db, st)


def _outlet(db, st, outlet_id):
    o = db.query(M.CanteenOutlet).filter_by(id=outlet_id, business_id=st.business_id, active=True).first() if outlet_id else \
        db.query(M.CanteenOutlet).filter_by(business_id=st.business_id, active=True, level=st.level).order_by(M.CanteenOutlet.sort_order).first()
    if not o:
        raise K.CanteenError("OUTLET_NOT_FOUND", "Choose a canteen outlet of your school.", 404)
    return o


@student_router.get("/menu")
def s_menu(outlet_id: Optional[str] = None, q: Optional[str] = None, category_id: Optional[str] = None, page: int = 1, st: M.CanteenStudent = Depends(student_user), db: Session = Depends(get_db)):
    return P.menu(db, st.business_id, _outlet(db, st, outlet_id), q, category_id, page, image_base="/student/v1/images")


@student_router.get("/images/{item_id}/{size}.webp")
def s_image(item_id: str, size: int, outlet_id: Optional[str] = None, st: M.CanteenStudent = Depends(student_user), db: Session = Depends(get_db)):
    """The item picture for the student's own school (same fall-back order as the staff route). Only items of the student's school are served."""
    o = _outlet(db, st, outlet_id)
    b = C.image_bytes(db, st.business_id, item_id, size, o.level)
    if not b:
        raise HTTPException(404, "No picture")
    return Response(b, media_type="image/webp", headers={"Cache-Control": "private, max-age=3600"})


@student_router.get("/outlets")
def s_outlets(st: M.CanteenStudent = Depends(student_user), db: Session = Depends(get_db)):
    return [{"id": str(o.id), "name": o.name, "level": o.level} for o in db.query(M.CanteenOutlet).filter_by(business_id=st.business_id, active=True).order_by(M.CanteenOutlet.sort_order, M.CanteenOutlet.name).all()]


@student_router.post("/alerts/{alert_id}/read")
def s_alert_read(alert_id: str, st: M.CanteenStudent = Depends(student_user), db: Session = Depends(get_db)):
    P.mark_read(db, "STUDENT", st.id, alert_id)
    return {"ok": True}


@student_router.get("/purchases")
def s_purchases(page: int = 1, st: M.CanteenStudent = Depends(student_user), db: Session = Depends(get_db)):
    return P.purchases(db, st, None, None, page)


@student_router.get("/wallet")
def s_wallet(page: int = 1, st: M.CanteenStudent = Depends(student_user), db: Session = Depends(get_db)):
    return {"balance": float(st.wallet_balance), "held": float(st.held_amount), "txns": P.wallet_rows(db, st, None, None, None, page)}


@student_router.get("/preorders")
def s_preorders(st: M.CanteenStudent = Depends(student_user), db: Session = Depends(get_db)):
    return P.preorders(db, st)


@student_router.post("/preorders")
def s_preorder(body: StudentPreorderBody, st: M.CanteenStudent = Depends(student_user), db: Session = Depends(get_db)):
    o = _outlet(db, st, body.outlet_id)
    d = body.model_dump()
    d.update(student_id=st.id, ordered_by_name=st.full_name)
    return CS.create_preorder(db, st.business_id, None, d, K.Actor("STUDENT", st.id, st.full_name), source="STUDENT_APP")


@student_router.post("/preorders/{preorder_id}/cancel")
def s_preorder_cancel(preorder_id: str, st: M.CanteenStudent = Depends(student_user), db: Session = Depends(get_db)):
    po = db.query(M.CanteenPreorder).filter_by(id=preorder_id, student_id=st.id).first()
    if not po or not CS.release_preorder(db, po, K.Actor("STUDENT", st.id, st.full_name), "CANCELLED"):
        raise K.CanteenError("NOT_HELD", "This pre-order cannot be cancelled.")
    db.commit()
    return {"status": "cancelled"}


@student_router.get("/loyalty")
def s_loyalty(st: M.CanteenStudent = Depends(student_user), db: Session = Depends(get_db)):
    return P.loyalty(db, st)


@student_router.get("/alerts")
def s_alerts(page: int = 1, st: M.CanteenStudent = Depends(student_user), db: Session = Depends(get_db)):
    return P.alerts(db, "STUDENT", st.id, page)
