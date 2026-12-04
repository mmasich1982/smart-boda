# backend/app/services/canteen_notify.py
# SMART BIZNA RELEASE 5.0 (School Canteen): notifications go into the OUTBOX (canteen_outbox), one row per channel and person, and a job delivers them.
#   APP       always: shown in the Parent / Student app (a row the app reads; no push in the web PWA)
#   WHATSAPP  only when the school recorded the student's consent AND the parent opted in; sent by the provider named in WHATSAPP_PROVIDER ("sandbox" writes to the log and marks SENT)
#   EMAIL     supplier purchase orders, after the Owner previews and taps send (SMTP_* settings from the environment; no password is in the code)
#   MIZIZI    reserved for the future integration: disabled, rows are never created while MIZIZI_ENABLED is not "true"
# Plain words, no money detail beyond what the parent already sees in the app.
import logging
import os
import smtplib
from email.message import EmailMessage

from sqlalchemy.orm import Session

from app.models import canteen as M
from app.services import canteen_core as K

log = logging.getLogger(__name__)

TEMPLATES = ("TOPUP", "LOW_BALANCE", "PURCHASE", "PREORDER_HELD", "PREORDER_COLLECTED", "PREORDER_RELEASED", "LIMIT_BLOCK", "OPENING_BALANCE", "TOPUP_APPROVAL", "PO_EMAIL", "QUERY_ANSWER")


def _ksh(c) -> str:
    return f"KSh {float(c):,.2f}"


def whatsapp_allowed(student: M.CanteenStudent, link: M.CanteenGuardianLink) -> bool:
    """Nothing goes over WhatsApp unless the school recorded consent for the student AND the parent opted in."""
    return bool(student.whatsapp_consent and link.whatsapp_opt_in and link.status == "active")


def enqueue(db: Session, business_id, channel, recipient_type, recipient_id, template, title, body, address=None, payload=None, dedupe_key=None):
    if channel == "MIZIZI" and os.getenv("MIZIZI_ENABLED", "false").lower() != "true":
        return None
    if dedupe_key and db.query(M.CanteenOutbox.id).filter_by(business_id=business_id, channel=channel, dedupe_key=dedupe_key).first():
        return None
    row = M.CanteenOutbox(business_id=business_id, channel=channel, recipient_type=recipient_type, recipient_id=str(recipient_id) if recipient_id else None, address=address, template=template,
                          title=title, body=body, payload=payload, dedupe_key=dedupe_key, status="PENDING" if channel != "APP" else "SENT", provider="app" if channel == "APP" else None)
    if channel == "APP":
        row.sent_at = K.now()
    db.add(row)
    return row


def to_family(db: Session, student: M.CanteenStudent, template, title, body, payload=None, dedupe_key=None):
    """One APP row per linked parent (and the student when the Student app is on), and a WHATSAPP row where consent and opt-in allow it."""
    links = db.query(M.CanteenGuardianLink, M.CanteenGuardian).join(M.CanteenGuardian, M.CanteenGuardian.id == M.CanteenGuardianLink.guardian_id).filter(
        M.CanteenGuardianLink.student_id == student.id, M.CanteenGuardianLink.status == "active").all()
    for link, g in links:
        dk = f"{dedupe_key}:{g.id}" if dedupe_key else None
        enqueue(db, student.business_id, "APP", "GUARDIAN", g.id, template, title, body, payload=dict(payload or {}, student_id=str(student.id)), dedupe_key=dk)
        if whatsapp_allowed(student, link):
            enqueue(db, student.business_id, "WHATSAPP", "GUARDIAN", g.id, template, title, body, address=g.mobile_number, payload=dict(payload or {}, student_id=str(student.id)), dedupe_key=dk)
        enqueue(db, student.business_id, "MIZIZI", "GUARDIAN", link.external_ref or g.id, template, title, body, payload=dict(payload or {}, student_id=str(student.id)), dedupe_key=dk)
    if student.student_app_enabled:
        enqueue(db, student.business_id, "APP", "STUDENT", student.id, template, title, body, payload=payload, dedupe_key=f"{dedupe_key}:s" if dedupe_key else None)


def topup_posted(db, student, amount, balance, receipt_no, txn_id):
    to_family(db, student, "TOPUP", "Money added", f"{student.full_name}'s wallet was topped up with {_ksh(amount)}. Balance: {_ksh(balance)}. Receipt {receipt_no}.", {"txn_id": str(txn_id)}, f"topup:{txn_id}")


def purchase_made(db, student, total, balance, receipt_no, sale_id, items_text):
    to_family(db, student, "PURCHASE", "Canteen purchase", f"{student.full_name} bought {items_text} for {_ksh(total)}. Receipt {receipt_no}." + (f" Balance: {_ksh(balance)}." if balance is not None else ""),
              {"sale_id": str(sale_id)}, f"sale:{sale_id}")


