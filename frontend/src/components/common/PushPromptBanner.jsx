import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { pushApi } from '../../api/pushApi.js'
import { useAuthContext } from '../../context/AuthContext.jsx'
import { enablePush, isPushOn, pushSupport } from '../../utils/push.js'

const DISMISS_KEY = 'pushPromptDismissed' // ต่อเครื่อง — กดปิดแล้วไม่ถามอีก (เปิดเองได้ที่หน้าโปรไฟล์)

/** แถบชวนเปิดแจ้งเตือนบนแดชบอร์ด ขึ้นครั้งเดียวต่อเครื่อง */
export default function PushPromptBanner() {
  const { user } = useAuthContext()
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const support = pushSupport()

  useEffect(() => {
    let dismissed = false
    try { dismissed = localStorage.getItem(DISMISS_KEY) === '1' } catch { /* private mode */ }
    if (dismissed || !['ok', 'ios-install'].includes(support)) return
    Promise.all([pushApi.publicKey(), isPushOn()])
      .then(([, on]) => setShow(!on))
      .catch(() => {})
  }, [support])

  if (!show) return null

  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, '1') } catch { /* private mode */ }
    setShow(false)
  }
  const enable = async () => {
    setBusy(true)
    setError('')
    try {
      await enablePush(user.id)
      setShow(false)
    } catch (err) {
      setError(err?.response?.data?.detail || err?.message || 'เปิดแจ้งเตือนไม่สำเร็จ')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mb-6 rounded-xl border border-primary-200 bg-primary-50 px-4 py-3 text-sm text-primary-800">
      <p className="font-semibold">รับแจ้งเตือนบนมือถือไหม?</p>
      <p className="mt-1">อนุมัติแล้ว ใกล้ครบกำหนดคืน หรือเกินกำหนด จะเด้งขึ้นที่เครื่องนี้ทันที ไม่ต้องคอยเปิดเว็บ</p>
      {error && <p className="mt-2 text-red-600">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {support === 'ok' ? (
          <button type="button" onClick={enable} disabled={busy}
            className="rounded-full bg-primary-600 px-4 py-1.5 text-white font-semibold hover:bg-primary-700 disabled:opacity-50">
            {busy ? 'กำลังเปิด…' : 'เปิดแจ้งเตือน'}
          </button>
        ) : (
          <Link to="/profile" className="rounded-full bg-primary-600 px-4 py-1.5 text-white font-semibold hover:bg-primary-700">
            ดูวิธีเปิดบน iPhone
          </Link>
        )}
        <button type="button" onClick={dismiss} className="rounded-full px-4 py-1.5 text-primary-700 hover:bg-primary-100">
          ไม่ตอนนี้
        </button>
      </div>
    </div>
  )
}
