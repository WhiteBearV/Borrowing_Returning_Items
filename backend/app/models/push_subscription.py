"""เครื่องที่เปิดรับแจ้งเตือนบนมือถือ (Web Push, 2 ธ.ค. 69) — 1 แถว = 1 เบราว์เซอร์/เครื่อง

endpoint คือที่อยู่ของบริการ push ของเบราว์เซอร์ (Google/Apple/Mozilla) ไม่ซ้ำต่อเครื่อง จึงเป็น unique
เครื่องใช้ร่วม (คอมแล็บ) คนใหม่เปิดรับ = ย้ายแถวมาเป็นของคนใหม่ · ลบบัญชี = แถวหายตาม (ON DELETE CASCADE)
"""
import uuid
from datetime import datetime

from sqlalchemy import DateTime, ForeignKey, String, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class PushSubscription(Base):
    __tablename__ = "push_subscriptions"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    endpoint: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    p256dh: Mapped[str] = mapped_column(String(255), nullable=False)
    auth: Mapped[str] = mapped_column(String(255), nullable=False)
    user_agent: Mapped[str | None] = mapped_column(String(500), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, server_default=func.now())
    last_success_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
