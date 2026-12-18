"""วันหมดอายุของใบรับรองที่ nginx เสิร์ฟจริงให้โดเมนหลัก (17 ธ.ค. 69)

ใบ *.cdti.ac.th ของคณะต่อปีละครั้ง (ใบแรกหมด 21 ม.ค. 2027) ถ้าลืมต่อ ทุกคนที่เข้าโดเมนเจอหน้าเตือนเต็มจอ
และเพราะ IP ถูกพาไปโดเมนแล้ว = ระบบใช้ไม่ได้ทั้งคณะ จึงตรวจจาก "ใบที่ nginx ส่งจริง" (เปิด TLS ไปหา nginx
พร้อม SNI ของโดเมน) ไม่ใช่อ่านไฟล์ — จับได้ทั้งใบใกล้หมด และ nginx ถอยไปโหมดปกติเพราะติดตั้งใบพลาด
(ได้ใบ CA คณะแทน) · ใช้ร่วมกันทั้งการ์ดหน้าตรวจสอบระบบ และ job แจ้งเตือน superadmin ใน scheduler
"""
import asyncio
import socket
import ssl
from dataclasses import dataclass
from datetime import datetime, timezone

from cryptography import x509

from app.core.config import settings

CERT_WARN_DAYS = 30    # การ์ดเหลือง
CERT_NOTIFY_DAYS = 14  # เริ่มแจ้งเตือน superadmin ทุกวัน
CERT_ERROR_DAYS = 7    # การ์ดแดง


@dataclass
class ServedCert:
    not_after: datetime
    issuer: str
    covers_domain: bool


def _covers(cert: x509.Certificate, domain: str) -> bool:
    """ใบครอบชื่อนี้ไหม (รองรับ wildcard ชั้นเดียว *.cdti.ac.th ตามกติกาเบราว์เซอร์)"""
    try:
        names = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName).value.get_values_for_type(x509.DNSName)
    except x509.ExtensionNotFound:
        return False
    d = domain.lower().rstrip(".")
    for n in (n.lower() for n in names):
        if n == d:
            return True
        if n.startswith("*.") and d.count(".") == n.count(".") and d.split(".", 1)[1] == n[2:]:
            return True
    return False


def _fetch(addr: str, domain: str) -> ServedCert:
    host, _, port = addr.rpartition(":")
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE  # ต้องได้ใบมาดูแม้ใบหมดอายุ/ไม่ตรง — การตัดสินอยู่ที่ cert_check()
    with socket.create_connection((host, int(port or 443)), timeout=5) as sock:
        with ctx.wrap_socket(sock, server_hostname=domain) as tls:
            der = tls.getpeercert(binary_form=True)
    cert = x509.load_der_x509_certificate(der)
    issuer = ", ".join(a.value for a in cert.issuer.get_attributes_for_oid(x509.NameOID.ORGANIZATION_NAME)) \
        or cert.issuer.rfc4514_string()
    return ServedCert(cert.not_valid_after_utc, str(issuer), _covers(cert, domain))


async def served_cert() -> ServedCert | None:
    """ใบที่ nginx เสิร์ฟให้ PUBLIC_DOMAIN · None = ไม่ได้ตั้งโดเมน (Dev) · ต่อไม่ติด = โยน OSError/ssl.SSLError"""
    if not settings.PUBLIC_DOMAIN:
        return None
    return await asyncio.to_thread(_fetch, settings.CERT_CHECK_ADDR, settings.PUBLIC_DOMAIN)


def days_left(cert: ServedCert, now: datetime) -> int:
    return (cert.not_after - now).days


def cert_check(cert: ServedCert | None, error: str | None, now: datetime) -> dict | None:
    """การ์ดหน้าตรวจสอบระบบ — ฟังก์ชันบริสุทธิ์ (ให้เทสได้) · None = ไม่ได้ตั้งโดเมน ไม่ต้องโชว์การ์ด"""
    base = {"key": "public_cert", "label": f"ใบรับรองของ {settings.PUBLIC_DOMAIN}"}
    if error:
        return {**base, "status": "error", "value": "ตรวจใบรับรองไม่ได้",
                "hint": f"ต่อ nginx ไม่ได้ ({error}) — ดู docker compose logs frontend"}
    if cert is None:
        return None
    left = days_left(cert, now)
    until = cert.not_after.astimezone(timezone.utc).strftime("%d/%m/%Y")
    if not cert.covers_domain:
        return {**base, "status": "error", "value": f"ใบที่เสิร์ฟไม่ใช่ของโดเมนนี้ ({cert.issuer})",
                "hint": "nginx น่าจะถอยไปโหมดปกติเพราะติดตั้งใบไม่สำเร็จ — ดู docker compose logs frontend "
                        "แล้วรัน ./install-public-cert.sh ใหม่"}
    if left < 0:
        return {**base, "status": "error", "value": f"หมดอายุแล้วเมื่อ {until}",
                "hint": "ทุกคนที่เข้าโดเมนเจอหน้าเตือน ขอใบใหม่จาก IT แล้วรัน ./install-public-cert.sh"}
    status = "error" if left < CERT_ERROR_DAYS else "warn" if left < CERT_WARN_DAYS else "ok"
    hint = "" if status == "ok" else "ขอใบใหม่จาก IT แล้วรัน ./install-public-cert.sh <ไฟล์.pfx> <ไฟล์รหัสผ่าน>"
    return {**base, "status": status, "value": f"หมดอายุ {until} · เหลือ {left} วัน ({cert.issuer})", "hint": hint}