def low_balance(db, student, balance, sale_id):
    to_family(db, student, "LOW_BALANCE", "Low wallet balance", f"{student.full_name}'s wallet balance is now {_ksh(balance)}. Please send money to the school to top up.", None, f"low:{sale_id}")


def preorder_event(db, student, template, text, preorder_id):
    to_family(db, student, template, {"PREORDER_HELD": "Pre-order placed", "PREORDER_COLLECTED": "Pre-order collected", "PREORDER_RELEASED": "Pre-order released"}.get(template, "Pre-order"), text,
              {"preorder_id": str(preorder_id)}, f"{template}:{preorder_id}")


def limit_block(db, student, message, key):
    to_family(db, student, "LIMIT_BLOCK", "Purchase not allowed", f"{student.full_name}: {message}", None, f"limit:{key}")


# ------------------------------------------------------------------------------------------------- delivery (job)
class SandboxWhatsApp:
    name = "sandbox"

    def send(self, to, text):
        log.info("[WHATSAPP SANDBOX] to=%s text=%s", to, text)
        return "sandbox-" + str(abs(hash((to, text))) % 10**8)


class MetaWhatsApp:
    """Meta WhatsApp Cloud API. Needs WHATSAPP_TOKEN and WHATSAPP_PHONE_ID (environment). Not exercised until the school's WhatsApp account is live."""
    name = "meta"

    def send(self, to, text):
        import json
        import urllib.request
        token, pid = os.getenv("WHATSAPP_TOKEN"), os.getenv("WHATSAPP_PHONE_ID")
        if not token or not pid:
            raise RuntimeError("WhatsApp is not configured (WHATSAPP_TOKEN / WHATSAPP_PHONE_ID).")
        req = urllib.request.Request(f"https://graph.facebook.com/v19.0/{pid}/messages", method="POST",
                                     data=json.dumps({"messaging_product": "whatsapp", "to": to.lstrip("+"), "type": "text", "text": {"body": text}}).encode(),
                                     headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=15) as r:
            return (json.loads(r.read().decode()).get("messages") or [{}])[0].get("id")


def whatsapp_provider():
    return MetaWhatsApp() if os.getenv("WHATSAPP_PROVIDER", "sandbox").lower() == "meta" else SandboxWhatsApp()


def smtp_configured() -> bool:
    return bool(os.getenv("SMTP_HOST") and os.getenv("SMTP_FROM"))


def send_email(to, subject, body, cc=None):
    """Sends through SMTP with the environment settings. Raises RuntimeError when SMTP is not configured (the caller then offers the mailto fallback)."""
    if not smtp_configured():
        raise RuntimeError("E-mail is not configured (SMTP_HOST / SMTP_FROM).")
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = os.environ["SMTP_FROM"], to, subject
    if cc:
        msg["Cc"] = cc
    msg.set_content(body)
    port = int(os.getenv("SMTP_PORT", "587"))
    with smtplib.SMTP(os.environ["SMTP_HOST"], port, timeout=20) as s:
        if os.getenv("SMTP_STARTTLS", "true").lower() == "true":
            s.starttls()
        if os.getenv("SMTP_USER"):
            s.login(os.environ["SMTP_USER"], os.getenv("SMTP_PASSWORD", ""))
        s.send_message(msg)


def deliver_pending(db: Session, limit=100) -> dict:
    """The delivery job: sends PENDING WHATSAPP and EMAIL rows; a failure is counted and retried (3 attempts), never lost. APP rows are already SENT."""
    out = {"sent": 0, "failed": 0}
    wa = whatsapp_provider()
    rows = db.query(M.CanteenOutbox).filter(M.CanteenOutbox.status == "PENDING", M.CanteenOutbox.channel.in_(("WHATSAPP", "EMAIL"))).order_by(M.CanteenOutbox.created_at).limit(limit).all()
    for r in rows:
        r.attempts = (r.attempts or 0) + 1
        try:
            if r.channel == "WHATSAPP":
                r.provider_ref, r.provider = wa.send(r.address, r.body), wa.name
            else:
                send_email(r.address, r.title or "Smart Bizna", r.body)
                r.provider = "smtp"
            r.status, r.sent_at, r.last_error = "SENT", K.now(), None
            out["sent"] += 1
        except Exception as e:                                       # noqa: BLE001 - any provider failure is recorded, never raised
            r.last_error = str(e)[:200]
            r.status = "FAILED" if r.attempts >= 3 else "PENDING"
            out["failed"] += 1
    return out
