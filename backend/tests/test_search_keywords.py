"""คำค้นภาษาอังกฤษระดับรุ่น + ตัวแนะนำการค้นหา (30 พ.ย. 69, migration 0061)"""
import uuid

from httpx import AsyncClient
from sqlalchemy import delete, select, update

from app.core.database import AsyncSessionLocal
from app.models.audit_log import AuditLog
from app.models.equipment import Equipment
from app.services import image_search_service
from app.services.equipment_service import _suggest_score
from tests.conftest import auth


def test_suggest_score():
    assert _suggest_score("ดิจิ", "ดิจิตอลมัลติมิเตอร์") == 3.0
    assert _suggest_score("มัลติ", "ดิจิตอลมัลติมิเตอร์") == 2.0
    assert _suggest_score("power supply", "programmable dc power supply") == 2.0
    assert _suggest_score("dc supply", "programmable dc power supply") == 2.0  # ทุกคำอยู่ครบ
    assert _suggest_score("ดิจิทัลมัลติมิเตอ", "ดิจิตอลมัลติมิเตอร์") >= 0.7  # สะกดต่าง/พิมพ์ไม่จบ
    assert _suggest_score("arduno", "arduino uno r3") >= 0.7
    assert _suggest_score("zzzz", "ดิจิตอลมัลติมิเตอร์") < 0.7
    assert _suggest_score("ab", "a-x-b") == 0.0  # คำสั้นไม่ใช้แบบใกล้เคียง


async def test_keywords_whole_model_search_and_suggest(client: AsyncClient, admin_token: str, student_token: str):
    tag = uuid.uuid4().hex[:6]
    name = f"เครื่องทดสอบคำค้น {tag}"
    kw = f"zebra tester {tag} ซีบร้า"  # คำไทยใช้กับค้นข้อความ ไม่ส่งให้ค้นด้วยรูป
    units = [Equipment(id=uuid.uuid4(), code=f"TEST-KW-{tag}-{k}", name=name, item_type="durable",
                       quantity_total=1, quantity_available=1, status="available") for k in range(2)]
    lot = Equipment(id=uuid.uuid4(), code=f"TEST-KW-{tag}-C", name=f"วัสดุทดสอบคำค้น {tag}", item_type="consumable",
                    quantity_total=5, quantity_available=5, status="available")
    lot2 = Equipment(id=uuid.uuid4(), code=f"TEST-KW-{tag}-C2", name=lot.name, item_type="consumable",
                     quantity_total=5, quantity_available=5, status="available")
    ids = [u.id for u in units] + [lot.id, lot2.id]
    async with AsyncSessionLocal() as db:
        db.add_all([*units, lot, lot2])
        await db.commit()
    H = auth(admin_token)
    try:
        # ตั้งที่หน่วยเดียว = ทั้งรุ่น + audit บอกรหัสที่ได้ผลตาม
        r = await client.patch(f"/equipment/{units[0].id}", headers=H, json={"search_keywords": f"  {kw} "})
        assert r.status_code == 200 and r.json()["search_keywords"] == kw
        async with AsyncSessionLocal() as db:
            got = (await db.execute(select(Equipment.search_keywords).where(Equipment.id.in_([u.id for u in units])))).scalars().all()
            assert got == [kw, kw]
            log = (await db.execute(select(AuditLog).where(AuditLog.target_id == units[0].id)
                                    .order_by(AuditLog.created_at.desc()))).scalars().first()
            assert log.detail["changes"]["search_keywords"] == [None, kw]
            assert log.detail["changes"]["keywords_affected_codes"] == [units[1].code]

        # วัสดุสิ้นเปลืองชื่อซ้ำ (คนละล็อต) ไม่ลามไปล็อตอื่น
        assert (await client.patch(f"/equipment/{lot.id}", headers=H, json={"search_keywords": "solder"})).status_code == 200
        async with AsyncSessionLocal() as db:
            assert (await db.get(Equipment, lot2.id)).search_keywords is None
            # หน่วยหนึ่งไม่มีค่า (เช่นย้ายรุ่นเข้ามา) — ค้นแล้วการ์ดยังต้องนับครบทั้งรุ่น
            await db.execute(update(Equipment).where(Equipment.id == units[1].id).values(search_keywords=None))
            await db.commit()

        g = (await client.get("/equipment/grouped", headers=auth(student_token), params={"search": "zebra tester"})).json()
        card = next(i for i in g["items"] if i["name"] == name)
        assert card["unit_count"] == 2

        # ตัวแนะนำ: พิมพ์อังกฤษได้ชื่อไทย + บอกคำที่ทำให้เจอ · พิมพ์ชื่อผิดเล็กน้อยก็เจอ
        s = (await client.get("/equipment/search-suggest", headers=auth(student_token), params={"q": "zebra"})).json()
        assert {"name": name, "item_type": "durable", "matched": kw} in s
        s = (await client.get("/equipment/search-suggest", headers=auth(student_token),
                              params={"q": f"เครื่องทดสอบคำคน {tag}"})).json()
        assert any(x["name"] == name for x in s)

        # ค้นด้วยรูปเทียบข้อความที่มีคำค้นด้วย
        async with AsyncSessionLocal() as db:
            text = next(x["text"] for x in await image_search_service._gallery(db) if x["rep"].name == name)
        assert f"zebra tester {tag}" in text and "ซีบร้า" not in text

        # หน่วยใหม่ของรุ่นเดิมได้คำค้นตามรุ่น
        r = await client.post("/equipment", headers=H, json={"name": name, "item_type": "durable", "category_ids": [],
                                                             "image_urls": ["/uploads/test.jpg"], "unit_value": 100, "acquired_at": "2026-01-01"})
        assert r.status_code == 201, r.text
        ids.append(uuid.UUID(r.json()["id"]))
        assert r.json()["search_keywords"] == kw
    finally:
        async with AsyncSessionLocal() as db:
            await db.execute(delete(AuditLog).where(AuditLog.target_id.in_(ids)))
            await db.execute(delete(Equipment).where(Equipment.id.in_(ids)))
            await db.commit()


