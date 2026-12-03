"""แจ้งเตือนบนมือถือ (Web Push / VAPID, 2 ธ.ค. 69 — แผน Plans/2026-12-02-web-push.md)

จุดส่งมีจุดเดียว: listener ของ session ท้ายไฟล์นี้ — ทุก `Notification` ใหม่ที่ commit สำเร็จ = ส่ง push ถึงทุกเครื่อง
ของเจ้าของ (กระดิ่งกับมือถือตรงกันเสมอ) ไม่ต้องไล่เรียกที่จุดสร้างแจ้งเตือน 5 ที่ (borrow/scheduler/auth/users/stocktake)
· rollback = ไม่ส่ง · ส่งเบื้องหลังหลัง commit — push ล่ม/ช้าห้ามทำให้คำขอยืม/อนุมัติพังตาม (หลักเดียวกับอีเมล)

เนื้อหาผ่านบริการ push ของผู้ผลิตเบราว์เซอร์ (Google/Apple/Mozilla) แบบเข้ารหัสปลายทาง (aes128gcm) — เขาส่งต่อได้แต่อ่านไม่ได้
"""
import asyncio
import json
import uuid
from datetime import datetime, timezone

from fastapi import HTTPException, status
from pywebpush import WebPushException, webpush_async
from sqlalchemy import delete, event, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.models.notification import Notification
from app.models.push_subscription import PushSubscription
from app.models.user import User

TTL_SECONDS = 86400  # เครื่องปิดอยู่นานกว่า 1 วัน = ทิ้ง (ใกล้ครบกำหนด/เกินกำหนดยิงซ้ำทุกวันอยู่แล้ว)
_QUEUE_KEY = "push_queue"
_pending: set[asyncio.Task] = set()  # เก็บ reference ไว้ ไม่งั้น task ถูก GC ทิ้งกลางทาง (แบบ utils/email.py)


def enabled() -> bool:
    """ตั้งกุญแจ VAPID ครบ = เปิดฟีเจอร์ · ว่าง = ระบบทำงานเหมือนไม่มี push"""
    return bool(settings.VAPID_PUBLIC_KEY and settings.VAPID_PRIVATE_KEY)


def public_key() -> str:
    """กุญแจสาธารณะให้เบราว์เซอร์ใช้สมัครรับ — 503 ถ้าปิดฟีเจอร์ (หน้าเว็บซ่อนการ์ดเปิดแจ้งเตือน)"""
    if not enabled():
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, detail="Push notifications are not configured.")
    return settings.VAPID_PUBLIC_KEY


async def subscribe(db: AsyncSession, user: User, endpoint: str, p256dh: str, auth: str, user_agent: str | None) -> None:
    """จำเครื่องนี้ไว้ให้ผู้ใช้ — endpoint เดิมของคนอื่น (เครื่องใช้ร่วม) ย้ายมาเป็นของคนนี้ทันที

    ไม่งั้นคอมแล็บที่คนก่อนลืมออกจากระบบจะเด้งแจ้งเตือนของคนก่อนให้คนถัดไปเห็น
    """
    public_key()  # ปิดฟีเจอร์ = 503 เหมือนกัน
    sub = (await db.execute(
        select(PushSubscription).where(PushSubscription.endpoint == endpoint).with_for_update()
    )).scalar_one_or_none()
    if sub is None:
        db.add(PushSubscription(user_id=user.id, endpoint=endpoint, p256dh=p256dh, auth=auth,
                                user_agent=(user_agent or "")[:500] or None))
    else:
        sub.user_id, sub.p256dh, sub.auth = user.id, p256dh, auth
        sub.user_agent = (user_agent or "")[:500] or None
    await db.commit()


async def unsubscribe(db: AsyncSession, user: User, endpoint: str) -> None:
    """เลิกรับบนเครื่องนี้ (ปิดสวิตช์/ออกจากระบบ) — ลบได้เฉพาะของตัวเอง ไม่มีแถว = ถือว่าสำเร็จ"""
    await db.execute(delete(PushSubscription).where(
        PushSubscription.endpoint == endpoint, PushSubscription.user_id == user.id))
    await db.commit()


