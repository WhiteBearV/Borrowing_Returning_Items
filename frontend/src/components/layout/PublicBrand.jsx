// โลโก้เหนือกล่องฟอร์มของหน้าสาธารณะ (ล็อกอิน · สมัคร · ลืม/ตั้งรหัสผ่าน · ยืนยันอีเมล · ติดตั้งใบรับรอง) — แบบเดียวกับแถบบนในระบบ
export default function PublicBrand() {
  return (
    <p className="mb-6 flex items-center justify-center gap-2.5 text-lg font-semibold text-gray-900">
      <span aria-hidden="true" className="grid h-9 w-9 place-items-center rounded-lg bg-sun-400 text-lg font-bold text-primary-950">B</span>
      BEARS <span className="text-sm font-normal text-gray-500">ระบบยืม-คืนอุปกรณ์</span>
    </p>
  )
}
