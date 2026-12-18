"""ตรวจวันหมดอายุใบรับรองของโดเมน (17 ธ.ค. 69) — การ์ดหน้าตรวจสอบระบบ + แจ้งเตือน superadmin รายวัน

ใช้ใบที่สร้างขึ้นในเทสเอง (ไม่แตะใบจริง) · ส่วนที่เขียน DB ลบแจ้งเตือนของตัวเองใน finally
"""
import ssl
import threading
from datetime import datetime, timedelta, timezone

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID
from sqlalchemy import delete, select

from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.models.notification import Notification
from app.utils import public_cert, scheduler
from app.utils.public_cert import ServedCert

NOW = datetime(2026, 12, 17, 12, 0, tzinfo=timezone.utc)


def _make_cert(names: list[str], not_after: datetime) -> tuple[x509.Certificate, ec.EllipticCurvePrivateKey]:
    key = ec.generate_private_key(ec.SECP256R1())
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, names[0]),
                         x509.NameAttribute(NameOID.ORGANIZATION_NAME, "ทดสอบ CA")])
    cert = (x509.CertificateBuilder().subject_name(subject).issuer_name(subject)
            .public_key(key.public_key()).serial_number(x509.random_serial_number())
            .not_valid_before(not_after - timedelta(days=365)).not_valid_after(not_after)
            .add_extension(x509.SubjectAlternativeName([x509.DNSName(n) for n in names]), critical=False)
            .sign(key, hashes.SHA256()))
    return cert, key


@pytest.mark.parametrize("names,domain,expected", [
    (["*.cdti.ac.th", "cdti.ac.th"], "bears.cdti.ac.th", True),
    (["*.cdti.ac.th"], "BEARS.cdti.ac.th", True),
    (["*.cdti.ac.th"], "a.bears.cdti.ac.th", False),   # wildcard ครอบชั้นเดียว
    (["*.cdti.ac.th"], "cdti.ac.th", False),
    (["bears.cdti.ac.th"], "bears.cdti.ac.th", True),
    (["172.16.142.104"], "bears.cdti.ac.th", False),
    (["*.evil.th"], "bears.cdti.ac.th", False),
])
def test_covers(names: list[str], domain: str, expected: bool) -> None:
    cert, _ = _make_cert(names, NOW + timedelta(days=30))
    assert public_cert._covers(cert, domain) is expected


@pytest.mark.parametrize("days,status", [(60, "ok"), (30, "ok"), (29, "warn"), (8, "warn"), (7, "warn"),
                                        (6, "error"), (0, "error"), (-1, "error")])
def test_cert_check_thresholds(days: int, status: str) -> None:
    card = public_cert.cert_check(ServedCert(NOW + timedelta(days=days, hours=1), "GeoTrust", True), None, NOW)
    assert card["status"] == status
    assert card["key"] == "public_cert"
    if status != "ok":
        assert "install-public-cert.sh" in card["hint"]


def test_cert_check_wrong_cert_and_errors() -> None:
    wrong = public_cert.cert_check(ServedCert(NOW + timedelta(days=300), "CDTI Local CA", False), None, NOW)
    assert wrong["status"] == "error" and "ไม่ใช่ของโดเมนนี้" in wrong["value"]
    down = public_cert.cert_check(None, "ConnectionRefusedError", NOW)
    assert down["status"] == "error" and "ConnectionRefusedError" in down["hint"]
    assert public_cert.cert_check(None, None, NOW) is None  # ไม่ได้ตั้งโดเมน = ไม่มีการ์ด


async def test_served_cert_reads_real_tls(tmp_path, monkeypatch) -> None:
    """เปิด TLS จริงไปหาเซิร์ฟเวอร์ทดสอบ ส่ง SNI แล้วอ่านวันหมดอายุ/ชื่อจากใบที่เสิร์ฟ"""
    not_after = datetime(2027, 1, 21, 23, 59, 59, tzinfo=timezone.utc)
    cert, key = _make_cert(["*.cdti.ac.th", "cdti.ac.th"], not_after)
    (tmp_path / "c.pem").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    (tmp_path / "k.pem").write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                                       serialization.NoEncryption()))
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(tmp_path / "c.pem", tmp_path / "k.pem")
    seen_sni: list[str | None] = []
    ctx.sni_callback = lambda sock, name, c: seen_sni.append(name)
    import socket
    srv = socket.create_server(("127.0.0.1", 0))
    port = srv.getsockname()[1]

    def serve() -> None:
        conn, _ = srv.accept()
        try:
            with ctx.wrap_socket(conn, server_side=True):
                pass
        except ssl.SSLError:
            pass
    t = threading.Thread(target=serve, daemon=True)
    t.start()
    monkeypatch.setattr(settings, "PUBLIC_DOMAIN", "bears.cdti.ac.th")
    monkeypatch.setattr(settings, "CERT_CHECK_ADDR", f"127.0.0.1:{port}")
    try:
        got = await public_cert.served_cert()
    finally:
        srv.close()
    assert got.not_after == not_after
    assert got.covers_domain is True
    assert "ทดสอบ CA" in got.issuer
    assert seen_sni == ["bears.cdti.ac.th"]


