# backend/app/routers/catalogue.py
# SMART BIZNA RELEASE 5.5: the shared catalogue.
#   GET  /catalogue/pictures/{fingerprint}.webp     PUBLIC. One 320 x 320 WebP. The address contains the picture's fingerprint, so it never changes for the same picture and is cached for a year.
#                                                   A product photo is not private; this is what lets a browser <img> and the phone app show a picture without a sign-in header.
#   /admin/catalogue/...                            the Smart Bizna Administrator (console and Admin app): products, one picture each, coverage, bulk zip, starter products, 5.0 picture conversion.
# Errors are CanteenError (code + message) and are turned into JSON by the handler main.py already registers.
import base64
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.auth import require_admin
from app.database import get_db
from app.services import canteen_core as K, catalogue as CAT

public_router = APIRouter(tags=["catalogue-public"])
admin_router = APIRouter(prefix="/admin/catalogue", tags=["catalogue-admin"])


class PictureBody(BaseModel):
    data_base64: str


class ZipBody(BaseModel):
    zip_base64: str


def _raw(b64: str) -> bytes:
    try:
        return base64.b64decode(b64.split(",")[-1], validate=False)
    except Exception:
        raise K.CanteenError("IMAGE_UNREADABLE", "The picture could not be read.", 422)


def _actor(admin) -> K.Actor:
    return K.Actor("ADMIN", getattr(admin, "id", None), getattr(admin, "name", None) or getattr(admin, "email", None) or "Administrator")


@public_router.get("/catalogue/pictures/{fingerprint}.webp")
def picture(fingerprint: str, db: Session = Depends(get_db)):
    b = CAT.picture_bytes(db, fingerprint.lower())
    if not b:
        raise HTTPException(404, "No picture")
    return Response(b, media_type="image/webp", headers={"Cache-Control": "public, max-age=31536000, immutable", "ETag": f'"{fingerprint.lower()[:32]}"'})


@admin_router.get("/items")
def items(q: Optional[str] = None, category: Optional[str] = None, has_picture: Optional[bool] = None, page: int = 1, page_size: int = 50, admin=Depends(require_admin), db: Session = Depends(get_db)):
    return CAT.list_catalogue(db, q, category, has_picture, page, page_size)


@admin_router.get("/coverage")
def coverage(admin=Depends(require_admin), db: Session = Depends(get_db)):
    return CAT.coverage(db)


@admin_router.post("/items")
def item_add(body: dict, admin=Depends(require_admin), db: Session = Depends(get_db)):
    return CAT.save_catalogue_item(db, body, _actor(admin))


@admin_router.patch("/items/{item_id}")
def item_patch(item_id: str, body: dict, admin=Depends(require_admin), db: Session = Depends(get_db)):
    return CAT.save_catalogue_item(db, body, _actor(admin), item_id)


@admin_router.post("/items/{item_id}/picture")
def picture_set(item_id: str, body: PictureBody, admin=Depends(require_admin), db: Session = Depends(get_db)):
    return CAT.set_catalogue_picture(db, item_id, _raw(body.data_base64), _actor(admin))


@admin_router.delete("/items/{item_id}/picture")
def picture_del(item_id: str, admin=Depends(require_admin), db: Session = Depends(get_db)):
    return CAT.remove_catalogue_picture(db, item_id, _actor(admin))


@admin_router.post("/bulk-zip")
def bulk(body: ZipBody, admin=Depends(require_admin), db: Session = Depends(get_db)):
    return CAT.bulk_zip(db, _raw(body.zip_base64), _actor(admin))


@admin_router.post("/seed-starter")
def seed(admin=Depends(require_admin), db: Session = Depends(get_db)):
    out = CAT.seed_starter(db)
    out["linked"] = CAT.link_all_by_name(db)
    return out


@admin_router.post("/convert-legacy")
def convert(limit: int = Query(200, ge=1, le=1000), admin=Depends(require_admin), db: Session = Depends(get_db)):
    return CAT.convert_legacy(db, None, limit)


# ------------------------------------------------------------------------------------------------- upgrade status and the optional job address
internal_router = APIRouter(tags=["internal"])


@admin_router.get("/upgrade-status")
def upgrade_status(admin=Depends(require_admin), db: Session = Depends(get_db)):
    """What the start-up upgrade did (schema_release_log). A step with ok=false says what failed; the app still runs."""
    from app.services import schema_upgrade as U
    return {"steps": U.status(db)}


@internal_router.post("/internal/canteen/run-due")
def run_due(x_jobs_token: Optional[str] = Header(None), db: Session = Depends(get_db)):
    """Runs every canteen job that is due (pre-order release, loyalty expiry, notices, retention). Off unless CANTEEN_JOBS_TOKEN is set; a free scheduled task or an uptime pinger can call it hourly."""
    import hmac
    import os
    token = os.getenv("CANTEEN_JOBS_TOKEN", "")
    if not token or not x_jobs_token or not hmac.compare_digest(token, x_jobs_token):
        raise HTTPException(404, "Not found")
    from app.services import canteen_jobs as J
    return J.run_all(db)
