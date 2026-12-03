"""Tests: แจ้งเตือนบนมือถือ (Web Push, 2 ธ.ค. 69)

สมัคร/เลิก/ย้ายเจ้าของเครื่องใช้ร่วม · จุดส่งเดียว (session listener) ส่งเฉพาะที่ commit ไม่ส่งตอน rollback ·
เครื่องที่เลิกรับแล้ว (410) ถูกลบ · ไม่ตั้งกุญแจ = 503
"""
import asyncio
import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.models.notification import Notification
from app.models.push_subscription import PushSubscription
from app.services import push_service
from tests.conftest import auth


def _sub(endpoint: str) -> dict:
    return {"endpoint": endpoint, "keys": {"p256dh": "BPk" + "a" * 80, "auth": "auth-secret"}}


async def _owner(endpoint: str) -> uuid.UUID | None:
    async with AsyncSessionLocal() as db:
        return (await db.execute(
            select(PushSubscription.user_id).where(PushSubscription.endpoint == endpoint))).scalar_one_or_none()


async def _cleanup(*endpoints: str) -> None:
    async with AsyncSessionLocal() as db:
        await db.execute(delete(PushSubscription).where(PushSubscription.endpoint.in_(endpoints)))
        await db.commit()


@pytest.fixture
def push_on(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "VAPID_PUBLIC_KEY", "pub-test")
    monkeypatch.setattr(settings, "VAPID_PRIVATE_KEY", "priv-test")


async def test_subscribe_moves_shared_device_and_unsubscribe_only_own(
    client: AsyncClient, student_token: str, admin_token: str, test_student, test_admin, push_on,
):
    ep = f"https://fcm.googleapis.com/fcm/send/test-{uuid.uuid4().hex}"
    try:
        r = await client.post("/push/subscribe", json=_sub(ep), headers=auth(student_token))
        assert r.status_code == 204, r.text
        assert await _owner(ep) == test_student.id
        # คอมแล็บ: คนถัดไปเปิดรับบนเครื่องเดิม = ย้ายมาเป็นของคนใหม่ (คนเก่าไม่เด้งบนเครื่องนี้อีก)
        assert (await client.post("/push/subscribe", json=_sub(ep), headers=auth(admin_token))).status_code == 204
        assert await _owner(ep) == test_admin.id
        # เลิกรับของคนอื่นไม่ได้ (ไม่ error แต่ไม่ลบ)
        assert (await client.post("/push/unsubscribe", json={"endpoint": ep}, headers=auth(student_token))).status_code == 204
        assert await _owner(ep) == test_admin.id
        assert (await client.post("/push/unsubscribe", json={"endpoint": ep}, headers=auth(admin_token))).status_code == 204
        assert await _owner(ep) is None
    finally:
        await _cleanup(ep)


async def test_disabled_returns_503(client: AsyncClient, student_token: str, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(settings, "VAPID_PRIVATE_KEY", "")
    assert (await client.get("/push/public-key", headers=auth(student_token))).status_code == 503
    r = await client.post("/push/subscribe", json=_sub("https://fcm.googleapis.com/fcm/send/x"), headers=auth(student_token))
    assert r.status_code == 503


async def test_listener_sends_on_commit_not_on_rollback(test_student, push_on, monkeypatch: pytest.MonkeyPatch):
    sent: list[list[dict]] = []

    async def fake_deliver(items: list[dict]) -> None:
        sent.append(items)

    monkeypatch.setattr(push_service, "deliver", fake_deliver)
    marker = f"push-test-{uuid.uuid4().hex[:8]}"
    try:
        async with AsyncSessionLocal() as db:
            db.add(Notification(user_id=test_student.id, type="approved", channel="in_app", message=f"{marker} rb"))
            await db.flush()
            await db.rollback()
        async with AsyncSessionLocal() as db:
            db.add(Notification(user_id=test_student.id, type="approved", channel="in_app", message=f"{marker} ok"))
            await db.commit()
        await asyncio.sleep(0)  # ให้ task ที่ after_commit สร้างได้รัน
        bodies = [i["body"] for batch in sent for i in batch]
        assert f"{marker} ok" in bodies and f"{marker} rb" not in bodies
        item = next(i for batch in sent for i in batch if i["body"] == f"{marker} ok")
        assert item["user_id"] == test_student.id and item["type"] == "approved" and item["id"]
    finally:
        async with AsyncSessionLocal() as db:
            await db.execute(delete(Notification).where(Notification.message.like(f"{marker}%")))
            await db.commit()


async def test_gone_subscription_deleted_and_success_stamped(test_student, push_on, monkeypatch: pytest.MonkeyPatch):
    gone, alive = (f"https://push.example.test/{uuid.uuid4().hex}" for _ in range(2))
    async with AsyncSessionLocal() as db:
        for ep in (gone, alive):
            db.add(PushSubscription(user_id=test_student.id, endpoint=ep, p256dh="k", auth="a"))
        await db.commit()

    async def fake_send(sub: PushSubscription, payload: str) -> bool | None:
        return False if sub.endpoint == gone else True

    monkeypatch.setattr(push_service, "_send_one", fake_send)
    try:
        await push_service.deliver([{"user_id": test_student.id, "id": "x", "title": "BEARS", "body": "b"}])
        assert await _owner(gone) is None
        async with AsyncSessionLocal() as db:
            stamp = (await db.execute(select(PushSubscription.last_success_at)
                                      .where(PushSubscription.endpoint == alive))).scalar_one()
        assert stamp is not None
    finally:
        await _cleanup(gone, alive)


@pytest.mark.parametrize("url", [
    "https://backend:8000/x", "https://127.0.0.1/x", "http://fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x",
    "https://user:pw@fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.test/x", "https://evilpush.apple.com/x",
])
async def test_subscribe_rejects_non_push_service_endpoint(client: AsyncClient, student_token: str, push_on, url: str):
    """กัน SSRF — endpoint ต้องเป็นบริการ push ของเบราว์เซอร์เท่านั้น"""
    r = await client.post("/push/subscribe", json=_sub(url), headers=auth(student_token))
    assert r.status_code == 422, r.text
    assert await _owner(url) is None


@pytest.mark.parametrize("url", [
    "https://fcm.googleapis.com/fcm/send/a", "https://updates.push.services.mozilla.com/wpush/v2/a",
    "https://web.push.apple.com/a", "https://api.push.apple.com/a", "https://wns2-sg2p.notify.windows.com/w/?token=a",
])
def test_push_service_urls_accepted(url: str):
    from app.schemas.push import is_push_service_url
    assert is_push_service_url(url)
