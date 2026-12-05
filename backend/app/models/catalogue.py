# backend/app/models/catalogue.py
# SMART BIZNA RELEASE 5.5: the SHARED CATALOGUE and the ONE picture per product (scope sections 2, 3 and 7.1). Every table here is NEW: nothing in the live 5.0 tables is renamed, altered or dropped.
#   catalogue_picture        one 320 x 320 WebP, stored once and found by its content fingerprint (the same picture uploaded twice is one row). Served by a public, fingerprinted address
#                            (/catalogue/pictures/<fingerprint>.webp) so a browser <img> / the phone app can show it without a sign-in header, and so it is never downloaded again unless it changes.
#   catalogue_item           one product (name, category, unit, kind, perishable, shelf life) and the picture it shows. Shared by every business that sells it.
#   canteen_item_catalogue   the optional LINK from a business's own item (the live canteen_item row) to its catalogue product. A link table, so the live canteen_item table is not altered.
#   schema_release_log       which self-applied upgrades have run (start-up upgrade, scope section 14.5).
import uuid
from sqlalchemy import Column, Integer, String, Boolean, DateTime, Numeric, ForeignKey, Index, LargeBinary, Text, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import UUID
from app.database import Base


def _id():
    return Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)


class CataloguePicture(Base):
    __tablename__ = "catalogue_picture"
    id = _id()
    fingerprint = Column(String(64), nullable=False)                 # sha-256 (hex) of the stored WebP bytes
    webp = Column(LargeBinary, nullable=False)                       # 320 x 320, white background; the original upload is not kept
    width = Column(Integer)                                          # size of the ORIGINAL upload, for the "Picture saved. 600x676" line
    height = Column(Integer)
    white_pct = Column(Numeric(5, 2))
    size_bytes = Column(Integer)
    uploaded_by = Column(String(80))
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    __table_args__ = (UniqueConstraint("fingerprint", name="uq_catalogue_picture_fp"),)


class CatalogueItem(Base):
    __tablename__ = "catalogue_item"
    id = _id()
    name = Column(String(120), nullable=False)
    name_key = Column(String(120), nullable=False)                   # lower-case, single-spaced name: the same product is never made twice
    category = Column(String(60))
    unit = Column(String(30))
    kind = Column(String(12), nullable=False, default="GOODS")       # GOODS | SERVICE | BY_MEASURE
    perishable = Column(Boolean, nullable=False, default=False)
    shelf_life_days = Column(Integer)
    picture_id = Column(UUID(as_uuid=True), ForeignKey("catalogue_picture.id", ondelete="SET NULL"))
    source = Column(String(12), nullable=False, default="ADMIN")     # STARTER (the 27 school products) | ADMIN | BUSINESS (an Owner's own item) | LEGACY (converted from 5.0)
    active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
    __table_args__ = (UniqueConstraint("name_key", name="uq_catalogue_item_key"), Index("ix_catalogue_item_picture", "picture_id"))


class CanteenItemCatalogue(Base):
    __tablename__ = "canteen_item_catalogue"
    item_id = Column(UUID(as_uuid=True), ForeignKey("canteen_item.id", ondelete="CASCADE"), primary_key=True)
    catalogue_item_id = Column(UUID(as_uuid=True), ForeignKey("catalogue_item.id", ondelete="CASCADE"), nullable=False)
    __table_args__ = (Index("ix_canteen_item_catalogue_cat", "catalogue_item_id"),)


class SchemaReleaseLog(Base):
    __tablename__ = "schema_release_log"
    id = Column(String(60), primary_key=True)                        # for example "011_wallet_payment", "012_catalogue_one_picture"
    applied_at = Column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    ok = Column(Boolean, nullable=False, default=True)
    detail = Column(Text)
