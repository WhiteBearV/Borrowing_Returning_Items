import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { authApi } from '../api/authApi.js'
import PublicBrand from '../components/layout/PublicBrand.jsx'

const MAJORS = [
  { value: 'comp_eng', label: 'วิศวกรรมคอมพิวเตอร์' },
  { value: 'digital_design', label: 'ออกแบบดิจิทัล' },
]

const TITLES = ['นาย', 'นาง', 'นางสาว']

// หลักสูตร — ระบบตัดสินจากหลักที่ 3 ของรหัสเอง (backend: study_year.is_transfer_student_id) ผู้สมัครเลือกได้แค่จำนวนปีเทียบโอน
const TRANSFER_YEARS = [2, 3, 4]

export default function RegisterPage() {
  const [form, setForm] = useState({
    title: '',
    first_name: '',
    last_name: '',
    student_id: '',
    email: '',
    phone: '',
    password: '',
    confirm_password: '',
    major: '',
    pdpa_consent: false,
    study_years: 4,
  })
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [loading, setLoading] = useState(false)
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  // พรีวิวปีการศึกษา/ชั้นปีใต้ช่องรหัสนักศึกษา (เฟส 10) — คำนวณจากรหัสอย่างเดียว ไม่ค้นรายชื่อ
  const [yearPreview, setYearPreview] = useState(null)

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value })

  useEffect(() => {
    const sid = form.student_id.trim()
    if (!/^\d{10}$/.test(sid)) { setYearPreview(null); return }
    let cancelled = false
    authApi.studyYearPreview(sid, form.study_years).then((p) => { if (!cancelled) setYearPreview(p) }).catch(() => { if (!cancelled) setYearPreview(null) })
    return () => { cancelled = true }
  }, [form.student_id, form.study_years])

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    if (form.password !== form.confirm_password) {
      setError('รหัสผ่านทั้งสองช่องไม่ตรงกัน')
      return
    }
    setLoading(true)
    try {
      const result = await authApi.register({
        full_name: `${form.title} ${form.first_name.trim()} ${form.last_name.trim()}`.trim(),
        student_id: form.student_id.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        password: form.password,
        pdpa_consent: form.pdpa_consent,
        major: form.major,
        study_years: Number(form.study_years),  // backend ใช้เฉพาะเมื่อรหัสเป็นเทียบโอน
      })
      setSuccess(result ?? {})
    } catch (err) {
      // detail อาจเป็น string (HTTPException) หรือ array ของ Pydantic error object (validation error)
      const detail = err.response?.data?.detail
      setError(Array.isArray(detail) ? detail.map((d) => d.msg).join(', ') : (detail ?? 'ลงทะเบียนไม่สำเร็จ'))
    } finally {
      setLoading(false)
    }
  }

  if (success) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 px-4">
        <PublicBrand />
        <div className="w-full max-w-sm bg-white rounded-xl border border-gray-200 p-8 text-center">
          {/* บอกขั้นถัดไปตามสถานะจริงของบัญชี — เดิมบอกให้เช็คอีเมลเสมอ ผู้สมัครที่ต้องรออนุมัติไม่รู้ตัว (R5-02) */}
          <div className="text-4xl mb-4">{success.email_verified ? '✅' : '📧'}</div>
          <h2 className="text-xl font-semibold text-gray-900 mb-2">
            {success.email_verified ? 'ลงทะเบียนสำเร็จ' : 'ตรวจสอบอีเมลของคุณ'}
          </h2>
          {!success.email_verified && (
            <p className="text-sm text-gray-500 mb-3">
              เราส่งลิงก์ยืนยันไปที่ <span className="font-medium text-gray-700">{form.email}</span> แล้ว
              กดลิงก์ในอีเมลก่อนเข้าสู่ระบบ
            </p>
          )}
          {!success.email_verified && (
            <p className="text-xs text-gray-500 bg-gray-50 rounded-lg px-3 py-2 mb-3">
              ถ้าพิมพ์อีเมลผิดหรือรอแล้วไม่ได้รับ ให้ไปหน้าเข้าสู่ระบบ ใส่รหัสนักศึกษากับรหัสผ่าน แล้วกด "ส่งลิงก์ยืนยันใหม่" แก้อีเมลได้ที่หน้านั้น
            </p>
          )}
          {success.approval_status === 'pending' ? (
            <p className="text-sm text-amber-700 bg-amber-50 rounded-lg px-3 py-2 mb-6">
              ไม่พบชื่อหรือรหัสของคุณในรายชื่อที่สาขาส่งมา บัญชีจึงต้องรอเจ้าหน้าที่อนุมัติก่อนเข้าใช้งาน
              ถ้ารอนาน ติดต่อเจ้าหน้าที่ที่ห้องพัสดุ
            </p>
          ) : (
            <p className="text-sm text-gray-500 mb-6">
              {success.email_verified ? 'เข้าสู่ระบบได้เลย' : 'ยืนยันอีเมลแล้วเข้าสู่ระบบได้ทันที'}
            </p>
          )}
          <Link to="/login" className="text-primary-600 hover:underline text-sm font-medium">
            กลับไปหน้าเข้าสู่ระบบ
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 px-4 py-12">
      <PublicBrand />
      <div className="w-full max-w-sm bg-white rounded-xl border border-gray-200 p-8">
        <h1 className="text-2xl font-semibold text-gray-900 mb-6">ลงทะเบียน</h1>

        {error && (
          <div className="mb-4 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                คำนำหน้า <span className="text-red-500">*</span>
              </label>
              <select
                required
                value={form.title}
                onChange={set('title')}
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
              >
                <option value="">—</option>
                {TITLES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            <div className="flex-1 min-w-[7rem]">
              <label className="block text-sm font-medium text-gray-700 mb-1">
                ชื่อ <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                autoFocus
                value={form.first_name}
                onChange={set('first_name')}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                placeholder="ชื่อจริง"
              />
            </div>
            <div className="flex-1 min-w-[10rem]">
              <label className="block text-sm font-medium text-gray-700 mb-1">
                นามสกุล <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={form.last_name}
                onChange={set('last_name')}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                placeholder="นามสกุล (ไม่มีให้ใส่ -)"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              รหัสนักศึกษา <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              pattern="\d{10}"
              value={form.student_id}
              onChange={set('student_id')}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              placeholder="65XXXXXXXX"
            />
            {/* พรีวิวปีการศึกษา/ชั้นปีจากรหัส (เฟส 10) — คำนวณอย่างเดียว ไม่ได้ยืนยันว่าอยู่ในรายชื่อจริง */}
            {yearPreview && (
              <p className="mt-1 text-xs text-gray-500">
                ปีการศึกษา {yearPreview.academic_year} · {yearPreview.label}
              </p>
            )}
          </div>

          {yearPreview && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">หลักสูตร</label>
              <p className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-700">
                {yearPreview.is_transfer ? 'เทียบโอน' : 'ปกติ 4 ปี'}
                <span className="text-xs text-gray-400"> (ตามรหัสนักศึกษา)</span>
              </p>
              {yearPreview.is_transfer && (
                <select value={form.study_years} onChange={set('study_years')}
                  className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary-500">
                  {TRANSFER_YEARS.map((y) => <option key={y} value={y}>เทียบโอน {y} ปี</option>)}
                </select>
              )}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              อีเมล <span className="text-red-500">*</span>
            </label>
            <input
              type="email"
              required
              value={form.email}
              onChange={set('email')}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              placeholder="email@cdti.ac.th"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              เบอร์โทรศัพท์ <span className="text-red-500">*</span>
            </label>
            <input
              type="tel"
              required
              pattern="0\d{9}"
              value={form.phone}
              onChange={set('phone')}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
              placeholder="08XXXXXXXX"
            />
            <p className="mt-1 text-xs text-gray-400">กรอกตัวเลข 10 หลัก ไม่ต้องใส่ขีด</p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              รหัสผ่าน <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                value={form.password}
                onChange={set('password')}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                placeholder="อย่างน้อย 8 ตัวอักษร"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                {showPassword ? '🙈' : '👁️'}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              ยืนยันรหัสผ่าน <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <input
                type={showConfirm ? 'text' : 'password'}
                required
                minLength={8}
                value={form.confirm_password}
                onChange={set('confirm_password')}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
                placeholder="กรอกรหัสผ่านอีกครั้ง"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                aria-label={showConfirm ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                {showConfirm ? '🙈' : '👁️'}
              </button>
            </div>
            {form.confirm_password && form.password !== form.confirm_password && (
              <p className="mt-1 text-xs text-red-500">รหัสผ่านต้องตรงกัน</p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              สาขา <span className="text-red-500">*</span>
            </label>
            <select
              required
              value={form.major}
              onChange={set('major')}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500 bg-white"
            >
              <option value="">— เลือกสาขา —</option>
              {MAJORS.map((m) => (
                <option key={m.value} value={m.value}>{m.label}</option>
              ))}
            </select>
            {/* เฟส 9: ระบบยึดสาขาตามรายชื่อที่สาขารับรอง — บอกไว้ตั้งแต่ตอนกรอก
                กันความเข้าใจผิดว่าเลือกอะไรก็ได้ และกันคนตกใจตอนเห็นสาขาในโปรไฟล์ไม่ตรงที่เลือก */}
            <p className="mt-1 text-xs text-gray-400">
              ระบบจะยืนยันชื่อและสาขากับรายชื่อที่สาขาส่งให้อีกครั้ง
              ถ้าไม่พบรหัสของคุณในรายชื่อ จะสมัครได้แต่ต้องรอเจ้าหน้าที่อนุมัติก่อนเข้าใช้งาน
            </p>
          </div>

          <div className="space-y-2">
            <details className="rounded-lg border border-gray-200 px-3 py-2 text-xs text-gray-500">
              <summary className="cursor-pointer select-none font-medium text-gray-600">
                คำชี้แจงเกี่ยวกับการใช้ข้อมูลส่วนบุคคล
              </summary>
              <p className="mt-2 leading-relaxed">
                ข้อมูลที่ท่านให้ไว้ในการสมัครใช้งานระบบยืม-คืนอุปกรณ์ (ชื่อ-นามสกุล รหัสนักศึกษา อีเมล เบอร์โทรศัพท์ และสาขา)
                จะถูกใช้เพื่อยืนยันตัวตน ติดต่อประสานงานเรื่องการยืม-คืนอุปกรณ์ และวิเคราะห์ข้อมูลการใช้งานเพื่อปรับปรุงการให้บริการเท่านั้น
                โดยจะมีการเก็บรักษาข้อมูลอย่างเหมาะสมและไม่เปิดเผยต่อบุคคลภายนอกโดยไม่ได้รับอนุญาต ทั้งนี้
                รายละเอียดเกี่ยวกับการคุ้มครองข้อมูลส่วนบุคคลสามารถศึกษาเพิ่มเติมได้ที่{' '}
                <a
                  href="https://www.cdti.ac.th/protection-of-personal-information"
                  target="_blank" rel="noreferrer"
                  className="text-primary-600 hover:underline"
                >
                  https://www.cdti.ac.th/protection-of-personal-information
                </a>
              </p>
            </details>
            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                required
                checked={form.pdpa_consent}
                onChange={(e) => setForm({ ...form, pdpa_consent: e.target.checked })}
                className="mt-0.5 rounded border-gray-300"
              />
              <span>ข้าพเจ้าได้อ่านและยอมรับคำชี้แจงเกี่ยวกับการใช้ข้อมูลส่วนบุคคลข้างต้น <span className="text-red-500">*</span></span>
            </label>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-primary-600 py-2 text-sm font-semibold text-white hover:bg-primary-700 disabled:opacity-50 transition-colors"
          >
            {loading ? 'กำลังลงทะเบียน…' : 'ลงทะเบียน'}
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-gray-500">
          มีบัญชีแล้ว?{' '}
          <Link to="/login" className="text-primary-600 hover:underline font-medium">
            เข้าสู่ระบบ
          </Link>
        </p>
      </div>
    </div>
  )
}
