import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { notificationApi } from '../../api/notificationApi.js'
import { useAuthContext } from '../../context/AuthContext.jsx'
import { notificationTarget } from '../../utils/notificationLink.js'
import { isStaff } from '../../utils/role.js'

function timeAgo(iso) {
  const min = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'เมื่อสักครู่'
  if (min < 60) return `${min} นาทีที่แล้ว`
  const hr = Math.floor(min / 60)
  if (hr < 24) return `${hr} ชม.ที่แล้ว`
  return `${Math.floor(hr / 24)} วันที่แล้ว`
}

// ไฟล์เสียงอยู่ที่ frontend/public/notification.wav — เบราว์เซอร์อาจบล็อก autoplay
// จนกว่าจะมี user gesture บนหน้า (login ก็นับ) เงียบไว้ถ้ายัง unlock ไม่ได้ ไม่ทำให้ bell พัง
function beep() {
  new Audio('/notification.wav').play().catch(() => {})
}

export default function NotificationBell() {
  const { user } = useAuthContext()
  const navigate = useNavigate()
  const [items, setItems] = useState([])
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 0, left: 0 })
  const boxRef = useRef(null)
  const dropdownRef = useRef(null)
  const seenIds = useRef(null) // null = ยังไม่โหลดรอบแรก

  useEffect(() => {
    const load = () => notificationApi.listMine({ page: 1, page_size: 20 }).then((data) => {
      const list = data.items ?? []
      const unreadIds = list.filter((n) => !n.is_read).map((n) => n.id)
      if (seenIds.current === null) {
        // รอบแรกที่โหลด: จำ backlog เดิมไว้เฉยๆ ไม่ดัง กันเสียงดังทันทีตอนเปิดหน้า
        seenIds.current = new Set(unreadIds)
      } else {
        // ไม่ดังกับแจ้งเตือนจากสิ่งที่ผู้ใช้เพิ่งกดเอง (ส่งคำขอ) — เสียงไว้บอกเรื่องที่คนอื่นทำ (18 ธ.ค. 69)
        const hasNew = list.some((n) => !n.is_read && !seenIds.current.has(n.id) && n.type !== 'request_submitted')
        if (hasNew) beep()
        seenIds.current = new Set(unreadIds)
      }
      setItems(list)
    })
    load()
    // ponytail: poll แทน websocket — เดิม 10s รู้สึกหน่วงตอนรอแจ้งเตือนคืนของ/ขอคืน ลดเหลือ 4s
    // (backend เขียน notification ทันทีเมื่อ action เกิด ไม่มี lag ฝั่ง backend เลย เช็คแล้ว)
    // แท็บที่ไม่ได้เปิดดูอยู่: เจ้าหน้าที่ยัง poll ต่อ (ต้องได้ยินเสียงแจ้งเตือนแม้อยู่แท็บอื่น) ผู้ยืมไม่มีเสียง หยุดได้
    const id = setInterval(() => { if (!document.hidden || isStaff(user)) load() }, 4000)
    return () => clearInterval(id)
  }, [user])

  useEffect(() => {
    const onClickOutside = (e) => {
      if (
        boxRef.current && !boxRef.current.contains(e.target) &&
        dropdownRef.current && !dropdownRef.current.contains(e.target)
      ) setOpen(false)
    }
    document.addEventListener('mousedown', onClickOutside)
    return () => document.removeEventListener('mousedown', onClickOutside)
  }, [])

  // dropdown ต้อง portal ออกไปที่ document.body เพราะ sidebar ที่ครอบอยู่มี
  // overflow-y-auto + transform (drawer มือถือ) ซึ่งตัดขอบ/เลื่อนตำแหน่ง absolute ผิดที่
  // ตำแหน่งจึงต้องคำนวณเองจาก bounding rect ของปุ่มกระดิ่งแทนการอิง relative wrapper
  const DROPDOWN_WIDTH = 288 // w-72
  const reposition = () => {
    if (!boxRef.current) return
    const r = boxRef.current.getBoundingClientRect()
    // ปุ่มอยู่มุมขวาบน header เสมอ — ชิดขวาปุ่มไว้ก่อน แล้ว clamp กันล้นขอบซ้าย/ขวาของจอ
    // (เดิมอิง left ของปุ่มตรงๆ ใช้ได้ตอนกระดิ่งอยู่ใน sidebar ฝั่งซ้าย พอย้ายมาไว้ขวา header
    // dropdown กว้าง 288px เลยทะลุขอบจอขวาไปเกือบหมด อ่านไม่ออก)
    const left = Math.max(8, Math.min(r.right - DROPDOWN_WIDTH, window.innerWidth - DROPDOWN_WIDTH - 8))
    setPos({ top: r.bottom + 8, left })
  }

  useEffect(() => {
    if (!open) return
    reposition()
    window.addEventListener('resize', reposition)
    return () => window.removeEventListener('resize', reposition)
  }, [open])

  const unread = items.filter((n) => !n.is_read).length

  const markAllRead = async () => {
    await notificationApi.markAllRead()
    setItems((prev) => prev.map((n) => ({ ...n, is_read: true })))
  }

  const handleClick = async (n) => {
    if (!n.is_read) {
      await notificationApi.markRead(n.id)
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)))
    }
    const target = notificationTarget(n, user?.role)
    if (target) {
      setOpen(false)
      navigate(target)
    }
  }

  return (
    <div className="relative" ref={boxRef}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="relative rounded-lg p-2 text-primary-100 hover:bg-white/10 hover:text-white"
        aria-label={unread > 0 ? `การแจ้งเตือน ยังไม่อ่าน ${unread}` : 'การแจ้งเตือน'}
      >
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75"
          strokeLinecap="round" strokeLinejoin="round" className="w-5 h-5" aria-hidden="true">
          <path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" />
        </svg>
        {unread > 0 && (
          <span className="absolute top-0.5 right-0 min-w-[18px] h-[18px] px-1 rounded-full bg-sun-400 text-primary-950 text-[11px] font-bold leading-none flex items-center justify-center ring-2 ring-primary-900">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && createPortal(
        <div
          ref={dropdownRef}
          style={{ top: pos.top, left: pos.left }}
          className="fixed w-72 max-h-96 overflow-y-auto rounded-xl border border-gray-200 bg-white shadow-lg z-50"
        >
          <div className="flex items-center justify-between px-3 py-2 border-b border-gray-100">
            <p className="text-xs font-semibold text-gray-500">การแจ้งเตือน</p>
            {unread > 0 && (
              <button onClick={markAllRead} className="text-xs text-primary-600 hover:underline">
                ทำเครื่องหมายว่าอ่านแล้วทั้งหมด
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="px-3 py-4 text-sm text-gray-400 text-center">ไม่มีการแจ้งเตือน</p>
          ) : (
            items.map((n) => (
              <button
                key={n.id}
                onClick={() => handleClick(n)}
                className={`block w-full text-left px-3 py-2 text-xs border-b border-gray-50 hover:bg-gray-50 ${
                  n.is_read ? 'text-gray-400' : 'text-gray-800 bg-primary-50/40'
                }`}
              >
                <p>{n.message}</p>
                <p className="mt-0.5 text-[10px] text-gray-400">{timeAgo(n.sent_at)}</p>
              </button>
            ))
          )}
        </div>,
        document.body
      )}
    </div>
  )
}
