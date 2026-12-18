import { ADMIN, SUPERADMIN } from './role.js'

const STAFF_ROLES = [ADMIN, SUPERADMIN]

// พาไปหน้าที่เกี่ยวข้องกับคำขอที่แจ้งเตือนถึง — จุดเดียว ใช้ทั้งกระดิ่งและการกดแจ้งเตือนบนมือถือ (หน้า /go)
// new_request_admin / return_requested_admin ส่งให้แอดมินเท่านั้น (ดู borrow_service.py _notify)
// จึงพาไปหน้าที่ต้อง "ทำอะไรสักอย่าง" ตรงจุด ไม่ใช่หน้ารายการของตัวเอง
// overdue ส่งทั้งนักศึกษา (เรื่องคำขอตัวเอง) และแอดมิน (เรื่องคำขอของคนอื่น) ด้วย type เดียวกัน
// จึงต้องแยกตาม role ของคนที่กำลังดูอยู่ ไม่ใช่แยกตาม type อย่างเดียว
export const notificationTarget = (n, role) => {
  // ใบรับรองของโดเมนใกล้หมดอายุ (ส่งถึง superadmin เท่านั้น) — ไม่ผูกคำขอ พาไปการ์ดในหน้าตรวจสอบระบบ
  if (n.type === 'cert_expiring') return '/admin/system-check'
  if (!n.borrow_request_id) return null
  if (n.type === 'new_request_admin') return `/admin/borrow-requests?request=${n.borrow_request_id}`
  // BorrowRequestsPage (หน้า "อนุมัติคำขอ") ตอนนี้โชว์ทั้ง pending + แจ้งขอคืน + คำขอต่อเวลาในหน้าเดียว
  if (n.type === 'return_requested_admin') return `/admin/borrow-requests?request=${n.borrow_request_id}`
  if (n.type === 'renew_requested_admin') return `/admin/borrow-requests?request=${n.borrow_request_id}`
  // ใบยืมที่เซ็นแล้วแนบมากับคำขอที่อนุมัติไปแล้ว จึงอยู่หน้า "การยืมทั้งหมด" ไม่ใช่หน้ารออนุมัติ
  if (n.type === 'signed_form_uploaded') return `/admin/borrows?request=${n.borrow_request_id}`
  // ผู้ยืมได้รับแจ้งว่ารับของเรียบร้อย — พาไปหน้ารายการยืมของตัวเอง
  if (n.type === 'handover_done') return '/my-borrows'
  if (n.type === 'overdue' && STAFF_ROLES.includes(role)) return `/admin/borrows?request=${n.borrow_request_id}`
  return `/my-borrows?request=${n.borrow_request_id}`
}
