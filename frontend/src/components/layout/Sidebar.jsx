import { useEffect, useState } from 'react'
import { NavLink, useNavigate } from 'react-router-dom'
import { useAuthContext } from '../../context/AuthContext.jsx'
import { useCart } from '../../context/CartContext.jsx'
import ConfirmModal from '../common/ConfirmModal.jsx'
import { borrowApi } from '../../api/borrowApi.js'
import { isStaff, isSuperadmin, roleLabel } from '../../utils/role.js'

// ไอคอนเส้น 1.75 ชุดเดียวกันทั้งเมนู (ไม่ใช้อีโมจิ) — path ของ viewBox 24
const ICON = {
  home: 'M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-5h-6v5H5a1 1 0 0 1-1-1z',
  approve: 'M9 11l2 2 4-4M5 4h14v16H5z',
  history: 'M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
  bundle: 'M4 7h16v12H4zM9 7V5h6v2',
  qr: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2M14 18h6M18 14h2',
  user: 'M16 20v-1a4 4 0 0 0-8 0v1M12 12a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  chart: 'M5 20V10M12 20V4M19 20v-7',
  money: 'M12 3v18M16.5 7H10a2.5 2.5 0 0 0 0 5h4a2.5 2.5 0 0 1 0 5H7',
  doc: 'M6 3h9l3 3v15H6zM9 9h6M9 13h6M9 17h4',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19 12l2-1-2-4-2 .5-1.5-1L15 4h-6l-.5 2.5-1.5 1L5 7l-2 4 2 1v1.5L3 15l2 4 2-.5 1.5 1L9 22h6l.5-2.5 1.5-1 2 .5 2-4-2-1z',
  pulse: 'M3 12h4l3-7 4 14 3-7h4',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  cart: 'M4 5h2l2 10h10l2-7H7M9 20h.01M17 20h.01',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
}

const STUDENT_NAV = [
  { to: '/dashboard',  label: 'หน้าหลัก', icon: 'home' },
  { to: '/equipment',  label: 'อุปกรณ์', icon: 'search' },
  { to: '/borrow',     label: 'ตะกร้า', cart: true, icon: 'cart' },
  { to: '/my-borrows', label: 'คำขอของฉัน', icon: 'history' },
  { to: '/profile',    label: 'โปรไฟล์', icon: 'person' },
]

// รายการและลำดับเท่าเดิม — เพิ่มแค่หัวกลุ่ม (group) ตามที่ผู้ใช้อนุมัติ 3 ธ.ค. 69
const ADMIN_NAV = [
  { to: '/admin/dashboard',       label: 'Dashboard', icon: 'home' },
  { to: '/admin/borrow-requests', label: 'อนุมัติคำขอ', icon: 'approve', queue: true },
  { to: '/admin/borrows',         label: 'ประวัติการยืม', icon: 'history' },
  { to: '/admin/equipment',       label: 'จัดการอุปกรณ์', icon: 'box' },
  { to: '/admin/bundles',         label: 'ชุดอุปกรณ์', icon: 'bundle' },
  { to: '/admin/stocktake',       label: 'ตรวจครุภัณฑ์', icon: 'qr' },
  { to: '/admin/users',           label: 'จัดการผู้ใช้', icon: 'user', group: 'ผู้ใช้' },
  { to: '/admin/eligible-students', label: 'รายชื่อ นศ. ที่รับรอง', icon: 'list' },
  { to: '/admin/utilization',     label: 'สถิติความคุ้มค่า', icon: 'chart', group: 'รายงานและระบบ' },
  { to: '/admin/fines',           label: 'ค่าปรับ', icon: 'money' },
  { to: '/admin/audit',           label: 'ประวัติการใช้งาน', icon: 'doc' },
  { to: '/admin/change-requests', label: 'คำขอแก้ไขข้อมูล', icon: 'edit' },
  { to: '/admin/settings',        label: 'การตั้งค่า', icon: 'gear' },
  // เฉพาะผู้ดูแลระบบสูงสุด — ผู้ดูแลคลังเห็นเมนูแล้วกดไปเจอ 403 จะสับสนเปล่า ๆ
  { to: '/admin/system-check',    label: 'ตรวจสอบระบบ', superadminOnly: true, icon: 'pulse' },
  { to: '/equipment',             label: 'ยืมอุปกรณ์', icon: 'search', group: 'ยืมของเอง' },
  { to: '/borrow',                label: 'ตะกร้า', cart: true, icon: 'cart' },
  { to: '/admin/my-borrows',      label: 'คำขอยืมของฉัน', icon: 'history' },
  { to: '/profile',               label: 'โปรไฟล์', icon: 'person' },
]

