import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

// ชื่อแท็บเบราว์เซอร์ตามหน้า — เปิดหลายแท็บแล้วแยกออก ประวัติเบราว์เซอร์อ่านรู้เรื่อง
const TITLES = {
  '/login': 'เข้าสู่ระบบ',
  '/register': 'ลงทะเบียน',
  '/verify-email': 'ยืนยันอีเมล',
  '/install-cert': 'ติดตั้งใบรับรอง',
  '/forgot-password': 'ลืมรหัสผ่าน',
  '/reset-password': 'ตั้งรหัสผ่านใหม่',
  '/dashboard': 'หน้าหลัก',
  '/equipment': 'อุปกรณ์',
  '/borrow': 'ตะกร้า',
  '/my-borrows': 'คำขอของฉัน',
  '/profile': 'โปรไฟล์',
  '/admin/dashboard': 'วันนี้ที่เคาน์เตอร์',
  '/admin/equipment': 'จัดการอุปกรณ์',
  '/admin/bundles': 'ชุดอุปกรณ์',
  '/admin/borrow-requests': 'อนุมัติคำขอ',
  '/admin/borrows': 'ประวัติการยืม',
  '/admin/utilization': 'สถิติความคุ้มค่า',
  '/admin/fines': 'ค่าปรับ',
  '/admin/my-borrows': 'คำขอยืมของฉัน',
  '/admin/users': 'จัดการผู้ใช้',
  '/admin/eligible-students': 'รายชื่อนักศึกษาที่รับรอง',
  '/admin/audit': 'ประวัติการใช้งาน',
  '/admin/stocktake': 'ตรวจครุภัณฑ์',
  '/admin/change-requests': 'คำขอแก้ไขข้อมูล',
  '/admin/settings': 'การตั้งค่า',
  '/admin/system-check': 'ตรวจสอบระบบ',
}
const APP = 'BEARS ระบบยืม-คืนอุปกรณ์'

export default function PageTitle() {
  const { pathname } = useLocation()
  useEffect(() => {
    const page = TITLES[pathname] ?? (pathname.startsWith('/equipment/') ? 'รายละเอียดอุปกรณ์' : null)
    document.title = page ? `${page} · BEARS` : APP
  }, [pathname])
  return null
}
