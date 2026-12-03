from urllib.parse import urlsplit

from pydantic import BaseModel, Field, field_validator

# บริการ push ของผู้ผลิตเบราว์เซอร์ — รับเฉพาะโฮสต์เหล่านี้ (กัน SSRF: ใครล็อกอินก็ลงทะเบียน endpoint ได้
# ถ้ารับ URL อะไรก็ได้ เซิร์ฟเวอร์จะยิง POST ไปที่เครื่องภายในทุกครั้งที่มีแจ้งเตือน)
# Chrome/Android = FCM · Firefox = Mozilla · Safari/iPhone = Apple · Edge = WNS
PUSH_HOSTS = ("fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com")
PUSH_HOST_SUFFIXES = (".push.apple.com", ".notify.windows.com")


def is_push_service_url(url: str) -> bool:
    try:
        u = urlsplit(url)
        port = u.port
    except ValueError:
        return False
    host = (u.hostname or "").rstrip(".").lower()
    if u.scheme != "https" or u.username or u.password or port not in (None, 443):
        return False
    return host in PUSH_HOSTS or host.endswith(PUSH_HOST_SUFFIXES)


class PushKeys(BaseModel):
    p256dh: str = Field(..., min_length=1, max_length=255)
    auth: str = Field(..., min_length=1, max_length=255)


class PushSubscribeRequest(BaseModel):
    """รูปเดียวกับ PushSubscription.toJSON() ของเบราว์เซอร์ — หน้าเว็บส่งต่อมาตรง ๆ"""
    endpoint: str = Field(..., max_length=2000)
    keys: PushKeys

    @field_validator("endpoint")
    @classmethod
    def _push_service_only(cls, v: str) -> str:
        if not is_push_service_url(v):
            raise ValueError("Endpoint must be a browser push service URL.")
        return v


class PushUnsubscribeRequest(BaseModel):
    endpoint: str = Field(..., max_length=2000)


class PushPublicKeyResponse(BaseModel):
    public_key: str