const linkClass = ({ isActive }) =>
  `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors ${
    isActive
      ? 'bg-primary-50 text-primary-700 font-semibold'
      : 'text-gray-600 hover:bg-gray-100 hover:text-gray-900'
  }`

const NavIcon = ({ name }) => (
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
    strokeLinecap="round" strokeLinejoin="round" className="w-[18px] h-[18px] shrink-0" aria-hidden="true">
    <path d={ICON[name]} />
  </svg>
)

export default function Sidebar({ open, onClose }) {
  const { user, logout } = useAuthContext()
  const { cart } = useCart()
  const navigate = useNavigate()
  const staff = isStaff(user)
  const nav = (staff ? ADMIN_NAV : STUDENT_NAV)
    .filter((n) => !n.superadminOnly || isSuperadmin(user))
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false)
  const [queueCount, setQueueCount] = useState(0)

  // ตัวนับ "ถึงตาคุณ" ข้างเมนูอนุมัติคำขอ — ดึงตอนเปิดลิ้นชักเท่านั้น (เมนูเป็น overlay ไม่มีใครเห็นตอนปิด จึงไม่ต้อง poll)
  useEffect(() => {
    if (!open || !staff) return
    borrowApi.list({ needs_attention: true, page_size: 1 }).then((d) => setQueueCount(d.total ?? 0)).catch(() => {})
  }, [open, staff])

  const handleLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <>
      {/* Backdrop — แตะเพื่อปิด drawer (เมนูเป็น overlay เสมอ ทุกขนาดจอ) */}
      {open && (
        <div
          className="fixed inset-0 bg-primary-950/35 z-40"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`flex flex-col w-72 shrink-0 border-r border-gray-200 bg-gray-50 overflow-y-auto
        fixed inset-y-0 left-0 z-50 transform transition-transform duration-200 ease-in-out
        ${open ? 'translate-x-0 shadow-xl' : '-translate-x-full'}`}
      >
        {/* Logo */}
        <div className="px-4 py-4 border-b border-gray-200">
          <p className="flex items-center gap-2.5 font-semibold text-gray-900">
            <span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded-md bg-sun-400 text-[15px] font-bold text-primary-950">B</span>
            BEARS <span className="text-sm font-normal text-gray-500">ระบบยืม-คืนอุปกรณ์</span>
          </p>
          {user && (
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full mt-2 inline-block bg-sun-400 text-primary-950">
              {roleLabel(user.role)}
            </span>
          )}
        </div>

        {/* Nav links */}
        <nav className="flex-1 px-3 py-3 space-y-0.5">
          {nav.map(({ to, label, cart: showCart, icon, group, queue }) => {
            const count = showCart ? cart.length : queue ? queueCount : 0
            return (
            <div key={to}>
              {group && <p className="px-3 pt-4 pb-1 text-xs text-gray-500">{group}</p>}
              <NavLink to={to} className={linkClass} onClick={onClose}>
                <NavIcon name={icon} />
                {label}
                {count > 0 && (
                  <span className="ml-auto min-w-[22px] h-[22px] px-1.5 rounded-full bg-sun-400 text-primary-950 text-xs font-bold flex items-center justify-center"
                    aria-label={queue ? `${count} คำขอรอดำเนินการ` : `${count} รายการในตะกร้า`}>
                    {count > 99 ? '99+' : count}
                  </span>
                )}
              </NavLink>
            </div>
            )
          })}
        </nav>

        {/* User + logout */}
        <div className="px-4 py-4 border-t border-gray-200 space-y-1">
          <p className="text-sm font-medium text-gray-800 truncate">{user?.full_name}</p>
          <p className="text-xs text-gray-500 truncate">{user?.email}</p>
          {/* ปัญหาที่พบบ่อย — บนมือถือแถบบนไม่มีที่วางไอคอนนี้ จึงอยู่ในเมนูแทน */}
          <a href="/faq.html" target="_blank" rel="noopener"
            className="block py-2 text-sm text-primary-700 hover:underline">
            ปัญหาที่พบบ่อย
          </a>
          <button
            onClick={() => setShowLogoutConfirm(true)}
            className="w-full py-2 text-left text-sm text-red-600 hover:text-red-700"
          >
            ออกจากระบบ
          </button>
        </div>

        {showLogoutConfirm && (
          <ConfirmModal
            title="ออกจากระบบ"
            message="ต้องการออกจากระบบใช่หรือไม่?"
            confirmLabel="ออกจากระบบ"
            danger
            onConfirm={handleLogout}
            onCancel={() => setShowLogoutConfirm(false)}
          />
        )}
      </aside>
    </>
  )
}
