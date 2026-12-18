import asyncio

from sqlalchemy import text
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


async def warm_pool() -> None:
    """เปิด connection ให้เต็ม pool_size ตอนบูต — ไม่งั้นคนแน่นรอบแรกหลัง deploy ต้องเปิดพร้อมกัน 40 ตัว
    ตัวละ ~100 ms ของ CPU บน event loop (Prod 18 ธ.ค. 69: 120 คนหลังรีสตาร์ท รอ 3.9 วิ) · ล้มก็ไม่ขวางการบูต"""
    async def hold(release: asyncio.Event) -> None:
        async with engine.connect() as conn:
            await conn.execute(text("SELECT 1"))
            await release.wait()

    release = asyncio.Event()
    tasks = [asyncio.create_task(hold(release)) for _ in range(engine.pool.size())]
    await asyncio.sleep(0)
    try:
        # รอจนทุกตัวต่อติด (หรือล้มไปแล้ว) — ตัวที่ล้มไม่ทำให้รอครบ 30 วิ
        async def ready() -> None:
            while engine.pool.checkedout() + sum(t.done() for t in tasks) < len(tasks):
                await asyncio.sleep(0.05)
        await asyncio.wait_for(ready(), timeout=30)
    except Exception as e:  # noqa: BLE001
        print(f"[db] warm_pool ไม่ครบ: {type(e).__name__}")
    release.set()
    await asyncio.gather(*tasks, return_exceptions=True)

