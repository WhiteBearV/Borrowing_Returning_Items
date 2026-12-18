import os
from zoneinfo import ZoneInfo

from pydantic_settings import BaseSettings, SettingsConfigDict

# เวลาใน DB เก็บเป็น UTC เสมอ — โซนนี้ใช้ตอนแสดงผล/ตัดช่วงวันในเอกสาร (ใช้ในคณะเดียว hardcode พอ)
TZ = ZoneInfo("Asia/Bangkok")

# ชี้ backend/.env แบบ absolute — สคริปต์ใน scripts/ รันจาก cwd ไหนก็เจอ .env เหมือนกัน
BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=os.path.join(BACKEND_DIR, ".env"),
        env_file_encoding="utf-8",
        # ไม่งั้นคีย์ที่ไม่ใช่ของ backend ใน .env (POSTGRES_*, PYTEST_ALLOW_DB, ฯลฯ)
        # ทำให้แอปไม่ยอมบูตทั้งระบบ ทั้งที่ค่าที่จำเป็นครบอยู่แล้ว
        extra="ignore",
    )

    # Database
    DATABASE_URL: str

    # JWT
    SECRET_KEY: str
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # Email
    ENABLE_EMAIL: bool = False  # ปิดการส่งอีเมลทั้งระบบไว้ก่อน ตั้ง true ตอนพร้อม SMTP จริง
    MAIL_USERNAME: str = ""
    MAIL_PASSWORD: str = ""
    MAIL_FROM: str = ""
    MAIL_PORT: int = 587
    MAIL_SERVER: str = "smtp.gmail.com"
    MAIL_STARTTLS: bool = True
    MAIL_SSL_TLS: bool = False
    FEEDBACK_EMAIL: str = "verapat056@gmail.com"  # ปุ่ม "แจ้งปัญหา/ข้อเสนอแนะ" ส่งมาที่นี่ (3 พ.ย. 69)

    # App
    APP_BASE_URL: str = "http://localhost:8000"
    FRONTEND_URL: str = "http://localhost:5173"
    UPLOAD_DIR: str = "./uploads"
    # ต้องอยู่นอก UPLOAD_DIR — main.py mount UPLOAD_DIR เป็น StaticFiles แบบไม่มี auth
    # ไฟล์ที่นี่คือทะเบียนครุภัณฑ์ทั้งคณะที่แอดมินอัปมา ห้ามให้โหลดได้จากภายนอก
    # ponytail: ไม่ต้อง mount volume — ไฟล์อยู่แค่ช่วง preview→commit รีสตาร์ตแล้วอัปใหม่ได้
    IMPORT_DIR: str = "./import_tmp"
    # ใบยืมที่ผู้ยืมเซ็นชื่อแล้ว — มีลายเซ็น + ชื่อ + รหัสประจำตัวอยู่ในไฟล์ (ข้อมูลส่วนบุคคลตาม PDPA)
    # ต้องอยู่นอก UPLOAD_DIR เพราะ UPLOAD_DIR ถูก mount เป็น StaticFiles ที่ใครรู้ URL ก็เปิดได้
    # เข้าถึงได้ทางเดียวคือ GET /borrow-requests/{id}/signed-form ที่ตรวจสิทธิ์ก่อนส่งไฟล์
    PRIVATE_UPLOAD_DIR: str = "./private_uploads"
    # ไฟล์สถานะที่ scripts/offsite_backup.sh เขียน (prod mount /var/backups/eqb-status อ่านอย่างเดียว) — การ์ดหน้าตรวจสอบระบบ
    BACKUP_STATUS_DIR: str = "./backup_status"
    ALLOWED_EMAIL_DOMAINS: str = "cdti.ac.th"
    # ใบรับรองสำหรับประทับตราดิจิทัลบนใบยืม/ใบคืน PDF (E-sign, 16 พ.ย. 69) — สร้างด้วย ./gen-signing-cert.sh
    # ว่าง/หาไฟล์ไม่เจอ = ออก PDF แบบไม่ประทับตรา (เอกสารต้องออกได้เสมอ) · ห้าม commit ไฟล์ key
    SIGNING_CERT_PATH: str = ""
    SIGNING_KEY_PATH: str = ""
    # container ค้นหาด้วยรูป (vision/) — ว่าง = ปิดฟีเจอร์ (ปุ่มค้นด้วยรูปตอบ 503) · prod ตั้งใน docker-compose.prod.yml
    VISION_URL: str = ""
    # แจ้งเตือนบนมือถือ (Web Push) — สร้างด้วย `python scripts/gen_vapid_keys.py` · ว่าง = ปิดฟีเจอร์ (GET /push/public-key ตอบ 503)
    # Dev กับ Prod ต้องคนละชุด · ห้าม commit private key
    VAPID_PUBLIC_KEY: str = ""
    VAPID_PRIVATE_KEY: str = ""
    VAPID_SUBJECT: str = "mailto:fdtasset@cdti.ac.th"
    # โดเมนหลักของเว็บ (= SERVER_NAME ของ nginx) — ว่าง = ไม่ตรวจวันหมดอายุใบรับรอง (Dev)
    # CERT_CHECK_ADDR = ที่อยู่ nginx ภายในเครือข่าย docker ที่จะเปิด TLS ไปขอดูใบที่เสิร์ฟจริง
    PUBLIC_DOMAIN: str = ""
    CERT_CHECK_ADDR: str = "frontend:443"

    # Dev
    DEV_AUTO_VERIFY_EMAIL: bool = False  # ต้องตั้งชัดเจน ห้าม True ใน production
    # ยอมให้ pytest รันกับ DB ที่ชื่อไม่ได้ลงท้าย _test (เทสต์ลบข้อมูลทิ้ง — ดู tests/conftest.py)
    # ตั้งไว้เฉพาะ backend/.env ของเครื่อง dev เท่านั้น prod ไม่มีไฟล์นี้ใน image อยู่แล้ว
    PYTEST_ALLOW_DB: bool = False


    @property
    def allowed_email_domains_list(self) -> list[str]:
        return [d.strip() for d in self.ALLOWED_EMAIL_DOMAINS.split(",")]


settings = Settings()
