"""GET /borrow-requests?active_first=true — หน้า "คำขอของฉัน" เอาใบที่ยังต้องทำอะไรอยู่ (รออนุมัติ/ยังไม่คืน)
ขึ้นก่อนใบที่ปิดแล้ว แม้ใบที่ปิดแล้วจะยื่นทีหลัง (17 ธ.ค. 69 — เดิมใบเกินกำหนดตกไปอยู่ใต้ใบที่คืนครบหลายใบ)

หมายเหตุ: conftest.py มี PYTEST_ALLOW_DB=1 รันใส่ DB dev จริง — cleanup ใน finally เสมอ
"""
import uuid
from datetime import timedelta

from httpx import AsyncClient
from sqlalchemy import update

from app.core.database import AsyncSessionLocal
from app.core.security import create_access_token
from app.models.borrow_request import BorrowRequest
from tests.conftest import _delete_user_cascade, auth
from tests.test_borrow_own_only_filter import _create_pending, _make_student


async def test_active_first_puts_open_requests_before_closed(client: AsyncClient, test_equipment) -> None:
    student = await _make_student()
    token = create_access_token(str(student.id), extra={"role": "student"})
    try:
        open_id = await _create_pending(client, token, test_equipment.id, "ทดสอบ active_first (ยังเปิดอยู่)")
        closed_id = await _create_pending(client, token, test_equipment.id, "ทดสอบ active_first (ปิดแล้ว)")
        # ใบที่ปิดแล้วยื่นทีหลัง → เรียงแบบเดิมจะขึ้นก่อน
        async with AsyncSessionLocal() as db:
            req = await db.get(BorrowRequest, uuid.UUID(open_id))
            await db.execute(update(BorrowRequest).where(BorrowRequest.id == uuid.UUID(closed_id)).values(
                status="cancelled", cancel_reason="ทดสอบ", requested_at=req.requested_at + timedelta(minutes=5)))
            await db.commit()

        async def order(**params: str) -> list[str]:
            r = await client.get("/borrow-requests", params={"own_only": "true", "page_size": 10, **params},
                                 headers=auth(token))
            assert r.status_code == 200, r.text
            return [i["id"] for i in r.json()["items"]]

        assert await order() == [closed_id, open_id]
        assert await order(active_first="true") == [open_id, closed_id]
    finally:
        await _delete_user_cascade(student.id)
