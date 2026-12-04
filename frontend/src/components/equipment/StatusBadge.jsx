// ที่เดียวที่นิยามป้าย/สีสถานะอุปกรณ์ — เดิมนิยามซ้ำ 3 ที่ (EquipmentManagePage/EquipmentListPage/
// EquipmentDetailPage) คำไทยไม่ตรงกัน ("พร้อม" vs "พร้อมให้ยืม") ไฟล์อื่น import STATUS_LABEL จากที่นี่แทน
export const STATUS_LABEL = {
  available: 'พร้อมให้ยืม', borrowed: 'ถูกยืมอยู่', under_repair: 'ซ่อมอยู่',
  damaged: 'เสียหาย', retired: 'ปลดระวาง', unavailable: 'ไม่อนุญาตให้ยืม',
}
const STATUS_STYLE = {
  available: 'bg-st-ok-bg text-st-ok', borrowed: 'bg-st-info-bg text-st-info',
  under_repair: 'bg-st-wait-bg text-st-wait', damaged: 'bg-st-bad-bg text-st-bad',
  retired: 'bg-st-off-bg text-st-off', unavailable: 'bg-st-off-bg text-st-off',
}

// isCurrentlyBorrowed: equipment.status ฝั่ง backend ไม่เปลี่ยนเป็น "borrowed" ตอนถูกยืม (ยังเป็น "available"
// เหมือนเดิม แค่ quantity_available ลดลง) — ต้องส่ง flag จริงจาก is_currently_borrowed มาเอง ถ้าอยากโชว์ "ถูกยืมอยู่"
// isBorrowable: ของประจำห้อง (is_borrowable=false) ยืมไม่ได้เสมอไม่ว่า status คอลัมน์จะเป็นอะไร (เช่น "available"
// เพราะ import ไฟล์ทะเบียนใหม่เขียนทับ status แต่ไม่แตะ is_borrowable) — ต้องบังคับ badge เป็น "ไม่อนุญาตให้ยืม"
// ก่อนเช็ค isCurrentlyBorrowed เสมอ (ของประจำห้องไม่มีทางถูกยืมอยู่แล้วเพราะยืมไม่ได้ตั้งแต่ต้น)
export default function StatusBadge({ status, isCurrentlyBorrowed = false, isBorrowable = true }) {
  const key = !isBorrowable ? 'unavailable' : status === 'available' && isCurrentlyBorrowed ? 'borrowed' : status
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium before:h-1.5 before:w-1.5 before:rounded-full before:bg-current before:content-[''] ${STATUS_STYLE[key] ?? STATUS_STYLE.unavailable}`}>
      {STATUS_LABEL[key] ?? status}
    </span>
  )
}
