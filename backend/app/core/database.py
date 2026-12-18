from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase

from app.core.config import settings

# pool_size 20 (ค่าเริ่มต้น 5): connection ที่เกิน pool_size ถูกปิดทิ้งทันทีที่ใช้เสร็จ คนแน่นรอบถัดไปต้องเปิดใหม่
# เปิดใหม่บน Prod ~100–300 ms (SCRAM + เตรียม connection บน CPU ช้า) — 18 ธ.ค. 69 ยิง 10 คำขอพร้อมกัน 5 ตัวหลังรอ ~300 ms
# 20+20 = สูงสุด 40 จาก max_connections 100 ของ PostgreSQL
engine = create_async_engine(settings.DATABASE_URL, echo=False, pool_size=20, max_overflow=20)
AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False)


class Base(DeclarativeBase):
    pass
