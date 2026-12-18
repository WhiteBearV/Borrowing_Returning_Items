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


async def test_grouped_page_cache_per_role_and_tables(client: AsyncClient, student_token: str, admin_token: str):
    """แคชทั้งหน้า (18 ธ.ค. 69): เจ้าหน้าที่กับผู้ยืมได้คนละชุด · เขียนตารางผู้ถือของ/ป้ายค่าปรับ/settings = หมดอายุ"""
    from sqlalchemy import text
    from app.services import equipment_service as es

    staff = (await client.get("/equipment/grouped", headers=auth(admin_token))).json()
    stu = (await client.get("/equipment/grouped", headers=auth(student_token))).json()
    assert (await client.get("/equipment/grouped", headers=auth(student_token))).json() == stu
    assert len(es._PAGE_CACHE) >= 2  # คนละคีย์ต่อบทบาท
    # ผู้ยืมไม่เห็นค่าคุณภาพแม้เจ้าหน้าที่จะทำให้หน้านั้นถูกแคชไปก่อน
    assert all(i.get("current_quality") is None for i in stu["items"])
    assert stu["total"] == staff["total"]

    for table, pk in (("borrow_items", "id"), ("borrow_requests", "id"), ("fine_rates", "id"), ("settings", "key")):
        async with AsyncSessionLocal() as db:
            before = await es._listing_version(db)
            # no-op update (ค่าเดิม) — แถวได้ xmin ใหม่ ข้อมูลจริงไม่เปลี่ยน
            await db.execute(text(f"UPDATE {table} SET {pk} = {pk} WHERE ctid = (SELECT min(ctid) FROM {table})"))
            await db.commit()
            assert await es._listing_version(db) != before, table


async def test_grouped_page_cache_bounded(client: AsyncClient, student_token: str):
    """หน้าเกินหน้าสุดท้ายไม่ถูกแคช — ยิง page สุ่มไปเรื่อย ๆ แคชต้องไม่โต (รีวิวความปลอดภัย 18 ธ.ค. 69)"""
    from app.services import equipment_service as es

    await client.get("/equipment/grouped", headers=auth(student_token))
    size = len(es._PAGE_CACHE)
    for p in range(9000, 9030):
        r = await client.get("/equipment/grouped", params={"page": p}, headers=auth(student_token))
        assert r.status_code == 200 and r.json()["items"] == []
    assert len(es._PAGE_CACHE) == size


async def test_grouped_page_single_flight(client: AsyncClient, student_token: str, monkeypatch):
    """แคชว่างแล้ว 20 คนเปิดพร้อมกัน — คำนวณครั้งเดียว ที่เหลือรอผลเดียวกัน"""
    import asyncio
    from app.services import equipment_service as es

    calls = 0
    real = es._grouped_page

    async def counting(*a, **k):
        nonlocal calls
        calls += 1
        return await real(*a, **k)

    monkeypatch.setattr(es, "_grouped_page", counting)
    es._PAGE_CACHE.clear()
    rs = await asyncio.gather(*(client.get("/equipment/grouped", headers=auth(student_token)) for _ in range(20)))
    assert {r.status_code for r in rs} == {200}
    assert len({r.text for r in rs}) == 1
    assert calls == 1


async def test_grouped_search_cached_and_follows_writes(client: AsyncClient, student_token: str):
    """หน้าค้น/กรองก็แคช (18 ธ.ค. 69) — คีย์แยกตามคำค้น และอุปกรณ์ใหม่ที่ตรงคำค้นต้องโผล่ทันที"""
    tag = uuid.uuid4().hex[:8]

    async def found(q: str) -> int:
        r = await client.get("/equipment/grouped", params={"search": q}, headers=auth(student_token))
        assert r.status_code == 200
        return r.json()["total"]

    assert await found(f"แคชค้น{tag}") == 0
    eq = Equipment(id=uuid.uuid4(), code=f"TEST-SCACHE-{tag}", name=f"ทดสอบแคชค้น{tag}", item_type="durable",
                   quantity_total=1, quantity_available=1, status="available")
    async with AsyncSessionLocal() as db:
        db.add(eq)
        await db.commit()
    try:
        assert await found(f"แคชค้น{tag}") == 1           # แคชผลว่างเดิมต้องไม่ค้าง
        assert await found(f"  แคชค้น{tag}  ") == 1       # ช่องว่างหัวท้ายใช้คีย์เดียวกัน
        assert await found(f"แคชค้น{tag}x") == 0          # คำค้นต่างกัน คนละคีย์
    finally:
        async with AsyncSessionLocal() as db:
            await db.execute(delete(Equipment).where(Equipment.id == eq.id))
            await db.commit()