async def test_served_cert_none_without_domain(monkeypatch) -> None:
    monkeypatch.setattr(settings, "PUBLIC_DOMAIN", "")
    assert await public_cert.served_cert() is None


async def _cert_notifs(user_id) -> list[Notification]:
    async with AsyncSessionLocal() as db:
        return list((await db.execute(select(Notification).where(
            Notification.type == "cert_expiring", Notification.user_id == user_id))).scalars().all())


async def test_daily_job_notifies_superadmin_once_per_day(monkeypatch, test_superadmin, test_admin) -> None:
    async def soon() -> ServedCert:
        return ServedCert(datetime.now(timezone.utc) + timedelta(days=10, hours=1), "GeoTrust", True)
    monkeypatch.setattr(public_cert, "served_cert", soon)
    monkeypatch.setattr(settings, "PUBLIC_DOMAIN", "bears.cdti.ac.th")
    sent: list[str] = []

    async def fake_email(to: str, subject: str, body: str) -> None:
        sent.append(to)
    monkeypatch.setattr(scheduler, "send_email", fake_email)
    async with AsyncSessionLocal() as db:  # วันนี้มีคนอื่นได้ไปแล้ว (เช่น superadmin ตัวจริงบน DB dev) = job จะข้าม
        await db.execute(delete(Notification).where(Notification.type == "cert_expiring"))
        await db.commit()
    try:
        await scheduler._check_cert_expiry()
        mine = await _cert_notifs(test_superadmin.id)
        assert len(mine) == 1
        assert "อีก 10 วัน" in mine[0].message and "bears.cdti.ac.th" in mine[0].message
        assert await _cert_notifs(test_admin.id) == []          # ผู้ดูแลคลังไม่ได้รับ
        assert test_superadmin.email in sent
        await scheduler._check_cert_expiry()                    # รอบที่สองของวันเดียวกัน = ไม่ซ้ำ
        assert len(await _cert_notifs(test_superadmin.id)) == 1
    finally:
        async with AsyncSessionLocal() as db:
            await db.execute(delete(Notification).where(Notification.type == "cert_expiring"))
            await db.commit()


async def test_daily_job_silent_when_far_or_no_domain(monkeypatch, test_superadmin) -> None:
    async def far() -> ServedCert:
        return ServedCert(datetime.now(timezone.utc) + timedelta(days=200), "GeoTrust", True)
    monkeypatch.setattr(public_cert, "served_cert", far)
    await scheduler._check_cert_expiry()

    async def none() -> None:
        return None
    monkeypatch.setattr(public_cert, "served_cert", none)
    await scheduler._check_cert_expiry()

    async def boom() -> None:
        raise ConnectionRefusedError()
    monkeypatch.setattr(public_cert, "served_cert", boom)
    await scheduler._check_cert_expiry()
    assert await _cert_notifs(test_superadmin.id) == []


async def test_daily_job_wrong_cert_alerts(monkeypatch, test_superadmin) -> None:
    async def wrong() -> ServedCert:
        return ServedCert(datetime.now(timezone.utc) + timedelta(days=700), "CDTI Local CA", False)
    monkeypatch.setattr(public_cert, "served_cert", wrong)
    monkeypatch.setattr(settings, "PUBLIC_DOMAIN", "bears.cdti.ac.th")

    async def fake_email(*a: object) -> None:
        return None
    monkeypatch.setattr(scheduler, "send_email", fake_email)
    async with AsyncSessionLocal() as db:
        await db.execute(delete(Notification).where(Notification.type == "cert_expiring"))
        await db.commit()
    try:
        await scheduler._check_cert_expiry()
        mine = await _cert_notifs(test_superadmin.id)
        assert len(mine) == 1 and "ไม่ได้ใช้ใบรับรองของโดเมน" in mine[0].message
    finally:
        async with AsyncSessionLocal() as db:
            await db.execute(delete(Notification).where(Notification.type == "cert_expiring"))
            await db.commit()
