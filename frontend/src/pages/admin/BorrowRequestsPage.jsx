import { useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { borrowApi } from '../../api/borrowApi.js'
import Pagination from '../../components/common/Pagination.jsx'
import EmptyState from '../../components/common/EmptyState.jsx'
import SwapModal from '../../components/borrow/SwapModal.jsx'
import { ReturnModal } from '../../components/borrow/ReturnModal.jsx'
import ReasonModal, { REJECT_REASONS } from '../../components/common/ReasonModal.jsx'
import { openPdf } from '../../utils/openPdf.js'
import { formatDate, formatDateTime, todayTH } from '../../utils/formatDate.js'
import UnitPickerModal from '../../components/borrow/UnitPickerModal.jsx'
import { settingsApi } from '../../api/settingsApi.js'
import { apiErrorMessage } from '../../utils/apiError.js'
import DateInput from '../../components/common/DateInput.jsx'
import ItemLineTag from '../../components/borrow/ItemLineTag.jsx'
import { isSigned } from '../../components/borrow/SignatureModal.jsx'

// ค่าเริ่มต้นช่อง datetime-local = พรุ่งนี้ (ปฏิทินไทย) ตามเวลาใน settings
// วันคืนที่นักศึกษาขอเลยมาแล้วระหว่างรออนุมัติ (backend ปฏิเสธวันย้อนหลัง) — สตริง YYYY-MM-DD เทียบกันตรง ๆ ได้
const isPastDue = (item, req) => (item.requested_due_date ?? req.requested_due_date ?? '9999') < todayTH()
const tomorrowAt = (hhmm = '13:00') => `${todayTH(1)}T${/^\d{2}:\d{2}$/.test(hhmm) ? hhmm : '13:00'}`

// คำขอต้อง "ทำอะไรสักอย่าง" ถ้ายัง pending (รออนุมัติ) หรือ approved ที่มี item แจ้งขอคืนแล้ว/ขอต่อเวลาแล้ว
const needsAttentionCheck = (req) =>
  req.status === 'pending' ||
  req.items.some((i) => (i.return_requested && !i.returned) || i.renew_requested)

export default function BorrowRequestsPage() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const highlightId = searchParams.get('request')
  const [data, setData] = useState({ items: [], total: 0 })
  const [page, setPage] = useState(1)
  const [expanded, setExpanded] = useState(highlightId)
  const [tab, setTab] = useState('pending') // คิวที่เปิดอยู่: pending | return | renew
  const [rejectId, setRejectId] = useState(null)
  // คำตัดสินรายชิ้นตอนอนุมัติ (เฟส 3) — { [itemId]: { approved, equipment_id, rejection_reason } }
  // ว่าง = อนุมัติทั้งใบตามวันที่นักศึกษาขอ (พฤติกรรมเดิม) แอดมินแตะเฉพาะแถวที่อยากเปลี่ยน
  // วันคืนไม่มีให้แก้ที่หน้านี้แล้ว (เผลอปัดโดนแล้วอนุมัติไม่ผ่าน) — ยกเว้นวันที่ขอ "เลยมาแล้ว" ระหว่างรออนุมัติ
  // (QA-12): ขึ้นปุ่ม "แก้วันคืน" ให้กดเปิดช่องวันที่เอง ไม่งั้นอนุมัติไม่ได้เลย (backend ปฏิเสธวันย้อนหลัง)
  const [decisions, setDecisions] = useState({})
  const [unitPicker, setUnitPicker] = useState(null) // item ที่กำลังเลือกหน่วยจ่ายเอง
  // รหัสหน่วยที่แอดมินเลือกไว้ ({ [itemId]: code }) — แยกจาก decisions เพราะ decisions ถูกส่งขึ้น API ตรง ๆ
  const [pickedCodes, setPickedCodes] = useState({})
  // นัดรับของ (เฟส 4) — โมดัลถามก่อนยืนยันอนุมัติ เว้นว่างได้ = จ่ายทันทีหน้าเคาน์เตอร์
  const [pickupTarget, setPickupTarget] = useState(null)  // คำขอที่กำลังจะอนุมัติ
  const [pickup, setPickup] = useState({ at: '', location: '', note: '' })
  // รหัสผ่านเจ้าหน้าที่ = ลงชื่อช่อง "ผู้อนุมัติ" ในใบยืมไปพร้อมกัน (23 พ.ย. 69) · ผิดแล้วโมดัลค้างไว้ให้แก้
  const [signPw, setSignPw] = useState('')
  const [signErr, setSignErr] = useState('')
  const [defaults, setDefaults] = useState({ location: '', time: '13:00' })
  const [rejectReason, setRejectReason] = useState('')
  const [swapTarget, setSwapTarget] = useState(null) // { item, req } — เปลี่ยนตัวระหว่างยืม
  const [returnTarget, setReturnTarget] = useState(null) // { requestId, item }
  const [renewRejectTarget, setRenewRejectTarget] = useState(null) // { requestId, item }
  const [renewRejectReason, setRenewRejectReason] = useState('')
  const [loading, setLoading] = useState(true)
  const [actionError, setActionError] = useState('')
  const highlightRef = useRef(null)

  // showLoading=false ตอน poll พื้นหลัง — เดิม setLoading(true) ทุกรอบทำหน้าทั้งหมดสลับไปเป็น
  // "กำลังโหลด…" ทุก 4 วิแล้วกลับมา ผู้ใช้เห็นเป็นจอกระพริบ ทั้งที่ข้อมูลส่วนใหญ่ไม่เปลี่ยน
  const load = (showLoading = false) => {
    if (showLoading) setLoading(true)
    borrowApi.list({ needs_attention: true, page, page_size: 20 }).then(setData).finally(() => setLoading(false))
  }

  // poll ทุก 4 วิ mirror NotificationBell.jsx — หยุด poll ระหว่างมี modal เปิดอยู่ (reject/return)
  // กันโดน re-render ทับตอนแอดมินกำลังกรอกฟอร์ม (เช่น เลือกสภาพ/อัปโหลดรูปค้างอยู่)
  const editingItems = Object.keys(decisions).length > 0
  useEffect(() => {
    if (rejectId || returnTarget || renewRejectTarget || pickupTarget || editingItems) return
    load(true)
    // แท็บที่ไม่ได้เปิดดูอยู่ไม่ต้อง poll — Prod เปิดทิ้งไว้ 24/7 หลายเครื่องยิงเซิร์ฟเวอร์ฟรี ๆ ทุก 4 วิ (QA รอบ 2)
    const id = setInterval(() => { if (!document.hidden) load(false) }, 4000)
    return () => clearInterval(id)
  }, [page, rejectId, returnTarget, renewRejectTarget, pickupTarget, editingItems])

  // มาจากลิงก์แจ้งเตือน "คำขอใหม่"/"แจ้งขอคืน" — ถ้าคำขอถูกจัดการไปแล้ว (อนุมัติ/ปฏิเสธ/รับคืนครบ) จนไม่ต้อง
  // ทำอะไรอีกแล้ว หน้านี้จะไม่มีให้ดู ส่งไปหน้าประวัติทั้งหมดแทน
  useEffect(() => {
    if (!highlightId) return
    borrowApi.get(highlightId).then((req) => {
      if (!needsAttentionCheck(req)) {
        navigate(`/admin/borrows?request=${highlightId}`, { replace: true })
        return
      }
      setData((d) => (d.items.some((i) => i.id === req.id) ? d : { ...d, items: [req, ...d.items] }))
      setExpanded(req.id)
      setTab(req.status === 'pending' ? 'pending'
        : req.items.some((i) => i.return_requested && !i.returned) ? 'return' : 'renew')
    }).catch(() => {})
  }, [highlightId])

  useEffect(() => {
    if (highlightId && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
      setSearchParams({}, { replace: true })
    }
  }, [highlightId, data.items])

  // ค่าเริ่มต้นของนัดรับของมาจาก settings (superadmin แก้ได้) ไม่ hardcode ในหน้าเว็บ
  useEffect(() => {
    settingsApi.list().then((rows) => {
      const get = (k) => rows.find((s) => s.key === k)?.value
      setDefaults({ location: get('default_pickup_location') ?? '', time: get('default_pickup_time') || '13:00' })
    }).catch(() => {})
  }, [])

  // ตรวจก่อนเปิดโมดัลนัดรับ — เดิมตรวจตอนกดยืนยันในโมดัล ข้อความ error เลยไปอยู่หลังฉากมืด (QA-25)
  const decisionError = (req) => {
    for (const i of req.items) {
      const d = decisions[i.id]
      if (d && !d.approved && !(d.rejection_reason ?? '').trim()) return 'กรุณาระบุเหตุผลของรายการที่ไม่อนุมัติ'
      if ((d ? d.approved : true) && isPastDue(i, req) && !(d?.due_date && d.due_date >= todayTH())) {
        return `วันคืนที่ขอของ "${i.equipment_name}" เลยมาแล้ว — กด "แก้วันคืน" แล้วเลือกวันใหม่ก่อนอนุมัติ`
      }
    }
    return ''
  }

  const openPickup = (req) => {
    const err = decisionError(req)
    setActionError(err)
    if (err) return
    setPickup({ at: tomorrowAt(defaults.time), location: defaults.location, note: '' })
    setSignPw('')
    setSignErr('')
    setPickupTarget(req)
  }

  // แก้ผลพิจารณา = คำเตือนเดิม (วันเลย/ไม่มีเหตุผล) ล้าสมัยแล้ว — ล้างทิ้ง ไม่งั้นแถบแดงค้างทั้งที่แก้ไปแล้ว
  // กดอนุมัติอีกรอบ decisionError ตรวจใหม่ให้เองถ้ายังไม่ครบ
  const setDecision = (itemId, patch) => {
    setActionError('')
    setDecisions((d) => ({ ...d, [itemId]: { ...(d[itemId] ?? { approved: true }), ...patch } }))
  }

  const approve = async (req) => {
    const items = req.items
      .filter((i) => decisions[i.id])
      // due_date ว่าง (กดแก้วันคืนแล้วเปลี่ยนใจติ๊กไม่อนุมัติ) ห้ามส่ง — API ตีเป็นวันที่ผิดรูปแบบ 422
      .map((i) => ({ item_id: i.id, ...decisions[i.id], due_date: decisions[i.id].due_date || undefined }))
    // ไม่อนุมัติต้องมีเหตุผล — บอกที่หน้าจอก่อนยิง ไม่ต้องรอ 400 กลับมา
    const err = decisionError(req)
    if (err) {
      setPickupTarget(null)
      setActionError(err)
      return
    }
    setActionError('')
    try {
      await borrowApi.approve(req.id, items.length ? items : undefined, {
        pickup_at: pickup.at || null,
        pickup_location: pickup.location.trim() || null,
        pickup_note: pickup.note.trim() || null,
        sign_password: signPw || null,
      })
      setDecisions({})
      setPickedCodes({})
      setPickupTarget(null)
      load()
    } catch (err) {
      if (/incorrect password/i.test(err.response?.data?.detail_en ?? '')) {
        setSignErr('รหัสผ่านไม่ถูกต้อง')
        return
      }
      // เช่น ของบางชิ้นสต็อกหมดระหว่างรออนุมัติ — ต้องบอกแอดมิน ไม่ใช่เงียบ
      // ปิดโมดัลด้วย ไม่งั้นข้อความ error อยู่ใต้ overlay แล้วแอดมินไม่เห็นว่าทำไมกดแล้วไม่ไปไหน
      setPickupTarget(null)
      setActionError(apiErrorMessage(err, 'อนุมัติไม่สำเร็จ'))
    }
  }

  // เปิดใบร่างฉบับเดียวกับที่นักศึกษาส่งมา (backend ออกใบร่างให้เองเมื่อคำขอยัง pending)
  const viewDraft = async (id) => await openPdf(borrowApi.downloadPdf(id))

  const approveRenew = async (reqId, itemId) => {
    setActionError('')
    try {
      await borrowApi.renewApprove(reqId, itemId)
      load()
    } catch (err) {
      setActionError(apiErrorMessage(err, 'อนุมัติต่อเวลาไม่สำเร็จ'))
    }
  }

  const rejectRenew = async () => {
    if (!renewRejectReason.trim()) return
    setActionError('')
    try {
      await borrowApi.renewReject(renewRejectTarget.requestId, renewRejectTarget.item.id, renewRejectReason)
      setRenewRejectTarget(null)
      setRenewRejectReason('')
      load()
    } catch (err) {
      setActionError(apiErrorMessage(err, 'ปฏิเสธต่อเวลาไม่สำเร็จ'))
    }
  }

  const pendingItems = data.items.filter((r) => r.status === 'pending')
  // เฉพาะคำขอที่มี item แจ้งขอคืนแล้วจริง — ไม่ใช่แค่ "ไม่ pending" เฉย ๆ เพราะตอนนี้ needs_attention
  // รวมคำขอต่อเวลาด้วย ถ้ายังใช้ status !== 'pending' เฉย ๆ คำขอที่มีแค่ renew_requested (ไม่มี return_requested)
  // จะโผล่มาในหมวด "แจ้งขอคืน" แบบว่างเปล่า
  // เวลานัดคืนที่เร็วที่สุดของใบนั้น — ใช้เรียงคิว "วันนี้ใครจะมาคืนก่อน" ไม่ใช่เรียงตามลำดับที่ระบบส่งมา
  const nextAppoint = (req) => {
    const times = req.items
      .filter((i) => i.return_requested && !i.returned && i.return_appoint_at)
      .map((i) => new Date(i.return_appoint_at).getTime())
    return times.length ? Math.min(...times) : Infinity   // ไม่ได้นัด (คำขอเก่าก่อนเฟส 4) ไปท้ายคิว
  }
  const returnItems = data.items
    .filter((r) => r.items.some((i) => i.return_requested && !i.returned))
    .sort((a, b) => nextAppoint(a) - nextAppoint(b))
  const renewItems = data.items.filter((r) => r.items.some((i) => i.renew_requested))
  // เปิดหน้ามาแล้วไม่มีคำขอใหม่ = เปิดแท็บแรกที่มีงานรอ (ครั้งเดียว — ผู้ใช้กดแท็บเองแล้วไม่ไปยุ่ง)
  const tabTouched = useRef(false)
  useEffect(() => {
    if (tabTouched.current || loading || highlightId || pendingItems.length) return
    if (returnItems.length) setTab('return')
    else if (renewItems.length) setTab('renew')
  }, [loading, data.items])

  // จัดวาง 2 ฝั่ง (ดีไซน์ 3 ธ.ค. 69): คิวซ้ายแยกแท็บ · รายละเอียดคำขอที่เลือกทางขวา · ปุ่มยืนยันติดล่าง
  // ตรรกะเดิมทั้งหมด — แค่เปลี่ยน "กางทีละใบ" เป็น "เลือกจากคิว" (expanded = คำขอที่เลือก)
  const TABS = [
    { key: 'pending', label: 'คำขอใหม่', list: pendingItems },
    { key: 'return', label: 'แจ้งคืน', list: returnItems },
    { key: 'renew', label: 'ขอต่อเวลา', list: renewItems },
  ]
  const current = TABS.find((t) => t.key === tab) ?? TABS[0]
  const sel = current.list.find((r) => r.id === expanded) ?? current.list[0] ?? null
  const itemsSummary = (req, pick = () => true) => req.items.filter(pick)
    .map((i) => `${i.equipment_name ?? ''}${i.quantity > 1 ? ` ×${i.quantity}` : ''}`).join(' · ')
  const approvedCount = sel ? sel.items.filter((i) => decisions[i.id]?.approved !== false).length : 0
  const rejectedCount = sel ? sel.items.length - approvedCount : 0

  return (
    <div className="lg:grid lg:grid-cols-[380px_minmax(0,1fr)] lg:h-[calc(100vh-3.5rem)]">
      {/* ---- คิว ---- */}
      <aside className="flex min-h-0 flex-col border-gray-200 bg-white lg:border-r">
        <div className="flex gap-5 border-b border-gray-200 px-4" role="tablist">
          {TABS.map((t) => (
            <button key={t.key} role="tab" aria-selected={tab === t.key}
              onClick={() => { tabTouched.current = true; setTab(t.key); setExpanded(null) }}
              className={`-mb-px flex items-center gap-2 border-b-2 py-3 text-sm transition-colors ${
                tab === t.key ? 'border-primary-600 font-semibold text-gray-900' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
              {t.label}
              {t.list.length > 0 && (
                <span className="rounded-full bg-sun-400 px-2 text-xs font-bold text-sun-ink">{t.list.length}</span>
              )}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {loading ? (
            <EmptyState>กำลังโหลด…</EmptyState>
          ) : current.list.length === 0 ? (
            <EmptyState>{tab === 'pending' ? 'ไม่มีคำขอรออนุมัติ' : tab === 'return' ? 'ไม่มีคำขอแจ้งขอคืน' : 'ไม่มีคำขอต่อเวลา'}</EmptyState>
          ) : current.list.map((req) => {
            const on = sel?.id === req.id
            const late = tab === 'pending' && req.items.some((i) => isPastDue(i, req))
            return (
              <button key={req.id} ref={req.id === highlightId ? highlightRef : null}
                onClick={() => setExpanded(req.id)}
                className={`grid w-full grid-cols-[1fr_auto] gap-x-2 gap-y-0.5 border-b border-gray-100 px-4 py-3 text-left transition-colors ${
                  on ? 'bg-primary-50' : 'hover:bg-gray-50'}`}>
                <span className={`truncate font-semibold ${on ? 'text-primary-800' : 'text-gray-900'}`}>{req.student_name ?? '—'}</span>
                <span className="text-xs text-gray-500">
                  {tab === 'return' && Number.isFinite(nextAppoint(req))
                    ? `นัด ${formatDateTime(new Date(nextAppoint(req)).toISOString())}`
                    : formatDate(req.requested_at)}
                </span>
                <span className="col-span-2 flex min-w-0 items-center gap-2 text-sm text-gray-600">
                  <span className="truncate">
                    {itemsSummary(req, tab === 'return' ? (i) => i.return_requested && !i.returned
                      : tab === 'renew' ? (i) => i.renew_requested : () => true)}
                  </span>
                  {late && <span className="shrink-0 rounded-full bg-st-bad-bg px-2 text-xs text-st-bad">วันคืนเลยแล้ว</span>}
                </span>
              </button>
            )
          })}
          <div className="px-4"><Pagination page={page} total={data.total} pageSize={20} onChange={setPage} /></div>
        </div>
      </aside>

      {/* ---- รายละเอียด ---- */}
      <section className="flex min-h-0 flex-col bg-white">
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 lg:px-8">
          {actionError && (
            <div className="mb-4 flex justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
              <span>{actionError}</span>
              <button onClick={() => setActionError('')} aria-label="ปิด" className="leading-none text-red-400 hover:text-red-600">×</button>
            </div>
          )}
          {!sel ? (
            !loading && <EmptyState>ไม่มีคำขอที่ต้องดำเนินการ</EmptyState>
          ) : (
            <>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-mono text-sm text-gray-500">{sel.request_code}</p>
                  <h1 className="text-2xl font-semibold text-gray-900">{sel.student_name ?? '—'}</h1>
                  {sel.student_year_label && <p className="text-sm text-gray-500">{sel.student_year_label}</p>}
                </div>
                {tab === 'pending' && (
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-st-wait-bg px-2.5 py-0.5 text-xs font-medium text-st-wait before:h-1.5 before:w-1.5 before:rounded-full before:bg-current before:content-['']">รออนุมัติ</span>
                )}
              </div>

              {tab === 'pending' && (
                <>
                  <dl className="mt-4 grid grid-cols-2 rounded-xl border border-gray-200 sm:grid-cols-3">
                    <div className="border-gray-100 px-4 py-3 sm:border-r">
                      <dt className="text-xs text-gray-500">ยื่นเมื่อ</dt><dd className="mt-0.5">{formatDateTime(sel.requested_at)}</dd>
                    </div>
                    <div className="border-gray-100 px-4 py-3 sm:border-r">
                      <dt className="text-xs text-gray-500">วันคืนที่ขอ</dt><dd className="mt-0.5">{formatDate(sel.requested_due_date)}</dd>
                    </div>
                    <div className="col-span-2 border-t border-gray-100 px-4 py-3 sm:col-span-1 sm:border-t-0">
                      <dt className="text-xs text-gray-500">ลายเซ็นผู้ยืม</dt>
                      <dd className={`mt-0.5 ${isSigned(sel, 'handover_borrower') ? 'text-st-ok' : 'text-gray-600'}`}>
                        {isSigned(sel, 'handover_borrower') ? '✓ ลงชื่อแล้ว' : 'ยังไม่ลงชื่อ'}
                      </dd>
                    </div>
                  </dl>
                  {sel.purpose && (
                    <div className="mt-4 rounded-lg bg-gray-50 px-4 py-3">
                      <p className="text-xs text-gray-500">วัตถุประสงค์</p>
                      <p>{sel.purpose}</p>
                    </div>
                  )}

                  <h2 className="mb-2 mt-6 text-lg font-semibold">อุปกรณ์ {sel.items.length} รายการ</h2>
                  <div className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200">
                    {sel.items.map((item) => {
                      const d = decisions[item.id]
                      const ok = d ? d.approved : true
                      return (
                        <div key={item.id} className={`space-y-2 px-4 py-3 text-sm ${ok ? '' : 'bg-red-50/40'}`}>
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className={ok ? 'font-medium text-gray-900' : 'font-medium text-gray-500 line-through'}>
                                {item.equipment_name ?? item.equipment_id}
                                <span className="ml-2 font-normal text-gray-500">×{item.quantity} {item.equipment_unit ?? ''}</span>
                              </p>
                              {ok && d?.due_date !== undefined ? (
                                <span className="mt-1 flex items-center gap-1.5 text-gray-600">
                                  กำหนดคืนใหม่
                                  <DateInput type="date" min={todayTH()} value={d.due_date}
                                    onChange={(e) => setDecision(item.id, { due_date: e.target.value })}
                                    className="rounded border border-amber-300 px-2 py-0.5" />
                                </span>
                              ) : ok && isPastDue(item, sel) ? (
                                <span className="mt-1 flex flex-wrap items-center gap-2 text-red-700">
                                  วันคืนที่ขอ {formatDate(item.requested_due_date ?? sel.requested_due_date)} เลยมาแล้ว
                                  <button type="button" onClick={() => setDecision(item.id, { due_date: '' })}
                                    className="rounded-lg border border-red-300 px-2 py-0.5 hover:bg-red-50">แก้วันคืน</button>
                                </span>
                              ) : ok ? (
                                <p className="text-gray-500">กำหนดคืน <span className="text-gray-800">{formatDate(item.requested_due_date ?? sel.requested_due_date)}</span></p>
                              ) : null}
                              {/* ปกติระบบเลือกหน่วยที่ถูกใช้น้อยสุดให้ — ปุ่มนี้ไว้เลือกทับตอนต้องจ่ายเครื่องที่อยู่ตรงหน้า */}
                              {ok && item.equipment_id && (
                                <button type="button" onClick={() => setUnitPicker({
                                  ...item, requestId: sel.id,
                                  studentId: sel.student_id, studentYearLabel: sel.student_year_label,
                                })} className="mt-1 text-primary-700 hover:underline">
                                  {d?.equipment_id ? `จ่ายหน่วย ${pickedCodes[item.id] ?? ''} (เปลี่ยน)` : 'เลือกหน่วยเอง'}
                                </button>
                              )}
                            </div>
                            <div className="inline-flex shrink-0 gap-0.5 rounded-lg bg-gray-100 p-[3px]" role="group" aria-label="ผลพิจารณา">
                              <button type="button" aria-pressed={ok} onClick={() => setDecision(item.id, { approved: true })}
                                className={`whitespace-nowrap rounded-md px-3 py-1 text-sm transition-colors ${ok ? 'bg-white font-medium text-st-ok shadow' : 'text-gray-600 hover:text-gray-900'}`}>อนุมัติ</button>
                              <button type="button" aria-pressed={!ok} onClick={() => setDecision(item.id, { approved: false })}
                                className={`whitespace-nowrap rounded-md px-3 py-1 text-sm transition-colors ${!ok ? 'bg-white font-medium text-st-bad shadow' : 'text-gray-600 hover:text-gray-900'}`}>ไม่อนุมัติ</button>
                            </div>
                          </div>
                          {!ok && (
                            <input type="text" autoFocus value={d?.rejection_reason ?? ''}
                              onChange={(e) => setDecision(item.id, { rejection_reason: e.target.value })}
                              placeholder="เหตุผลที่ไม่อนุมัติรายการนี้ (ผู้ยืมจะเห็นข้อความนี้)"
                              className="w-full rounded-lg border border-red-200 bg-white px-3 py-2 focus:border-primary-600 focus:outline-none focus:ring-2 focus:ring-primary-100" />
                          )}
                        </div>
                      )
                    })}
                  </div>
                </>
              )}

              {tab === 'return' && (
                <>
                  <div className="mt-6 divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200">
                    {sel.items.filter((i) => !i.returned && i.item_status !== 'rejected').map((item) => {
                      const isConsumable = item.item_type_snapshot === 'consumable'
                      return (
                        <div key={item.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                          <div className="min-w-0">
                            <p className="font-medium text-gray-900">
                              {item.equipment_name ?? item.equipment_id}
                              <span className="ml-2 font-normal text-gray-500">×{item.quantity} {item.equipment_unit ?? ''}</span>
                              <ItemLineTag item={item} items={sel.items} className="ml-2" />
                            </p>
                            {item.return_requested && (
                              <p className="mt-0.5 text-sun-ink">
                                นัดคืน {item.return_appoint_at ? formatDateTime(item.return_appoint_at) : 'แล้ว'}
                                {item.return_appoint_location ? ` · ${item.return_appoint_location}` : ''}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 gap-2">
                            {!isConsumable && item.quantity === 1 && (
                              <button onClick={() => setSwapTarget({ item, req: sel })}
                                className="rounded-lg border border-gray-200 px-3 py-1.5 hover:bg-gray-50">เปลี่ยนตัว</button>
                            )}
                            <button onClick={() => setReturnTarget({ requestId: sel.id, item, req: sel })}
                              className="rounded-lg bg-primary-600 px-3 py-1.5 font-medium text-white hover:bg-primary-700">
                              {isConsumable ? 'สรุปผล' : 'รับคืน'}
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                  <button onClick={async () => await openPdf(borrowApi.downloadPdf(sel.id))}
                    className="mt-4 text-sm text-primary-700 hover:underline">ดูใบยืม</button>
                </>
              )}

              {tab === 'renew' && (
                <>
                  <div className="mt-6 divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200">
                    {sel.items.filter((i) => i.renew_requested).map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-gray-900">
                            {item.equipment_name ?? item.equipment_id}
                            <ItemLineTag item={item} items={sel.items} className="ml-2" />
                          </p>
                          <p className="mt-0.5 text-gray-600">ขอเลื่อนถึง {formatDate(item.renew_requested_date)} · {item.renew_reason}</p>
                        </div>
                        <div className="flex shrink-0 gap-2">
                          <button onClick={() => { setRenewRejectTarget({ requestId: sel.id, item }); setRenewRejectReason('') }}
                            className="rounded-lg border border-gray-200 px-3 py-1.5 text-red-700 hover:bg-red-50">ไม่อนุมัติ</button>
                          <button onClick={() => approveRenew(sel.id, item.id)}
                            className="rounded-lg bg-primary-600 px-3 py-1.5 font-medium text-white hover:bg-primary-700">อนุมัติ</button>
                        </div>
                      </div>
                    ))}
                  </div>
                  <button onClick={async () => await openPdf(borrowApi.downloadPdf(sel.id))}
                    className="mt-4 text-sm text-primary-700 hover:underline">ดูใบยืม</button>
                </>
              )}
            </>
          )}
        </div>

        {/* แถบยืนยันติดล่าง — เฉพาะคำขอใหม่ */}
        {sel && tab === 'pending' && (
          <div className="flex flex-wrap items-center gap-3 border-t border-gray-200 bg-white px-4 py-3 lg:px-8">
            <p className="text-sm text-gray-600">
              <b className="text-gray-900">อนุมัติ {approvedCount}</b>{rejectedCount > 0 && ` · ไม่อนุมัติ ${rejectedCount}`}
            </p>
            <span className="flex-1" />
            <button onClick={() => viewDraft(sel.id)} className="rounded-lg px-3 py-2 text-sm text-gray-600 hover:bg-gray-100">ดูใบร่าง PDF</button>
            <button onClick={() => { setRejectId(sel.id); setRejectReason('') }}
              className="rounded-lg px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50">ปฏิเสธทั้งใบ</button>
            <button onClick={() => openPickup(sel)} disabled={approvedCount === 0}
              className="rounded-lg bg-primary-600 px-5 py-2.5 font-semibold text-white hover:bg-primary-700 disabled:opacity-50">
              {rejectedCount > 0 ? `อนุมัติ ${approvedCount} จาก ${sel.items.length} รายการ` : 'อนุมัติ'}
            </button>
          </div>
        )}
      </section>

      {unitPicker && (
        <UnitPickerModal
          item={unitPicker}
          selectedId={decisions[unitPicker.id]?.equipment_id ?? null}
          studentId={unitPicker.studentId}
          studentYearLabel={unitPicker.studentYearLabel}
          onPick={(equipmentId, code) => {
            setDecision(unitPicker.id, { equipment_id: equipmentId })
            setPickedCodes((c) => ({ ...c, [unitPicker.id]: code }))
            setUnitPicker(null)
          }}
          onClose={() => setUnitPicker(null)}
        />
      )}

      {/* นัดรับของ — ถามก่อนยืนยันอนุมัติ (เว้นว่างได้ถ้าจ่ายทันทีหน้าเคาน์เตอร์) */}
      {pickupTarget && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 px-4">
          <div className="bg-white rounded-xl p-6 w-full max-w-sm shadow-xl space-y-4">
            <h2 className="font-bold text-gray-800">นัดรับของ</h2>
            <p className="text-sm text-gray-500">
              {pickupTarget.request_code} — ผู้ยืมจะเห็นวัน-เวลา-สถานที่นี้ในแจ้งเตือน อีเมล และใบยืม
            </p>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">วัน-เวลาที่ให้มารับ</label>
              <DateInput type="datetime-local" value={pickup.at}
                onChange={(e) => setPickup({ ...pickup, at: e.target.value })}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">สถานที่</label>
              <input type="text" value={pickup.location}
                onChange={(e) => setPickup({ ...pickup, location: e.target.value })}
                placeholder="เช่น ห้อง 15310"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">หมายเหตุ (ถ้ามี)</label>
              <input type="text" value={pickup.note}
                onChange={(e) => setPickup({ ...pickup, note: e.target.value })}
                placeholder="เช่น ติดต่อเจ้าหน้าที่หน้าห้อง"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            </div>
            <div className="border-t pt-3">
              <label className="block text-sm font-medium text-gray-700 mb-1">รหัสผ่านของคุณ (ลงชื่อผู้อนุมัติในใบยืม)</label>
              <input type="password" autoComplete="current-password" value={signPw}
                onChange={(e) => { setSignPw(e.target.value); setSignErr('') }}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
              {signErr && <p className="mt-1 text-sm text-red-600">{signErr}</p>}
            </div>
            <div className="flex gap-3">
              <button onClick={() => setPickupTarget(null)}
                className="flex-1 rounded-lg border py-2 text-sm text-gray-600 hover:bg-gray-50">ยกเลิก</button>
              <button onClick={() => setPickup({ at: '', location: '', note: '' })}
                className="rounded-lg border px-3 py-2 text-xs text-gray-500 hover:bg-gray-50"
                title="จ่ายของทันทีหน้าเคาน์เตอร์ ไม่ต้องนัด">ไม่นัด</button>
              <button onClick={() => approve(pickupTarget)} disabled={!signPw}
                className="flex-1 rounded-lg bg-primary-600 py-2 text-sm font-semibold text-white hover:bg-primary-700 disabled:opacity-50">
                ยืนยันอนุมัติ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ปฏิเสธคำขอ — ใช้โมดัลเดียวกับฝั่งผู้ยืมยกเลิก (มีเหตุผลสำเร็จรูปให้เลือก + "อื่น ๆ") */}
      {rejectId && (
        <ReasonModal
          title="ปฏิเสธคำขอยืม"
          message="เหตุผลนี้จะถูกส่งให้ผู้ยืมเห็นในหน้าคำขอของเขา และถูกบันทึกลงประวัติการใช้งาน"
          presets={REJECT_REASONS}
          confirmLabel="ยืนยันปฏิเสธ"
          danger
          onCancel={() => setRejectId(null)}
          onConfirm={async (reason) => {
            await borrowApi.reject(rejectId, reason)
            setRejectId(null)
            setRejectReason('')
            load()
          }}
        />
      )}

      {/* Reject renewal modal */}
      {renewRejectTarget && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center z-50 px-4">
          <div className="bg-white rounded-xl p-6 w-full max-w-sm shadow-xl">
            <h2 className="font-bold text-gray-800 mb-3">ระบุเหตุผลที่ปฏิเสธการต่อเวลา</h2>
            <textarea
              autoFocus
              rows={3}
              value={renewRejectReason}
              onChange={(e) => setRenewRejectReason(e.target.value)}
              placeholder="เหตุผล…"
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-400 resize-none"
            />
            <div className="flex gap-3 mt-4">
              <button onClick={() => setRenewRejectTarget(null)} className="flex-1 rounded-lg border py-2 text-sm text-gray-600 hover:bg-gray-50">ยกเลิก</button>
              <button
                disabled={!renewRejectReason.trim()}
                onClick={rejectRenew}
                className="flex-1 rounded-lg bg-red-600 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                ยืนยันปฏิเสธ
              </button>
            </div>
          </div>
        </div>
      )}

      {swapTarget && (
        <SwapModal item={swapTarget.item} req={swapTarget.req}
          onClose={() => setSwapTarget(null)} onDone={() => { setSwapTarget(null); load() }} />
      )}

      {returnTarget && (
        <ReturnModal
          requestId={returnTarget.requestId}
          item={returnTarget.item}
          req={returnTarget.req}
          onClose={() => setReturnTarget(null)}
          onDone={() => { setReturnTarget(null); load() }}
        />
      )}
    </div>
  )
}
