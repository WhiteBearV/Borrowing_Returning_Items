import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { pushApi } from '../../api/pushApi.js'
import { useAuthContext } from '../../context/AuthContext.jsx'
import { disablePush, enablePush, isPushOn, pushSupport } from '../../utils/push.js'

/** การ์ดเปิด/ปิดแจ้งเตือนบนเครื่องนี้ (หน้าโปรไฟล์ ทุกระดับสิทธิ์) — เซิร์ฟเวอร์ไม่ได้ตั้งกุญแจ = ไม่แสดงเลย */
export default function PushSettingsCard() {
  const { user } = useAuthContext()
  const [available, setAvailable] = useState(false)
  const [on, setOn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const support = pushSupport()

  useEffect(() => {
    pushApi.publicKey().then(() => setAvailable(true)).catch(() => setAvailable(false))
    isPushOn().then(setOn).catch(() => {})
  }, [])

  if (!available) return null

  const toggle = async () => {
    setBusy(true)
    setError('')
    try {
      if (on) await disablePush()
      else await enablePush(user.id)
      setOn(!on)
    } catch (err) {
      setError(err?.response?.data?.detail || err?.message || 'ตั้งค่าแจ้งเตือนไม่สำเร็จ')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-6 bg-white rounded-xl border border-gray-200 shadow-sm p-6 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-semibold text-gray-800">แจ้งเตือนบนเครื่องนี้</p>
          <p className="text-xs text-gray-500 mt-0.5">แจ้งเมื่อคำขออนุมัติ ใกล้ครบกำหนดคืน เกินกำหนด และเรื่องอื่น ๆ แม้ไม่ได้เปิดเว็บอยู่</p>
        </div>
        {support === 'ok' && (
          <button type="button" role="switch" aria-checked={on} disabled={busy} onClick={toggle}
            className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50 ${on ? 'bg-primary-600' : 'bg-gray-300'}`}>
            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : 'translate-x-0.5'}`} />
          </button>
        )}
      </div>

      {support === 'ios-install' && (
        <ol className="list-decimal pl-5 text-sm text-gray-700 space-y-1">
          <li>เปิดหน้านี้ด้วย Safari แล้วกดปุ่มแชร์ (สี่เหลี่ยมมีลูกศรชี้ขึ้น)</li>
          <li>เลือก "เพิ่มไปยังหน้าจอโฮม" แล้วกด "เพิ่ม"</li>
          <li>เปิดแอป BEARS จากหน้าจอโฮม เข้าหน้าโปรไฟล์ แล้วเปิดสวิตช์นี้</li>
          <li className="text-gray-500">ต้องใช้ iOS 16.4 ขึ้นไป และติดตั้งใบรับรองของเว็บก่อน (<Link to="/install-cert" className="text-primary-600 underline">วิธีติดตั้ง</Link>)</li>
        </ol>
      )}
      {support === 'insecure' && (
        <p className="text-sm text-amber-700">
          เครื่องนี้ยังไม่เชื่อถือใบรับรองของเว็บ จึงเปิดแจ้งเตือนไม่ได้ <Link to="/install-cert" className="underline">ติดตั้งใบรับรอง</Link>
        </p>
      )}
      {support === 'denied' && (
        <p className="text-sm text-amber-700">เครื่องนี้บล็อกการแจ้งเตือนของเว็บนี้ไว้ เปิดได้ที่การตั้งค่าของเบราว์เซอร์ (ไอคอนแม่กุญแจหน้าที่อยู่เว็บ)</p>
      )}
      {support === 'unsupported' && <p className="text-sm text-gray-500">เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน ลองใช้ Chrome, Edge, Firefox หรือ Safari</p>}
      {support === 'ok' && on && <p className="text-xs text-gray-500">ออกจากระบบแล้วเครื่องนี้จะหยุดรับแจ้งเตือนทันที</p>}
      {error && <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
    </div>
  )
}