async def test_bulk_keywords_set_and_clear_whole_model(client: AsyncClient, admin_token: str):
    tag = uuid.uuid4().hex[:6]
    units = [Equipment(id=uuid.uuid4(), code=f"TEST-KWB-{tag}-{k}", name=f"ทดสอบคำค้นหลายรายการ {tag}", item_type="durable",
                       quantity_total=1, quantity_available=1, status="available") for k in range(3)]
    ids = [u.id for u in units]
    async with AsyncSessionLocal() as db:
        db.add_all(units)
        await db.commit()
    H = auth(admin_token)

    async def values() -> set:
        async with AsyncSessionLocal() as db:
            return set((await db.execute(select(Equipment.search_keywords).where(Equipment.id.in_(ids)))).scalars())
    try:
        # เลือกมาแค่หน่วยเดียว ทั้งรุ่นได้ค่า · ส่ง "" = ล้างทั้งรุ่น
        body = {"equipment_ids": [str(ids[0])], "update": {"search_keywords": "bulk words"}}
        assert (await client.patch("/equipment/bulk-update", headers=H, json=body)).status_code == 200
        assert await values() == {"bulk words"}
        body["update"]["search_keywords"] = ""
        assert (await client.patch("/equipment/bulk-update", headers=H, json=body)).status_code == 200
        assert await values() == {None}

        # ป้ายค่าปรับอย่างเดียว (ไม่มีฟิลด์อื่น) ก็ต้องบันทึก — เดิมถูกข้ามเงียบ ๆ
        from app.models.fine_rate import FineRate
        async with AsyncSessionLocal() as db:
            rate = (await db.execute(select(FineRate).where(FineRate.is_default.is_(False)).limit(1))).scalar_one()
        body = {"equipment_ids": [str(ids[0])], "update": {"fine_rate_id": str(rate.id)}}
        assert (await client.patch("/equipment/bulk-update", headers=H, json=body)).status_code == 200
        async with AsyncSessionLocal() as db:
            got = set((await db.execute(select(Equipment.fine_rate_id).where(Equipment.id.in_(ids)))).scalars())
        assert got == {rate.id}
    finally:
        async with AsyncSessionLocal() as db:
            await db.execute(delete(AuditLog).where(AuditLog.target_id.in_(ids)))
            await db.execute(delete(Equipment).where(Equipment.id.in_(ids)))
            await db.commit()
