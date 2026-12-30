# backend/app/models/business_daily.py
# SMART BIZNA DAILY SUMMARIES and the app settings.
# DURING THE DAY the detailed tables (business_sale / business_purchase / business_expense and the Lipa Later tables) are the operational source of truth: every phone sends
# its lines as they are recorded. AT THE END OF THE DAY the server consolidates every user's lines of that day into ONE row of business_daily_summary (exactly one per
# business per day), then deletes the lines (open Lipa Later records and their payments stay until settled). Reports, statements, analytics, restore on another phone
# and the Owner's view of the whole team all read these daily rows (plus today's lines). Kept for one year.
#   business_daily_summary    one row per (business, EAT day): totals, payment-method / cost breakdowns, and by_person with every person's own figures
#   (release 4.5) the re-send guard is no longer a table: see business.recent_line_fingerprints and services/line_fingerprints.py
#   app_setting               small key/value settings the Administrator can change (the statement fees; the support phone number)
import uuid
from sqlalchemy import Column, Integer, String, Boolean, DateTime, Date, Numeric, ForeignKey, Index, CheckConstraint, LargeBinary, func
from sqlalchemy.dialects.postgresql import UUID, JSONB
from app.database import Base


class BusinessDailySummary(Base):
    """RELEASE 4.5 (compact): no surrogate id (the key is business + day), no consolidated_at, the breakdowns packed in detail_bin (services/summary_codec.py, about 6 times smaller than the
    JSON they replace), and a BRIN index on day (kilobytes instead of a full index). Rows written before 4.5 keep their JSON in `detail` until jobs/compact_business_summaries.py packs them."""
    __tablename__ = "business_daily_summary"
    business_id = Column(UUID(as_uuid=True), ForeignKey("business.id", ondelete="CASCADE"), primary_key=True)
    day = Column(Date, primary_key=True)                                 # the East Africa Time day
    income = Column(Numeric(14, 2), nullable=False, default=0, server_default="0")
    purchases = Column(Numeric(14, 2), nullable=False, default=0, server_default="0")
    expenses = Column(Numeric(14, 2), nullable=False, default=0, server_default="0")
    net_profit = Column(Numeric(14, 2), nullable=False, default=0, server_default="0")        # income - (purchases + expenses), checked on every write
    stock_paid = Column(Numeric(14, 2), nullable=False, default=0, server_default="0")        # the part of purchases that bought items into stock
    sales_made = Column(Integer, nullable=False, default=0, server_default="0")               # the day has sales when this is above 0 (the "days with sales" count)
    purchases_count = Column(Integer, nullable=False, default=0, server_default="0")
    expenses_count = Column(Integer, nullable=False, default=0, server_default="0")
    detail_bin = Column(LargeBinary)                                     # { by_payment_method, cost_breakdown, by_person } packed (summary_codec); NULL on a row not packed yet
    detail = Column(JSONB)                                               # the same as JSON on a row written before release 4.5 (NULL once packed)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    __table_args__ = (
        Index("ix_business_daily_summary_day_only", "day", postgresql_using="brin"),
        CheckConstraint("income >= 0 AND purchases >= 0 AND expenses >= 0", name="ck_bds_non_negative"),
        CheckConstraint("net_profit = income - purchases - expenses", name="ck_bds_net"),
    )


class AppSetting(Base):
    __tablename__ = "app_setting"
    key = Column(String(60), primary_key=True)
    value = Column(JSONB, nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
