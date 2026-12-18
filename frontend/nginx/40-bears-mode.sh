#!/bin/sh
# เลือกโหมด nginx ตอนเริ่ม container (17 ธ.ค. 69)
#   SERVER_NAME ว่าง                 → โหมดปกติ (เหมือนก่อนมีโดเมน ทุกอย่าง)
#   SERVER_NAME=bears.cdti.ac.th     → โหมดโดเมน (ต้องมีใบจริงที่ /etc/nginx/certs/public/)
# ตั้งโหมดโดเมนไม่สำเร็จด้วยเหตุใดก็ตาม (ชื่อผิดรูปแบบ/ไม่มีใบ/ใบเสีย) → ถอยกลับโหมดปกติ เว็บต้องไม่ล่มเพราะเรื่องนี้
set -u
CONF=/etc/nginx/conf.d/default.conf
SRC=/etc/nginx/bears
HTML=/usr/share/nginx/html
PUB=/etc/nginx/certs/public
name="${SERVER_NAME:-}"

plain() {
    cp "$SRC/mode-plain.conf" "$CONF"
    rm -f "$HTML/_bears_probe.html"
    echo "[bears] โหมดปกติ (ไม่ redirect) $1"
}

if [ -z "$name" ]; then
    plain "— ไม่ได้ตั้ง SERVER_NAME"
    exit 0
fi
if ! echo "$name" | grep -Eq '^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$'; then
    plain "— SERVER_NAME รูปแบบไม่ถูกต้อง: $name"
    exit 0
fi
if [ ! -s "$PUB/fullchain.pem" ] || [ ! -s "$PUB/privkey.pem" ]; then
    plain "— ไม่พบใบรับรองที่ $PUB (fullchain.pem/privkey.pem) ดู install-public-cert.sh"
    exit 0
fi

sed "s/__SERVER_NAME__/$name/g" "$SRC/mode-domain.conf.template" > "$CONF"
sed "s/__SERVER_NAME__/$name/g" "$SRC/probe.html.template" > "$HTML/_bears_probe.html"
if ! nginx -t >/dev/null 2>&1; then
    nginx -t 2>&1 | sed 's/^/[bears] /'
    plain "— config โหมดโดเมนไม่ผ่าน nginx -t (ใบรับรองเสีย/ไม่ตรงกุญแจ?)"
    exit 0
fi
echo "[bears] โหมดโดเมน: $name (ชื่ออื่น/IP → หน้าตรวจทาง → https://$name)"
