#!/usr/bin/env bash
# ติดตั้ง/ต่ออายุใบรับรองจริงของโดเมน (เช่น *.cdti.ac.th จาก IT) จากไฟล์ .pfx — 17 ธ.ค. 69
#
# ใช้บนเครื่อง Prod ในโฟลเดอร์โปรเจกต์:
#   ./install-public-cert.sh <ไฟล์.pfx> <ไฟล์รหัสผ่าน.txt>
#
# ทำอะไร:
#   1. แตก .pfx → certs/public/fullchain.pem (ใบโดเมน + ใบกลาง ไม่รวมใบราก) + privkey.pem (สิทธิ์ 600)
#   2. ตรวจ: กุญแจตรงกับใบ · ลำดับใบผ่าน · ใบครอบ SERVER_NAME ใน .env · ยังไม่หมดอายุ
#   3. สร้าง container nginx ใหม่ (ตัวเลือกโหมดอ่านใบตอนเริ่ม) แล้วเช็คว่าเสิร์ฟใบใหม่จริง
#   ตรวจไม่ผ่านข้อใด = หยุด ไม่แตะใบเดิมที่ใช้อยู่ · ใบเดิมสำรองไว้ที่ certs/public/backup-<เวลา>/
#
# ไฟล์ .pfx มีกุญแจของทั้งโดเมน: อย่าวางไว้ในโฟลเดอร์ git · ห้าม commit (ดู .gitignore)
set -euo pipefail

PFX="${1:?ใช้: $0 <ไฟล์.pfx> <ไฟล์รหัสผ่าน.txt>}"
PASS="${2:?ใช้: $0 <ไฟล์.pfx> <ไฟล์รหัสผ่าน.txt>}"
cd "$(dirname "$0")"
DEST=certs/public
COMPOSE="docker compose -f docker-compose.prod.yml"

NAME=$(grep -E '^SERVER_NAME=' .env 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '"'"'"' ' || true)
[ -n "$NAME" ] || { echo "✗ ยังไม่ได้ตั้ง SERVER_NAME ใน .env (เช่น SERVER_NAME=bears.cdti.ac.th)"; exit 1; }

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
chmod 700 "$WORK"

# .pfx ที่ export จาก Windows ใช้ RC2/3DES — OpenSSL 3 ต้อง -legacy (ลองแบบปกติก่อน)
extract() { openssl pkcs12 "$@" -in "$PFX" -passin file:"$PASS" 2>/dev/null; }
if ! extract -nokeys -out "$WORK/all.pem"; then
    extract -legacy -nokeys -out "$WORK/all.pem" || { echo "✗ เปิด .pfx ไม่ได้ (รหัสผ่านผิด?)"; exit 1; }
    LEGACY=-legacy
else
    LEGACY=
fi
extract $LEGACY -nocerts -nodes -out "$WORK/key.pem"
chmod 600 "$WORK/key.pem"

# แยกใบทีละใบ → ใบโดเมน (ไม่ใช่ CA) + ใบกลาง (CA ที่ไม่ได้เซ็นตัวเอง) · ทิ้งใบราก
awk '/BEGIN CERT/{n++} n{print > ("'"$WORK"'/part-" n ".pem")}' "$WORK/all.pem"
LEAF=""; : > "$WORK/intermediates.crt"
for c in "$WORK"/part-*.pem; do
    subj=$(openssl x509 -in "$c" -noout -subject -nameopt RFC2253)
    iss=$(openssl x509 -in "$c" -noout -issuer -nameopt RFC2253)
    if openssl x509 -in "$c" -noout -ext basicConstraints 2>/dev/null | grep -q "CA:TRUE"; then
        [ "${subj#subject=}" = "${iss#issuer=}" ] || cat "$c" >> "$WORK/intermediates.crt"   # ใบกลาง
    else
        LEAF="$c"
    fi
done
[ -n "$LEAF" ] || { echo "✗ ไม่พบใบของโดเมนใน .pfx"; exit 1; }

[ "$(openssl x509 -in "$LEAF" -noout -pubkey | openssl sha256)" = "$(openssl pkey -in "$WORK/key.pem" -pubout | openssl sha256)" ] \
    || { echo "✗ กุญแจไม่ตรงกับใบรับรอง"; exit 1; }
openssl verify -untrusted "$WORK/intermediates.crt" "$LEAF" >/dev/null || { echo "✗ ลำดับใบรับรองไม่ผ่าน"; exit 1; }
openssl x509 -in "$LEAF" -noout -checkhost "$NAME" | grep -q "does match" \
    || { echo "✗ ใบนี้ไม่ครอบ $NAME"; openssl x509 -in "$LEAF" -noout -ext subjectAltName; exit 1; }
openssl x509 -in "$LEAF" -noout -checkend 0 >/dev/null || { echo "✗ ใบนี้หมดอายุแล้ว"; exit 1; }

mkdir -p "$DEST"
chmod 700 "$DEST"
if [ -f "$DEST/fullchain.pem" ]; then
    BK="$DEST/backup-$(date +%Y%m%d-%H%M%S)"
    mkdir -p "$BK" && cp -p "$DEST/fullchain.pem" "$DEST/privkey.pem" "$BK/"
    echo "• ใบเดิมสำรองไว้ที่ $BK"
fi
cat "$LEAF" "$WORK/intermediates.crt" > "$DEST/fullchain.pem.new"
install -m 600 "$WORK/key.pem" "$DEST/privkey.pem.new"
chmod 644 "$DEST/fullchain.pem.new"
mv "$DEST/fullchain.pem.new" "$DEST/fullchain.pem"
mv "$DEST/privkey.pem.new" "$DEST/privkey.pem"

echo "• ใบรับรอง: $(openssl x509 -in "$LEAF" -noout -subject)"
echo "• หมดอายุ: $(openssl x509 -in "$LEAF" -noout -enddate | cut -d= -f2)"

$COMPOSE up -d --no-deps --force-recreate frontend
sleep 3
$COMPOSE logs --tail=20 frontend | grep '\[bears\]' || true
SERVED=$(echo | openssl s_client -connect "${CHECK_ADDR:-127.0.0.1:443}" -servername "$NAME" 2>/dev/null | openssl x509 -noout -fingerprint -sha256 || true)
WANT=$(openssl x509 -in "$LEAF" -noout -fingerprint -sha256)
if [ "$SERVED" = "$WANT" ]; then
    echo "✓ nginx เสิร์ฟใบใหม่สำหรับ $NAME แล้ว"
else
    echo "✗ nginx ยังไม่ได้เสิร์ฟใบใหม่ — ดู: $COMPOSE logs frontend"
    exit 1
fi
