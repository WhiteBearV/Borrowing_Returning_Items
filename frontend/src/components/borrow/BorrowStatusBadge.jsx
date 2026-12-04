// ที่เดียวที่นิยามป้าย/สีสถานะคำขอยืม — เดิมนิยามซ้ำ 2 ที่ (AllBorrowsPage/MyBorrowsPage) คำไทยไม่ตรงกัน
// ("ปฏิเสธ" vs "ถูกปฏิเสธ") คนละคำศัพท์กับสถานะอุปกรณ์ (StatusBadge) จึงแยกไฟล์กัน ไม่ปนกัน
export const STATUS_LABEL = {
  pending: 'รออนุมัติ', approved: 'อนุมัติแล้ว', rejected: 'ถูกปฏิเสธ',
  cancelled: 'ยกเลิกแล้ว', completed: 'คืนครบแล้ว',
}
const STATUS_STYLE = {
  pending: 'bg-st-wait-bg text-st-wait', approved: 'bg-st-info-bg text-st-info',
  rejected: 'bg-st-bad-bg text-st-bad', cancelled: 'bg-st-off-bg text-st-off',
  completed: 'bg-st-ok-bg text-st-ok',
}

export default function BorrowStatusBadge({ status }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium before:h-1.5 before:w-1.5 before:rounded-full before:bg-current before:content-[''] ${STATUS_STYLE[status] ?? ''}`}>
      {STATUS_LABEL[status] ?? status}
    </span>
  )
}