async def _send_one(sub: PushSubscription, payload: str) -> bool | None:
    """ส่ง 1 เครื่อง — True = สำเร็จ · False = เครื่องนี้เลิกรับแล้ว (404/410 ลบทิ้ง) · None = พลาดชั่วคราว (ข้าม)"""
    try:
        await webpush_async(
            {"endpoint": sub.endpoint, "keys": {"p256dh": sub.p256dh, "auth": sub.auth}},
            data=payload, vapid_private_key=settings.VAPID_PRIVATE_KEY,
            vapid_claims={"sub": settings.VAPID_SUBJECT},  # สร้าง dict ใหม่ทุกครั้ง — ไลบรารีเติม exp/aud ลงไปเอง
            ttl=TTL_SECONDS, timeout=10,
        )
        return True
    except WebPushException as e:
        code = getattr(e.response, "status", None) or getattr(e.response, "status_code", None)
        if code in (404, 410):
            return False
        print(f"[push] ส่งไม่สำเร็จ ({code}): {e}")
    except Exception as e:  # เครือข่าย/timeout — ห้ามลามไปไหน
        print(f"[push] ส่งไม่สำเร็จ: {e!r}")
    return None


async def deliver(items: list[dict]) -> None:
    """ส่ง push ของแจ้งเตือนชุดหนึ่งถึงทุกเครื่องของเจ้าของ แล้วล้างเครื่องที่เลิกรับไปแล้ว — เปิด session ของตัวเอง"""
    try:
        async with AsyncSessionLocal() as db:
            user_ids = {i["user_id"] for i in items}
            subs = (await db.execute(
                select(PushSubscription).where(PushSubscription.user_id.in_(user_ids))
            )).scalars().all()
            by_user: dict[uuid.UUID, list[PushSubscription]] = {}
            for s in subs:
                by_user.setdefault(s.user_id, []).append(s)
            jobs = [(s, json.dumps({k: v for k, v in i.items() if k != "user_id"}, ensure_ascii=False))
                    for i in items for s in by_user.get(i["user_id"], [])]
            if not jobs:
                return
            results = await asyncio.gather(*(_send_one(s, p) for s, p in jobs))
            gone = {s.id for (s, _), r in zip(jobs, results) if r is False}
            ok = {s.id for (s, _), r in zip(jobs, results) if r is True} - gone
            if gone:
                await db.execute(delete(PushSubscription).where(PushSubscription.id.in_(gone)))
            if ok:
                await db.execute(update(PushSubscription).where(PushSubscription.id.in_(ok))
                                 .values(last_success_at=datetime.now(timezone.utc)))
            await db.commit()
    except Exception as e:
        print(f"[push] รอบส่งล้ม: {e!r}")


# ── จุดส่งเดียว: ดัก Notification ใหม่ทุกแถวที่ commit สำเร็จ ─────────────────────────────────────────────
@event.listens_for(Session, "after_flush")
def _collect(session: Session, _ctx: object) -> None:
    if not enabled():
        return
    for obj in session.new:
        if isinstance(obj, Notification):
            session.info.setdefault(_QUEUE_KEY, []).append({
                "user_id": obj.user_id, "id": str(obj.id), "title": "BEARS", "body": obj.message,
                "type": obj.type, "borrow_request_id": str(obj.borrow_request_id) if obj.borrow_request_id else None,
            })


@event.listens_for(Session, "after_commit")
def _dispatch(session: Session) -> None:
    items = session.info.pop(_QUEUE_KEY, None)
    if not items:
        return
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:  # สคริปต์ sync ไม่มี event loop — ข้าม (กระดิ่งยังมีแจ้งเตือนครบ)
        return
    task = loop.create_task(deliver(items))
    _pending.add(task)
    task.add_done_callback(_pending.discard)


@event.listens_for(Session, "after_rollback")
def _discard(session: Session) -> None:
    session.info.pop(_QUEUE_KEY, None)
