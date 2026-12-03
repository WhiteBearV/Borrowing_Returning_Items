"""สร้างกุญแจ VAPID สำหรับแจ้งเตือนบนมือถือ (Web Push) — พิมพ์ 2 บรรทัดให้วางต่อท้าย .env

    python scripts/gen_vapid_keys.py >> .env

Dev กับ Prod ต้องคนละชุด · เปลี่ยนกุญแจ = ทุกเครื่องที่เคยเปิดรับต้องกดเปิดใหม่ · ห้าม commit private key
"""
import base64

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


if __name__ == "__main__":
    key = ec.generate_private_key(ec.SECP256R1())
    priv = key.private_numbers().private_value.to_bytes(32, "big")
    pub = key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    print(f"VAPID_PUBLIC_KEY={_b64(pub)}")
    print(f"VAPID_PRIVATE_KEY={_b64(priv)}")
