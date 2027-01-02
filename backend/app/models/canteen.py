# backend/app/models/canteen.py
# SMART BIZNA RELEASE 5.0: SCHOOL CANTEEN / TUCK SHOP. One Business = the school; it has one or more canteen OUTLETS. Students, wallets, items and the price list are shared by every outlet of the business.
# A canteen sale is still an ordinary `business_sale` line (so daily summaries and profit keep working); `canteen_sale` keeps the outlet, student, items, cost of goods and receipt number for a year, after the nightly consolidation has deleted the line.
#
#   canteen_settings          one row per business: limits, loyalty rules, receipt counter, defaults (all editable by the Owner / Smart Bizna Admin)
#   canteen_outlet            a place that sells (Main Tuck Shop, Boarding Canteen ...) with its own level (SCHOOL / UNIVERSITY)
#   canteen_user_perm         what a Sales/Service Person may do in the canteen, and at which outlets (new table: `business_user` is not changed)
#   canteen_unit / canteen_category / canteen_item / canteen_item_price / canteen_item_supplier / canteen_item_image / canteen_supplier     the catalogue
#   canteen_stock_level / canteen_stock_ledger / canteen_stock_count(+_line)     stock: a ledger that is never edited, a level kept in step with it, counts approved by the Owner
#   canteen_student / canteen_guardian / canteen_guardian_link      students, parents (up to two per student), the link a future Mizizi integration reads
#   canteen_wallet_txn        APPEND-ONLY wallet ledger (top-up, spend, refund, hold, release, opening, adjustment)
#   canteen_topup_approval    a top-up above the Owner's limit waits here for approval
#   canteen_sale / canteen_item_day      the canteen's own one-year copy of every sale (items, receipt, cost); the per-item per-day roll-up that drives best sellers
#   canteen_preorder          pre-orders (wallet amount held at order time, income at collection)
#   canteen_loyalty_txn       loyalty points earned / redeemed / expired
#   canteen_shift             shift close: sales cash + top-up cash counted against what was expected
#   canteen_purchase_order    saved suggested purchase orders (shared as text or e-mailed after preview)
#   canteen_outbox            every notification, by channel (APP, WHATSAPP, EMAIL, MIZIZI), delivered by a job
#   canteen_query             "query this transaction" raised by a parent
#   canteen_audit             who changed what, when
#   canteen_integration_client   an external system (Mizizi) allowed to call the Parent API; empty until one is agreed
import uuid
from sqlalchemy import (Column, Integer, String, Boolean, DateTime, Date, Numeric, ForeignKey, Index, CheckConstraint, UniqueConstraint, LargeBinary, Text, func)
from sqlalchemy.dialects.postgresql import UUID, JSONB
from app.database import Base

SCHOOL, UNIVERSITY = "SCHOOL", "UNIVERSITY"
AUD_SCHOOL, AUD_UNIVERSITY, AUD_BOTH = "SCHOOL", "UNIVERSITY", "BOTH"
# stock movement kinds
ST_OPENING, ST_RECEIVE, ST_SALE, ST_VOID_RETURN, ST_WRITE_OFF, ST_TRANSFER_OUT, ST_TRANSFER_IN, ST_COUNT_ADJ = (
    "OPENING", "RECEIVE", "SALE", "VOID_RETURN", "WRITE_OFF", "TRANSFER_OUT", "TRANSFER_IN", "COUNT_ADJ")
STOCK_KINDS = (ST_OPENING, ST_RECEIVE, ST_SALE, ST_VOID_RETURN, ST_WRITE_OFF, ST_TRANSFER_OUT, ST_TRANSFER_IN, ST_COUNT_ADJ)
# wallet transaction kinds
W_TOPUP, W_SPEND, W_REFUND, W_ADJUST, W_OPENING, W_HOLD, W_RELEASE, W_LOYALTY = "TOPUP", "SPEND", "REFUND", "ADJUST", "OPENING", "HOLD", "RELEASE", "LOYALTY"
WALLET_KINDS = (W_TOPUP, W_SPEND, W_REFUND, W_ADJUST, W_OPENING, W_HOLD, W_RELEASE, W_LOYALTY)
CHANNELS = ("APP", "WHATSAPP", "EMAIL", "MIZIZI")


def _id():
    return Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


def _biz():
    return Column(UUID(as_uuid=True), ForeignKey("business.id", ondelete="CASCADE"), nullable=False)


