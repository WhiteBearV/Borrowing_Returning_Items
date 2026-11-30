"""แคชหน้ารายการอุปกรณ์แบบไม่กรอง (30 พ.ย. 69) — เพิ่ม/แก้/ลบอุปกรณ์แล้วยอดต้องเปลี่ยนทันที ไม่ค้างค่าเก่า"""
import uuid

from httpx import AsyncClient
from sqlalchemy import delete, update

from app.core.database import AsyncSessionLocal
from app.models.equipment import Equipment
from tests.conftest import auth


async def test_grouped_cache_follows_every_write(client: AsyncClient, student_token: str):
    async def summary() -> dict:
        r = await client.get("/equipment/grouped", headers=auth(student_token))
        assert r.status_code == 200
        return r.json()["summary"]

    base = await summary()
    assert await summary() == base  # รอบสองมาจากแคช ผลต้องเท่ากัน
    eq = Equipment(id=uuid.uuid4(), code=f"TEST-GCACHE-{uuid.uuid4().hex[:6]}", name=f"ทดสอบแคช {uuid.uuid4().hex[:6]}",
                   item_type="durable", quantity_total=3, quantity_available=3, status="available")
    async with AsyncSessionLocal() as db:
        db.add(eq)
        await db.commit()
    try:
        s = await summary()
        assert (s["groups"], s["pieces"], s["available"]) == (base["groups"] + 1, base["pieces"] + 3, base["available"] + 3)
        # เขียนแบบ Core update (ไม่ผ่าน ORM event) ก็ต้องเห็น — ตัวบอกเวอร์ชันอ่านจาก DB
        async with AsyncSessionLocal() as db:
            await db.execute(update(Equipment).where(Equipment.id == eq.id).values(quantity_available=1))
            await db.commit()
        assert (await summary())["available"] == base["available"] + 1
    finally:
        async with AsyncSessionLocal() as db:
            await db.execute(delete(Equipment).where(Equipment.id == eq.id))
            await db.commit()
    assert await summary() == base
