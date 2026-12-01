"""
ใส่คำค้นเพิ่มเติม (search_keywords, 0061) ทีละหลายรุ่นจากตาราง markdown ที่ผู้ใช้ตรวจแล้ว — 30 พ.ย. 69

ตารางต้องมีหัวคอลัมน์ "ชื่อ" กับ "คำค้นที่จะใส่" (แถวที่คำค้นว่าง = ข้าม · มีคอลัมน์ "ตรวจ" = เฉพาะแถว P) · ตั้งผ่าน
equipment_service._apply_keywords_to_group() จุดเดียวกับหน้าเว็บ (ทั้งรุ่น · วัสดุสิ้นเปลืองตั้งทุกล็อตที่ชื่อนี้)
· ลง audit update_equipment ต่อรุ่นในชื่อบัญชีที่ระบุ

    python scripts/set_search_keywords.py keywords.md --actor <รหัส/อีเมลเจ้าหน้าที่>          # ดูอย่างเดียว
    python scripts/set_search_keywords.py keywords.md --actor <รหัส/อีเมลเจ้าหน้าที่> --apply  # เขียนจริง
"""
import argparse
import asyncio
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import or_, select

from app.core.database import AsyncSessionLocal
from app.models.equipment import Equipment
from app.models.user import User
from app.services import audit_service, equipment_service
from app.utils.roles import is_staff


def parse_table(path: str) -> dict[str, str]:
    """ชื่อรุ่น → คำค้น จากทุกตารางในไฟล์ที่มีคอลัมน์ "ชื่อ" และ "คำค้นที่จะใส่" """
    out: dict[str, str] = {}
    cols: list[str] = []
    for line in open(path, encoding="utf-8"):
        if not line.startswith("|"):
            cols = []
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if "ชื่อ" in cells and "คำค้นที่จะใส่" in cells:
            cols = cells
        elif cols and not re.fullmatch(r"[-: ]+", "".join(cells)):
            row = dict(zip(cols, cells))
            kw = re.sub(r"\s*\(ต้องยืนยัน\)\s*$", "", row.get("คำค้นที่จะใส่", "")).strip()
            # มีคอลัมน์ "ตรวจ" = ใส่เฉพาะแถวที่ผู้ใช้ติด P (ผ่าน) · NS/ว่าง = ข้าม กันร่างที่ยังไม่ตรวจหลุดขึ้น Prod
            if "ตรวจ" in cols and row.get("ตรวจ", "").upper() != "P":
                continue
            if row.get("ชื่อ") and kw:
                out[row["ชื่อ"]] = kw
    return out


async def main(path: str, actor_key: str, apply: bool) -> None:
    wanted = parse_table(path)
    async with AsyncSessionLocal() as db:
        actor = (await db.execute(select(User).where(or_(
            User.email == actor_key, User.username == actor_key, User.student_id == actor_key,
        )))).scalar_one_or_none()
        if not actor or not is_staff(actor):
            sys.exit(f"ไม่พบบัญชีเจ้าหน้าที่ {actor_key}")
        changed = missing = 0
        for name, kw in wanted.items():
            rows = (await db.execute(select(Equipment).where(
                Equipment.name == name, Equipment.status != "retired").order_by(Equipment.code))).scalars().all()
            if not rows:
                print(f"  ไม่พบ: {name}")
                missing += 1
                continue
            # วัสดุสิ้นเปลืองไม่จับกลุ่ม → ตั้งทุกล็อต · ชนิดอื่นตั้งที่หน่วยแรกของแต่ละประเภทแล้วกระจายทั้งรุ่น
            # (ชื่อเดียวกันแต่คนละประเภท = คนละรุ่น เช่น ThinkPad X280 ครุภัณฑ์ + วัสดุใช้ซ้ำ)
            firsts = {r.item_type: r for r in reversed(rows) if r.item_type != "consumable"}
            for eq in [r for r in rows if r.item_type == "consumable"] + list(firsts.values()):
                old = eq.search_keywords
                affected = await equipment_service._apply_keywords_to_group(db, eq, kw)
                if old == kw and not affected:
                    continue
                changed += 1
                print(f"  {eq.code} {name}: {old!r} → {kw!r} (+{len(affected)} หน่วย)")
                detail = {"code": eq.code, "name": eq.name, "changes": {"search_keywords": [old, kw]},
                          "note": "สคริปต์ set_search_keywords"}
                if affected:
                    detail["keywords_affected_codes"] = affected
                await audit_service.log_action(db, actor, "update_equipment", "equipment", eq.id, detail)
        print(f"เปลี่ยน {changed} รุ่น · ไม่พบ {missing} ชื่อ · {'บันทึกแล้ว' if apply else 'ยังไม่บันทึก (ใส่ --apply)'}")
        if apply:
            await db.commit()
        else:
            await db.rollback()


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("file")
    ap.add_argument("--actor", required=True)
    ap.add_argument("--apply", action="store_true")
    a = ap.parse_args()
    asyncio.run(main(a.file, a.actor, a.apply))
