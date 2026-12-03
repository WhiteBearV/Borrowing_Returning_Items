from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import get_current_user, get_db
from app.models.user import User
from app.schemas.push import PushPublicKeyResponse, PushSubscribeRequest, PushUnsubscribeRequest
from app.services import push_service

router = APIRouter(prefix="/push", tags=["push"])


@router.get("/public-key", response_model=PushPublicKeyResponse)
async def get_public_key(_: User = Depends(get_current_user)) -> PushPublicKeyResponse:
    """กุญแจ VAPID สาธารณะ — 503 = เซิร์ฟเวอร์ไม่ได้เปิดแจ้งเตือนบนมือถือ"""
    return PushPublicKeyResponse(public_key=push_service.public_key())


@router.post("/subscribe", status_code=204)
async def subscribe(
    body: PushSubscribeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """เปิดรับแจ้งเตือนบนเครื่องนี้"""
    await push_service.subscribe(db, current_user, body.endpoint, body.keys.p256dh, body.keys.auth,
                                 request.headers.get("user-agent"))


@router.post("/unsubscribe", status_code=204)
async def unsubscribe(
    body: PushUnsubscribeRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> None:
    """เลิกรับบนเครื่องนี้ (ปิดสวิตช์ / ออกจากระบบ)"""
    await push_service.unsubscribe(db, current_user, body.endpoint)
