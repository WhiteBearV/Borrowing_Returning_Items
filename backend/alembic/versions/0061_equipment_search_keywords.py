"""คำค้นภาษาอังกฤษของอุปกรณ์ (search_keywords) — 30 พ.ย. 69

ค้นด้วยรูป (SigLIP2) เข้าใจข้อความอังกฤษเป็นหลัก รุ่นที่ชื่อไทยล้วนจึงค้นเจอยาก · ช่องค้นหาเดิมก็พิมพ์อังกฤษไม่เจอของชื่อไทย
→ เก็บคำค้นระดับรุ่น (ตั้งที่หน่วยไหน = ทั้งรุ่น) ใช้ทั้งช่องค้นหา ตัวแนะนำ และข้อความเทียบในค้นด้วยรูป

Revision ID: 0061
Revises: 0060
"""
import sqlalchemy as sa
from alembic import op

revision = "0061"
down_revision = "0060"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("equipment", sa.Column("search_keywords", sa.String(255), nullable=True))


def downgrade() -> None:
    op.drop_column("equipment", "search_keywords")