def _created():
    return Column(DateTime(timezone=True), server_default=func.now(), nullable=False)


class CanteenSettings(Base):
    __tablename__ = "canteen_settings"
    business_id = Column(UUID(as_uuid=True), ForeignKey("business.id", ondelete="CASCADE"), primary_key=True)
    default_level = Column(String(12), nullable=False, default=SCHOOL)                 # the institution level a new outlet starts with
    low_balance_alert = Column(Numeric(12, 2), nullable=False, default=100)            # alert the parent when a wallet falls below this (0 = off)
    topup_approval_limit = Column(Numeric(12, 2), nullable=False, default=5000)        # a top-up above this needs the Owner's approval (0 = off)
    loyalty_enabled = Column(Boolean, nullable=False, default=True)
    loyalty_ksh_per_point = Column(Numeric(12, 2), nullable=False, default=100)        # 1 point per KSh 100 spent
    loyalty_point_value = Column(Numeric(12, 2), nullable=False, default=1)            # 1 point = KSh 1 credit
    loyalty_expiry_months = Column(Integer, nullable=False, default=12)
    student_app_default = Column(Boolean)                                              # NULL = On for University outlets, Off for School outlets
    pickup_window_end = Column(String(5), nullable=False, default="16:00")             # HH:MM: an uncollected pre-order is released after this
    purchase_email_cc = Column(String(120))
    wallet_online_only = Column(Boolean, nullable=False, default=True)
    next_receipt_no = Column(Integer, nullable=False, default=1)                       # receipt counter (row-locked when used)
    receipt_prefix = Column(String(8), nullable=False, default="RC")
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    updated_by = Column(String(80))


class CanteenOutlet(Base):
    __tablename__ = "canteen_outlet"
    id = _id()
    business_id = _biz()
    name = Column(String(80), nullable=False)
    level = Column(String(12), nullable=False, default=SCHOOL)
    active = Column(Boolean, nullable=False, default=True)
    sort_order = Column(Integer, nullable=False, default=0)
    created_at = _created()
    __table_args__ = (UniqueConstraint("business_id", "name", name="uq_canteen_outlet_name"), Index("ix_canteen_outlet_biz", "business_id"),
                      CheckConstraint("level IN ('SCHOOL','UNIVERSITY')", name="ck_canteen_outlet_level"))


