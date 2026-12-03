import { useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { notificationApi } from '../api/notificationApi.js'
import { useAuthContext } from '../context/AuthContext.jsx'
import { notificationTarget } from '../utils/notificationLink.js'
import { isStaff } from '../utils/role.js'

/** ปลายทางเมื่อกดแจ้งเตือนบนมือถือ (sw.js) — ทำเครื่องหมายว่าอ่านแล้ว แล้วพาไปหน้าเดียวกับที่กระดิ่งพาไป */
export default function GoNotificationPage() {
  const [params] = useSearchParams()
  const { user } = useAuthContext()
  const navigate = useNavigate()

  useEffect(() => {
    const id = params.get('n')
    if (id) notificationApi.markRead(id).catch(() => {})
    const target = notificationTarget(
      { type: params.get('type'), borrow_request_id: params.get('request') || null }, user?.role,
    )
    navigate(target || (isStaff(user) ? '/admin/dashboard' : '/dashboard'), { replace: true })
  }, [params, user, navigate])

  return null
}