class CanteenUserPerm(Base):
    __tablename__ = "canteen_user_perm"
    business_user_id = Column(UUID(as_uuid=True), ForeignKey("business_user.id", ondelete="CASCADE"), primary_key=True)
    business_id = _biz()
    outlet_ids = Column(JSONB, nullable=False, default=list)       # [] = every outlet
    can_receive_stock = Column(Boolean, nullable=False, default=False)
    can_topup = Column(Boolean, nullable=False, default=True)
    can_writeoff = Column(Boolean, nullable=False, default=False)
    can_count = Column(Boolean, nullable=False, default=False)
    can_manage_students = Column(Boolean, nullable=False, default=False)
    can_preorder = Column(Boolean, nullable=False, default=True)
    can_view_reports = Column(Boolean, nullable=False, default=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class CanteenUnit(Base):
    __tablename__ = "canteen_unit"
    id = _id()
    business_id = _biz()
    name = Column(String(30), nullable=False)
    short = Column(String(10))
    active = Column(Boolean, nullable=False, default=True)
    __table_args__ = (UniqueConstraint("business_id", "name", name="uq_canteen_unit_name"),)


class CanteenCategory(Base):
    __tablename__ = "canteen_category"
    id = _id()
    business_id = _biz()
    name = Column(String(60), nullable=False)
    sort_order = Column(Integer, nullable=False, default=0)
    active = Column(Boolean, nullable=False, default=True)
    __table_args__ = (UniqueConstraint("business_id", "name", name="uq_canteen_category_name"),)


class CanteenSupplier(Base):
    __tablename__ = "canteen_supplier"
    id = _id()
    business_id = _biz()
    name = Column(String(80), nullable=False)
    phone = Column(String(15))
    email = Column(String(120))
    contact_person = Column(String(80))
    active = Column(Boolean, nullable=False, default=True)
    __table_args__ = (UniqueConstraint("business_id", "name", name="uq_canteen_supplier_name"),)


class CanteenItem(Base):
    __tablename__ = "canteen_item"
    id = _id()
    business_id = _biz()
    name = Column(String(80), nullable=False)
    sku = Column(String(30))
    category_id = Column(UUID(as_uuid=True), ForeignKey("canteen_category.id", ondelete="SET NULL"))
    unit_id = Column(UUID(as_uuid=True), ForeignKey("canteen_unit.id", ondelete="SET NULL"))
    family = Column(String(60))                                    # optional family (e.g. "Mirinda") so flavours can be grouped on a secondary screen
    audience = Column(String(10), nullable=False, default=AUD_BOTH)  # SCHOOL | UNIVERSITY | BOTH
    reorder_level = Column(Numeric(14, 3), nullable=False, default=0)
    reorder_qty = Column(Numeric(14, 3), nullable=False, default=0)
    expiry_date = Column(Date)                                     # ONE expiry date per item (no batches)
    pinned_outlets = Column(JSONB, nullable=False, default=list)   # outlet ids where this item is pinned to the sales grid
    active = Column(Boolean, nullable=False, default=True)
    note = Column(String(200))                                     # e.g. "name to be confirmed with the school"
    created_by = Column(String(36))                                # the business_user who added it (a Sales/Service Person may edit what they added)
    created_at = _created()
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    __table_args__ = (UniqueConstraint("business_id", "name", name="uq_canteen_item_name"), Index("ix_canteen_item_biz", "business_id"),
                      CheckConstraint("audience IN ('SCHOOL','UNIVERSITY','BOTH')", name="ck_canteen_item_aud"))


class CanteenItemPrice(Base):
    __tablename__ = "canteen_item_price"
    id = _id()
    business_id = _biz()
    item_id = Column(UUID(as_uuid=True), ForeignKey("canteen_item.id", ondelete="CASCADE"), nullable=False)
    outlet_id = Column(UUID(as_uuid=True), ForeignKey("canteen_outlet.id", ondelete="CASCADE"), nullable=False)
    selling_price = Column(Numeric(12, 2), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    __table_args__ = (UniqueConstraint("item_id", "outlet_id", name="uq_canteen_item_price"), CheckConstraint("selling_price >= 0", name="ck_canteen_price_pos"))


class CanteenItemSupplier(Base):
    __tablename__ = "canteen_item_supplier"
    id = _id()
    business_id = _biz()
    item_id = Column(UUID(as_uuid=True), ForeignKey("canteen_item.id", ondelete="CASCADE"), nullable=False)
    supplier_id = Column(UUID(as_uuid=True), ForeignKey("canteen_supplier.id", ondelete="CASCADE"), nullable=False)
    buy_price = Column(Numeric(12, 4), nullable=False)
    preferred = Column(Boolean, nullable=False, default=False)
    __table_args__ = (UniqueConstraint("item_id", "supplier_id", name="uq_canteen_item_supplier"),)


class CanteenItemImage(Base):
    """One picture per item and segment. Only the three derived WebP sizes are stored; the original upload is not kept."""
    __tablename__ = "canteen_item_image"
    id = _id()
    business_id = _biz()
    item_id = Column(UUID(as_uuid=True), ForeignKey("canteen_item.id", ondelete="CASCADE"), nullable=False)
    segment = Column(String(12), nullable=False, default="DEFAULT")      # DEFAULT | SCHOOL | UNIVERSITY
    img_512 = Column(LargeBinary, nullable=False)
    img_256 = Column(LargeBinary, nullable=False)
    img_96 = Column(LargeBinary, nullable=False)
    width = Column(Integer)
    height = Column(Integer)
    white_pct = Column(Numeric(5, 2))
    uploaded_by = Column(String(80))
    uploaded_at = _created()
    __table_args__ = (UniqueConstraint("item_id", "segment", name="uq_canteen_item_image"), CheckConstraint("segment IN ('DEFAULT','SCHOOL','UNIVERSITY')", name="ck_canteen_image_seg"))


class CanteenStockLevel(Base):
    __tablename__ = "canteen_stock_level"
    outlet_id = Column(UUID(as_uuid=True), ForeignKey("canteen_outlet.id", ondelete="CASCADE"), primary_key=True)
    item_id = Column(UUID(as_uuid=True), ForeignKey("canteen_item.id", ondelete="CASCADE"), primary_key=True)
    business_id = _biz()
    qty = Column(Numeric(14, 3), nullable=False, default=0)
    avg_cost = Column(Numeric(14, 4), nullable=False, default=0)     # moving average cost per unit
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class CanteenStockLedger(Base):
    __tablename__ = "canteen_stock_ledger"
    id = _id()
    business_id = _biz()
    outlet_id = Column(UUID(as_uuid=True), ForeignKey("canteen_outlet.id", ondelete="CASCADE"), nullable=False)
    item_id = Column(UUID(as_uuid=True), ForeignKey("canteen_item.id", ondelete="CASCADE"), nullable=False)
    kind = Column(String(14), nullable=False)
    qty = Column(Numeric(14, 3), nullable=False)                      # signed: + in, - out
    unit_cost = Column(Numeric(14, 4), nullable=False, default=0)
    qty_after = Column(Numeric(14, 3), nullable=False, default=0)
    ref_type = Column(String(20))
    ref_id = Column(String(64))
    supplier_id = Column(UUID(as_uuid=True))
    note = Column(String(200))
    actor_type = Column(String(10), nullable=False, default="USER")   # USER | ADMIN | SYSTEM
    actor_id = Column(String(64))
    actor_name = Column(String(80))
    created_at = _created()
    __table_args__ = (Index("ix_canteen_stock_ledger_item", "business_id", "outlet_id", "item_id", "created_at"),
                      CheckConstraint("kind IN ('OPENING','RECEIVE','SALE','VOID_RETURN','WRITE_OFF','TRANSFER_OUT','TRANSFER_IN','COUNT_ADJ')", name="ck_canteen_stock_kind"))


class CanteenStockCount(Base):
    __tablename__ = "canteen_stock_count"
    id = _id()
    business_id = _biz()
    outlet_id = Column(UUID(as_uuid=True), ForeignKey("canteen_outlet.id", ondelete="CASCADE"), nullable=False)
    status = Column(String(10), nullable=False, default="OPEN")      # OPEN | POSTED | CANCELLED
    opening_stock = Column(Boolean, nullable=False, default=False)   # a one-off opening-stock count (the Smart Bizna Admin may post this one)
    created_by = Column(String(80))
    created_at = _created()
    posted_by = Column(String(80))
    posted_at = Column(DateTime(timezone=True))
    __table_args__ = (CheckConstraint("status IN ('OPEN','POSTED','CANCELLED')", name="ck_canteen_count_status"),)


class CanteenStockCountLine(Base):
    __tablename__ = "canteen_stock_count_line"
    id = _id()
    count_id = Column(UUID(as_uuid=True), ForeignKey("canteen_stock_count.id", ondelete="CASCADE"), nullable=False)
    item_id = Column(UUID(as_uuid=True), ForeignKey("canteen_item.id", ondelete="CASCADE"), nullable=False)
    counted_qty = Column(Numeric(14, 3))
    system_qty = Column(Numeric(14, 3))                              # taken when the count is posted
    unit_cost = Column(Numeric(14, 4))                               # used for opening stock only
    __table_args__ = (UniqueConstraint("count_id", "item_id", name="uq_canteen_count_line"),)


class CanteenStudent(Base):
    __tablename__ = "canteen_student"
    id = _id()
    business_id = _biz()
    admission_no = Column(String(30), nullable=False)
    full_name = Column(String(80), nullable=False)
    class_name = Column(String(40))
    level = Column(String(12), nullable=False, default=SCHOOL)
    status = Column(String(10), nullable=False, default="active")    # active | left
    student_app_enabled = Column(Boolean)                            # NULL = follow the business default for this level
    student_mobile = Column(String(15))
    student_phone_key = Column(String(9))
    student_pin_hash = Column(String(80))
    student_pin_attempts = Column(Integer, nullable=False, default=5)
    student_pin_locked_until = Column(DateTime(timezone=True))
    daily_limit = Column(Numeric(12, 2))                             # set by the school / Smart Bizna Admin only; NULL = none
    per_txn_limit = Column(Numeric(12, 2))
    blocked_item_ids = Column(JSONB, nullable=False, default=list)   # items this student may not buy (set by the school / Smart Bizna Admin only)
    blocked_category_ids = Column(JSONB, nullable=False, default=list)
    allergy_note = Column(String(120))
    wallet_balance = Column(Numeric(14, 2), nullable=False, default=0)   # = sum of canteen_wallet_txn (checked by a job)
    held_amount = Column(Numeric(14, 2), nullable=False, default=0)      # part of the balance held for pre-orders
    loyalty_points = Column(Integer, nullable=False, default=0)
    whatsapp_consent = Column(Boolean, nullable=False, default=False)    # recorded by the school at admission; nothing is sent over WhatsApp without it
    whatsapp_consent_at = Column(DateTime(timezone=True))
    whatsapp_consent_by = Column(String(80))
    created_at = _created()
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    __table_args__ = (UniqueConstraint("business_id", "admission_no", name="uq_canteen_student_adm"), Index("ix_canteen_student_biz", "business_id"),
                      Index("uq_canteen_student_phone", "business_id", "student_phone_key", unique=True),
                      CheckConstraint("status IN ('active','left')", name="ck_canteen_student_status"),
                      CheckConstraint("level IN ('SCHOOL','UNIVERSITY')", name="ck_canteen_student_level"),
                      CheckConstraint("held_amount >= 0", name="ck_canteen_student_held"))


class CanteenGuardian(Base):
    """A parent / guardian. One account can be linked to many children. The mobile number must be new to Smart Bizna (not a rider, business user or administrator)."""
    __tablename__ = "canteen_guardian"
    id = _id()
    full_name = Column(String(80), nullable=False)
    mobile_number = Column(String(15), nullable=False)
    phone_key = Column(String(9), nullable=False)
    email = Column(String(120))
    pin_hash = Column(String(80))
    pin_attempts = Column(Integer, nullable=False, default=5)
    pin_locked_until = Column(DateTime(timezone=True))
    status = Column(String(10), nullable=False, default="active")
    created_at = _created()
    __table_args__ = (Index("uq_canteen_guardian_phone", "phone_key", unique=True), CheckConstraint("phone_key ~ '^[0-9]{9}$'", name="ck_canteen_guardian_key"))


class CanteenGuardianLink(Base):
    """Guardian <-> student. Up to two guardians per student (position 1 or 2). The Mizizi integration reads this table through the Parent API."""
    __tablename__ = "canteen_guardian_link"
    id = _id()
    business_id = _biz()
    guardian_id = Column(UUID(as_uuid=True), ForeignKey("canteen_guardian.id", ondelete="CASCADE"), nullable=False)
    student_id = Column(UUID(as_uuid=True), ForeignKey("canteen_student.id", ondelete="CASCADE"), nullable=False)
    relationship = Column(String(20), default="PARENT")
    position = Column(Integer, nullable=False, default=1)
    whatsapp_opt_in = Column(Boolean, nullable=False, default=False)
    external_ref = Column(String(64))                                # the id of this parent in Mizizi, once an integration is agreed
    status = Column(String(10), nullable=False, default="active")
    created_at = _created()
    __table_args__ = (UniqueConstraint("guardian_id", "student_id", name="uq_canteen_guardian_link"), UniqueConstraint("student_id", "position", name="uq_canteen_guardian_pos"),
                      CheckConstraint("position IN (1,2)", name="ck_canteen_guardian_pos"))


class CanteenWalletTxn(Base):
    """APPEND-ONLY. The balance of a student is the sum of their rows; balance_after is stored for the statement. Never updated or deleted (a mistake is reversed by a new row)."""
    __tablename__ = "canteen_wallet_txn"
    id = _id()
    business_id = _biz()
    student_id = Column(UUID(as_uuid=True), ForeignKey("canteen_student.id", ondelete="RESTRICT"), nullable=False)
    client_id = Column(String(64), nullable=False)
    kind = Column(String(10), nullable=False)
    amount = Column(Numeric(14, 2), nullable=False)                  # signed
    balance_after = Column(Numeric(14, 2), nullable=False)
    outlet_id = Column(UUID(as_uuid=True))
    receipt_no = Column(String(20))
    ref_type = Column(String(20))                                    # SALE | PREORDER | LOYALTY | TOPUP
    ref_id = Column(String(64))
    received_from = Column(String(80))                               # cash top-up trail: who gave the cash (parent / teacher / school office)
    handed_over_by = Column(String(80))
    receiving_user_id = Column(UUID(as_uuid=True))                   # the sales representative who recorded it
    handover_receipt_no = Column(String(30))                         # the number on the handover slip
    note = Column(String(200))
    actor_type = Column(String(10), nullable=False, default="USER")
    actor_id = Column(String(64))
    actor_name = Column(String(80))
    created_at = _created()
    __table_args__ = (UniqueConstraint("business_id", "client_id", name="uq_canteen_wallet_client"), Index("ix_canteen_wallet_student", "student_id", "created_at"),
                      Index("ix_canteen_wallet_biz_time", "business_id", "created_at"),
                      CheckConstraint("kind IN ('TOPUP','SPEND','REFUND','ADJUST','OPENING','HOLD','RELEASE','LOYALTY')", name="ck_canteen_wallet_kind"),
                      CheckConstraint("balance_after >= 0", name="ck_canteen_wallet_nonneg"))


class CanteenTopupApproval(Base):
    __tablename__ = "canteen_topup_approval"
    id = _id()
    business_id = _biz()
    student_id = Column(UUID(as_uuid=True), ForeignKey("canteen_student.id", ondelete="CASCADE"), nullable=False)
    client_id = Column(String(64), nullable=False)
    amount = Column(Numeric(14, 2), nullable=False)
    outlet_id = Column(UUID(as_uuid=True))
    received_from = Column(String(80))
    handed_over_by = Column(String(80))
    handover_receipt_no = Column(String(30))
    requested_by_user_id = Column(UUID(as_uuid=True))
    requested_by_name = Column(String(80))
    status = Column(String(10), nullable=False, default="PENDING")   # PENDING | APPROVED | REJECTED
    decided_by = Column(String(80))
    decided_at = Column(DateTime(timezone=True))
    reason = Column(String(120))
    created_at = _created()
    __table_args__ = (UniqueConstraint("business_id", "client_id", name="uq_canteen_topup_appr_client"),
                      CheckConstraint("status IN ('PENDING','APPROVED','REJECTED')", name="ck_canteen_topup_appr_status"))


class CanteenSale(Base):
    """The canteen's own copy of every sale, kept ONE YEAR. The ordinary `business_sale` line is deleted by the nightly consolidation (only its totals live on in the daily summary),
    so the items a parent sees, the receipt number and the stock cost live here. `sale_id` points at the business_sale line while it exists (no foreign key on purpose)."""
    __tablename__ = "canteen_sale"
    id = _id()
    business_id = _biz()
    client_id = Column(String(64), nullable=False)
    sale_id = Column(UUID(as_uuid=True))
    outlet_id = Column(UUID(as_uuid=True), ForeignKey("canteen_outlet.id", ondelete="RESTRICT"), nullable=False)
    student_id = Column(UUID(as_uuid=True), ForeignKey("canteen_student.id", ondelete="SET NULL"))
    user_id = Column(UUID(as_uuid=True))
    user_name = Column(String(80))
    receipt_no = Column(String(20), nullable=False)
    payment_method = Column(String(12), nullable=False)
    items = Column(JSONB, nullable=False, default=list)              # [{item_id, name, qty, unit_price, unit_cost, amount}]
    total = Column(Numeric(14, 2), nullable=False)
    cogs = Column(Numeric(14, 2), nullable=False, default=0)
    points_earned = Column(Integer, nullable=False, default=0)
    preorder_id = Column(UUID(as_uuid=True))
    status = Column(String(10), nullable=False, default="active")    # active | voided
    voided_at = Column(DateTime(timezone=True))
    voided_by = Column(String(80))
    trading_at = Column(DateTime(timezone=True), nullable=False)
    trading_day = Column(Date, nullable=False)
    created_at = _created()
    __table_args__ = (UniqueConstraint("business_id", "client_id", name="uq_canteen_sale_client"), Index("ix_canteen_sale_student", "student_id", "trading_at"),
                      Index("ix_canteen_sale_day", "business_id", "outlet_id", "trading_day"),
                      CheckConstraint("status IN ('active','voided')", name="ck_canteen_sale_status"), CheckConstraint("total > 0", name="ck_canteen_sale_total"))


class CanteenItemDay(Base):
    __tablename__ = "canteen_item_day"
    business_id = _biz()
    outlet_id = Column(UUID(as_uuid=True), ForeignKey("canteen_outlet.id", ondelete="CASCADE"), primary_key=True)
    item_id = Column(UUID(as_uuid=True), ForeignKey("canteen_item.id", ondelete="CASCADE"), primary_key=True)
    day = Column(Date, primary_key=True)
    qty = Column(Numeric(14, 3), nullable=False, default=0)
    amount = Column(Numeric(14, 2), nullable=False, default=0)


class CanteenPreorder(Base):
    __tablename__ = "canteen_preorder"
    id = _id()
    business_id = _biz()
    outlet_id = Column(UUID(as_uuid=True), ForeignKey("canteen_outlet.id", ondelete="CASCADE"), nullable=False)
    student_id = Column(UUID(as_uuid=True), ForeignKey("canteen_student.id", ondelete="CASCADE"), nullable=False)
    client_id = Column(String(64), nullable=False)
    collection_no = Column(String(10), nullable=False)
    ordered_by_name = Column(String(80))                             # the fellow student / messenger who placed it on the student's behalf
    source = Column(String(10), nullable=False, default="STAFF")     # STAFF | STUDENT_APP
    pickup_day = Column(Date, nullable=False)
    accepted_at = Column(DateTime(timezone=True))                    # RELEASE 5.5 build 2 step 4: a seller's phone accepted it; the quantity is reserved
    lines = Column(JSONB, nullable=False, default=list)              # [{item_id, name, qty, unit_price}]
    total = Column(Numeric(14, 2), nullable=False)
    status = Column(String(10), nullable=False, default="HELD")      # HELD | COLLECTED | CANCELLED | RELEASED
    hold_txn_id = Column(UUID(as_uuid=True))
    sale_id = Column(UUID(as_uuid=True))
    created_by_name = Column(String(80))
    created_at = _created()
    closed_at = Column(DateTime(timezone=True))
    __table_args__ = (UniqueConstraint("business_id", "client_id", name="uq_canteen_preorder_client"), Index("ix_canteen_preorder_day", "business_id", "outlet_id", "pickup_day", "status"),
                      CheckConstraint("status IN ('HELD','COLLECTED','CANCELLED','RELEASED')", name="ck_canteen_preorder_status"))


class CanteenLoyaltyTxn(Base):
    __tablename__ = "canteen_loyalty_txn"
    id = _id()
    business_id = _biz()
    student_id = Column(UUID(as_uuid=True), ForeignKey("canteen_student.id", ondelete="CASCADE"), nullable=False)
    kind = Column(String(8), nullable=False)                         # EARN | REDEEM | EXPIRE | ADJUST
    points = Column(Integer, nullable=False)                         # signed
    remaining = Column(Integer, nullable=False, default=0)           # for EARN rows: points not yet used or expired (first-in-first-out)
    expires_at = Column(DateTime(timezone=True))
    ref_type = Column(String(20))
    ref_id = Column(String(64))
    created_at = _created()
    __table_args__ = (Index("ix_canteen_loyalty_student", "student_id", "created_at"), CheckConstraint("kind IN ('EARN','REDEEM','EXPIRE','ADJUST')", name="ck_canteen_loyalty_kind"))


class CanteenShift(Base):
    __tablename__ = "canteen_shift"
    id = _id()
    business_id = _biz()
    outlet_id = Column(UUID(as_uuid=True), ForeignKey("canteen_outlet.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(UUID(as_uuid=True), ForeignKey("business_user.id", ondelete="SET NULL"))
    user_name = Column(String(80))
    client_id = Column(String(64), nullable=False)
    day = Column(Date, nullable=False)
    sales_cash_expected = Column(Numeric(14, 2), nullable=False, default=0)
    topup_cash_expected = Column(Numeric(14, 2), nullable=False, default=0)
    counted_cash = Column(Numeric(14, 2), nullable=False)
    variance = Column(Numeric(14, 2), nullable=False, default=0)
    note = Column(String(200))
    closed_at = _created()
    __table_args__ = (UniqueConstraint("business_id", "client_id", name="uq_canteen_shift_client"),)


class CanteenPurchaseOrder(Base):
    __tablename__ = "canteen_purchase_order"
    id = _id()
    business_id = _biz()
    outlet_id = Column(UUID(as_uuid=True))
    supplier_id = Column(UUID(as_uuid=True), ForeignKey("canteen_supplier.id", ondelete="SET NULL"))
    supplier_name = Column(String(80))
    po_no = Column(String(20), nullable=False)
    lines = Column(JSONB, nullable=False, default=list)              # [{item_id, name, qty, unit, buy_price}]
    total = Column(Numeric(14, 2), nullable=False, default=0)
    status = Column(String(10), nullable=False, default="DRAFT")    # DRAFT | SHARED | EMAILED
    sent_via = Column(String(10))
    sent_to = Column(String(120))
    sent_at = Column(DateTime(timezone=True))
    created_by = Column(String(80))
    created_at = _created()
    __table_args__ = (CheckConstraint("status IN ('DRAFT','SHARED','EMAILED')", name="ck_canteen_po_status"),)


class CanteenOutbox(Base):
    __tablename__ = "canteen_outbox"
    id = _id()
    business_id = Column(UUID(as_uuid=True), ForeignKey("business.id", ondelete="CASCADE"))
    channel = Column(String(10), nullable=False)
    recipient_type = Column(String(10), nullable=False)             # GUARDIAN | STUDENT | EMAIL | USER
    recipient_id = Column(String(64))
    address = Column(String(120))                                    # phone or e-mail for WHATSAPP / EMAIL
    template = Column(String(30), nullable=False)                    # TOPUP, LOW_BALANCE, PURCHASE, PREORDER, LIMIT ...
    title = Column(String(120))
    body = Column(Text, nullable=False)
    payload = Column(JSONB)
    status = Column(String(12), nullable=False, default="PENDING")  # PENDING | SENT | FAILED | SKIPPED | READ
    attempts = Column(Integer, nullable=False, default=0)
    last_error = Column(String(200))
    provider = Column(String(20))
    provider_ref = Column(String(80))
    dedupe_key = Column(String(120))
    created_at = _created()
    sent_at = Column(DateTime(timezone=True))
    read_at = Column(DateTime(timezone=True))
    __table_args__ = (Index("ix_canteen_outbox_status", "status", "channel"), Index("ix_canteen_outbox_recipient", "recipient_type", "recipient_id", "created_at"),
                      Index("uq_canteen_outbox_dedupe", "business_id", "channel", "dedupe_key", unique=True),
                      CheckConstraint("channel IN ('APP','WHATSAPP','EMAIL','MIZIZI')", name="ck_canteen_outbox_channel"),
                      CheckConstraint("status IN ('PENDING','SENT','FAILED','SKIPPED','READ')", name="ck_canteen_outbox_status"))


class CanteenQuery(Base):
    __tablename__ = "canteen_query"
    id = _id()
    business_id = _biz()
    student_id = Column(UUID(as_uuid=True), ForeignKey("canteen_student.id", ondelete="CASCADE"), nullable=False)
    guardian_id = Column(UUID(as_uuid=True), ForeignKey("canteen_guardian.id", ondelete="SET NULL"))
    ref_type = Column(String(10), nullable=False)                    # SALE | WALLET
    ref_id = Column(String(64), nullable=False)
    message = Column(String(300), nullable=False)
    status = Column(String(10), nullable=False, default="OPEN")      # OPEN | ANSWERED
    answer = Column(String(300))
    answered_by = Column(String(80))
    created_at = _created()
    answered_at = Column(DateTime(timezone=True))


class CanteenAudit(Base):
    __tablename__ = "canteen_audit"
    id = _id()
    business_id = Column(UUID(as_uuid=True), ForeignKey("business.id", ondelete="CASCADE"))
    actor_type = Column(String(10), nullable=False)                  # USER | ADMIN | GUARDIAN | STUDENT | SYSTEM
    actor_id = Column(String(64))
    actor_name = Column(String(80))
    action = Column(String(40), nullable=False)
    entity = Column(String(30), nullable=False)
    entity_id = Column(String(64))
    detail = Column(JSONB)
    created_at = _created()
    __table_args__ = (Index("ix_canteen_audit_biz", "business_id", "created_at"),)


class CanteenIntegrationClient(Base):
    """An outside system (the Mizizi platform) allowed to call the Parent API. NO row exists until an integration is agreed; nothing in the code calls Mizizi."""
    __tablename__ = "canteen_integration_client"
    id = _id()
    name = Column(String(60), nullable=False)
    key_hash = Column(String(80), nullable=False)
    scopes = Column(JSONB, nullable=False, default=list)
    business_ids = Column(JSONB, nullable=False, default=list)
    active = Column(Boolean, nullable=False, default=False)
    created_at = _created()
