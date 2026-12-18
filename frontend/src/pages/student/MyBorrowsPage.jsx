import { useEffect, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { borrowApi } from '../../api/borrowApi.js'
import { equipmentApi } from '../../api/equipmentApi.js'
import { openPdf } from '../../utils/openPdf.js'
import { formatDate, formatDateTime } from '../../utils/formatDate.js'
import { itemDueDate, hasOwnDueDate, overdueDays, maxOverdueDays } from '../../utils/dueDate.js'
import { FINE_STATUS, fineMoney } from '../../utils/fine.js'
import Pagination from '../../components/common/Pagination.jsx'
import BorrowStatusBadge, { STATUS_LABEL } from '../../components/borrow/BorrowStatusBadge.jsx'
import { RenewModal } from '../../components/borrow/RenewModal.jsx'
import { ReturnAppointModal } from '../../components/borrow/ReturnAppointModal.jsx'
import EmptyState from '../../components/common/EmptyState.jsx'
import ReasonModal, { CANCEL_REASONS } from '../../components/common/ReasonModal.jsx'
import { SIGNATURE_LABEL, esignText, isSigned } from '../../components/borrow/SignatureModal.jsx'
import ItemLineTag from '../../components/borrow/ItemLineTag.jsx'
import SignPasswordModal from '../../components/borrow/SignPasswordModal.jsx'

const ITEM_CONDITION_LABEL = {
  ok: 'คืนแล้ว', damaged: 'เสียหาย', lost: 'สูญหาย',
  returned_full: 'คืนครบ', used_up: 'ใช้หมด', discarded: 'เสียหาย/ทิ้ง',
}

export default function MyBorrowsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const locState = useLocation().state
  const submitted = locState?.submitted ? locState : null // มาจากหน้ายื่นคำขอ — แบนเนอร์บอกขั้นต่อไป
  const highlightId = searchParams.get('request')
  const [data, setData] = useState({ items: [], total: 0 })
  const [page, setPage] = useState(1)
  const [expanded, setExpanded] = useState(() => new Set(highlightId ? [highlightId] : []))
  const [loading, setLoading] = useState(true)
  const [selectedItems, setSelectedItems] = useState(new Set())
  const [renewTarget, setRenewTarget] = useState(null) // { reqId, item } — ขอต่อเวลา
  const [returnTarget, setReturnTarget] = useState(null) // { reqId, itemIds } — นัดคืน
  const [uploadingId, setUploadingId] = useState(null) // คำขอที่กำลังอัปโหลดใบยืมที่เซ็นแล้ว
  const [signTarget, setSignTarget] = useState(null) // { req, phase: 'borrow' | 'return' } — ลงชื่อเองจากเครื่องตัวเอง
  const [filterStatus, setFilterStatus] = useState(() => searchParams.get('status') ?? '') // ลิงก์จากการ์ดแดชบอร์ด
  const [filterCategory, setFilterCategory] = useState('')
  const [filterType, setFilterType] = useState('')
  const [categories, setCategories] = useState([])
  const [loadError, setLoadError] = useState(false)
  const [actionError, setActionError] = useState('') // แทน alert() ของเบราว์เซอร์
  const highlightRef = useRef(null)
  // เปิดแถว "approved" ให้อัตโนมัติแค่ตอนโหลดข้อมูลครั้งแรก — poll รอบถัดไปจะไม่ทับแถวที่ผู้ใช้ยุบเอง
  const autoExpandedRef = useRef(false)

  // showLoading=false ตอน poll พื้นหลัง — เดิม setLoading(true) ทุกรอบทำหน้าทั้งหมดสลับไปเป็น
  // "กำลังโหลด…" ทุก 4 วิแล้วกลับมา ผู้ใช้เห็นเป็นจอกระพริบ (mirror BorrowRequestsPage.jsx, commit 06f2a09)
  const load = (showLoading = false) => {
    if (showLoading) setLoading(true)
    // own_only=true: no-op สำหรับนักศึกษา (backend กรองของตัวเองอยู่แล้ว) แต่จำเป็นเมื่อหน้านี้ถูก mount
    // ที่ /admin/my-borrows โดย admin กัน admin เห็นคำขอของทุกคน
    borrowApi.list({
      page, page_size: 10, own_only: true,
      active_first: true, // ใบที่ยังไม่คืน/รออนุมัติขึ้นก่อนประวัติ
      status: filterStatus || undefined,
      category_id: filterCategory || undefined,
      item_type: filterType || undefined,
    }).then((d) => {
      setData(d)
      if (!autoExpandedRef.current) {
        autoExpandedRef.current = true
        setExpanded((prev) => {
          const next = new Set(prev)
          d.items.filter((r) => r.status === 'approved').forEach((r) => next.add(r.id))
          return next
        })
      }
      setLoadError(false)
    // โหลดไม่สำเร็จต้องบอกตรง ๆ — เดิมไม่มี catch หน้าเลยขึ้น "ยังไม่มีคำขอยืม" ทั้งที่มีของค้าง (QA-26)
    }).catch(() => setLoadError(true)).finally(() => { if (showLoading) setLoading(false) })
  }

  // poll ทุก 4 วิ mirror BorrowRequestsPage.jsx/NotificationBell.jsx — เห็นสถานะที่แอดมินอัปเดตแล้ว
  // (อนุมัติ/ปฏิเสธ/รับคืน) เองอัตโนมัติ ไม่ต้องกด refresh เอง — หยุด poll ระหว่าง RenewModal เปิดอยู่ กันโดน
  // re-render ทับตอนนักศึกษากำลังกรอกฟอร์ม
  useEffect(() => {
    if (renewTarget) return
    load(true)
    // แท็บที่ไม่ได้เปิดดูอยู่ไม่ต้อง poll — Prod เปิดทิ้งไว้ 24/7 หลายเครื่องยิงเซิร์ฟเวอร์ฟรี ๆ ทุก 4 วิ (QA รอบ 2)
    const id = setInterval(() => { if (!document.hidden) load(false) }, 4000)
    return () => clearInterval(id)
  }, [page, renewTarget, filterStatus, filterCategory, filterType])

  // หมวดหมู่โหลดครั้งเดียว — ใช้เติมตัวเลือกใน filter เท่านั้น ไม่ต้อง poll ตามรายการ
  useEffect(() => { equipmentApi.listCategories().then(setCategories).catch(() => {}) }, [])

  // มาจากลิงก์แจ้งเตือน — คำขอที่ต้องการอาจไม่อยู่ในหน้าปัจจุบันที่โหลดมา (มีแบ่งหน้า)
  // ดึงมาแสดงแยกต่างหากแล้ว scroll ไปหาเลย ไม่ต้องเดาว่าอยู่หน้าไหน
  useEffect(() => {
    if (!highlightId) return
    borrowApi.get(highlightId).then((req) => {
      setData((d) => (d.items.some((i) => i.id === req.id) ? d : { ...d, items: [req, ...d.items] }))
      setExpanded((prev) => new Set(prev).add(req.id))
    }).catch(() => {})
  }, [highlightId])

  useEffect(() => {
    if (highlightId && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
      setSearchParams({}, { replace: true }) // เคลียร์ query กันค้างตอน refresh/แชร์ลิงก์ซ้ำ
    }
  }, [highlightId, data.items])

  const toggleExpand = (id) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    setSelectedItems(new Set())
  }

  // ยกเลิกคำขอต้องมีเหตุผล (8 ก.ย. 69) — ของถูกกันไว้ให้แล้ว คนอื่นรอคิวอยู่ ต้องตอบได้ว่าทำไมถึงยกเลิก
  const [cancelTarget, setCancelTarget] = useState(null) // คำขอที่กำลังจะยกเลิก
  const [cancelledCode, setCancelledCode] = useState(null)

  const toggleSelect = (itemId) => {
    setSelectedItems((prev) => {
      const next = new Set(prev)
      if (next.has(itemId)) next.delete(itemId)
      else next.add(itemId)
      return next
    })
  }

  // แจ้งขอคืน = เปิดโมดัลนัดวัน-เวลา-สถานที่ (บังคับตั้งแต่เฟส 4) ไม่ใช่ confirm เฉย ๆ อีกต่อไป
  const returnDone = () => {
    setReturnTarget(null)
    setSelectedItems(new Set())
    load(true)
  }

  // อัปโหลดใบยืมที่เซ็นแล้ว — ไฟล์ล่าสุดไฟล์เดียวต่อคำขอ อัปใหม่ = ทับของเดิม
  const uploadSignedForm = async (reqId, file) => {
    if (!file) return
    setUploadingId(reqId)
    try {
      await borrowApi.uploadSignedForm(reqId, file)
      load(true)
    } catch (e) {
      setActionError(e.response?.data?.detail ?? 'อัปโหลดไม่สำเร็จ')
    } finally {
      setUploadingId(null)
    }
  }

  const viewPdf = async (id) => await openPdf(borrowApi.downloadPdf(id))
  // ใบเซ็นเก็บในโฟลเดอร์ที่ไม่ได้เสิร์ฟสาธารณะ ต้องดึงผ่าน API ที่ตรวจสิทธิ์แล้วเปิดจาก blob
  const viewSignedForm = async (id) => await openPdf(borrowApi.downloadSignedForm(id))
  const viewReturnPdf = async (id) => await openPdf(borrowApi.downloadReturnPdf(id))
  const viewSignature = async (id, kind) => await openPdf(borrowApi.downloadSignature(id, kind))

  return (
    <div className="px-4 sm:px-6 py-8">
      <h1 className="text-2xl font-semibold text-gray-900 mb-4">คำขอยืมของฉัน</h1>
      {actionError && (
        <div role="alert" className="mb-4 flex items-start justify-between gap-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          <span>{actionError}</span>
          <button onClick={() => setActionError('')} className="shrink-0 text-red-500 hover:underline">ปิด</button>
        </div>
      )}
      {/* ซ่อนแบนเนอร์ถ้าคำขอนั้นถูกยกเลิกไปแล้วในหน้านี้ — เดิมยังขึ้น "รอเจ้าหน้าที่อนุมัติ" ค้าง (R5-07) */}
      {submitted && submitted.submitted !== cancelledCode && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <p className="font-semibold">ส่งคำขอ {submitted.submitted} แล้ว</p>
          <p>รอเจ้าหน้าที่อนุมัติ พออนุมัติแล้วระบบจะแจ้งเตือน ให้ไปรับของที่ <b>{submitted.pickupPlace ?? 'ห้องพัสดุ'}</b></p>
        </div>
      )}

      {/* กรองที่ backend ไม่ใช่ในหน้านี้ — รายการถูกแบ่งหน้า กรองฝั่ง client จะได้ผลแค่หน้าที่โหลดมาแล้ว */}
      {/* มือถือ: ตัวกรอง 3 ตัวแถวเดียว (เดิมเรียงลง 3 แถว) */}
      <div className="grid grid-cols-3 gap-2 mb-4 sm:flex sm:gap-3">
        <select value={filterStatus} onChange={(e) => { setFilterStatus(e.target.value); setPage(1) }}
          className="w-full min-w-0 sm:w-40 rounded-lg border border-gray-300 px-2 py-2 text-sm bg-white sm:px-3 focus:outline-none focus:ring-2 focus:ring-primary-500">
          <option value="">ทุกสถานะ</option>
          {Object.entries({ ...STATUS_LABEL, approved: 'ยังไม่คืน (อนุมัติแล้ว)' }).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={filterCategory} onChange={(e) => { setFilterCategory(e.target.value); setPage(1) }}
          className="w-full min-w-0 sm:w-44 rounded-lg border border-gray-300 px-2 py-2 text-sm bg-white sm:px-3 focus:outline-none focus:ring-2 focus:ring-primary-500">
          <option value="">ทุกหมวดหมู่</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filterType} onChange={(e) => { setFilterType(e.target.value); setPage(1) }}
          className="w-full min-w-0 sm:w-40 rounded-lg border border-gray-300 px-2 py-2 text-sm bg-white sm:px-3 focus:outline-none focus:ring-2 focus:ring-primary-500">
          <option value="">ทุกประเภท</option>
          <option value="durable">ครุภัณฑ์</option>
          <option value="material">วัสดุใช้ซ้ำ</option>
          <option value="consumable">วัสดุสิ้นเปลือง</option>
        </select>
      </div>

      {loading ? (
        <EmptyState>กำลังโหลด…</EmptyState>
      ) : loadError ? (
        <EmptyState>
          โหลดรายการคำขอไม่สำเร็จ{' '}
          <button type="button" onClick={() => load(true)} className="text-primary-600 hover:underline">ลองใหม่</button>
        </EmptyState>
      ) : data.items.length === 0 ? (
        <EmptyState>{filterStatus || filterCategory || filterType ? 'ไม่พบคำขอที่ตรงกับตัวกรอง' : 'ยังไม่มีคำขอยืม'}</EmptyState>
      ) : (
        <div className="space-y-3">
          {data.items.map((req) => {
          const selectableIds = req.status === 'approved'
            ? req.items.filter((i) => !i.returned && !i.return_requested && i.item_status !== 'rejected').map((i) => i.id)
            : []
          const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selectedItems.has(id))
          const lateDays = maxOverdueDays(req)
          // เวลาอัปเดตล่าสุดของใบคืน = ชิ้นสุดท้ายที่ถูกรับคืนจริง (ผู้ยืมต้องรู้ว่าใบสะท้อนถึงเมื่อไหร่)
          const lastReturnAt = req.items.filter((i) => i.returned_at)
            .map((i) => i.returned_at).sort().slice(-1)[0]
          return (
            <div key={req.id} ref={req.id === highlightId ? highlightRef : null}
              className={`bg-white rounded-xl border shadow-sm overflow-hidden ${req.id === highlightId ? 'border-primary-400 ring-2 ring-primary-100' : 'border-gray-200'}`}>
              {/* Header row */}
              <button
                onClick={() => toggleExpand(req.id)}
                className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-50 text-left"
              >
                <div className="flex flex-wrap items-center gap-3 min-w-0">
                  <span className="font-mono text-sm font-semibold text-gray-700">{req.request_code}</span>
                  <BorrowStatusBadge status={req.status} />
                  {/* บอกจำนวนวันที่เกิน ไม่ใช่แค่ "เกินกำหนด" — 1 วันกับ 30 วันคนละเรื่องกันสำหรับคนที่ต้องรีบคืน */}
                  {lateDays > 0 && (
                    <span className="whitespace-nowrap text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700 font-medium">
                      เกินกำหนด {lateDays} วัน
                    </span>
                  )}
                  <span className="text-xs text-gray-400 truncate">
                    {req.items.length} รายการ{req.purpose ? ` · ${req.purpose}` : ''}
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  {req.due_date && (
                    <span className="text-xs text-gray-400">ครบ {formatDate(req.due_date)}</span>
                  )}
                  <span className="text-gray-400 text-xs">{expanded.has(req.id) ? '▲' : '▼'}</span>
                </div>
              </button>

              {/* Expanded detail */}
              {expanded.has(req.id) && (
                <div className="border-t px-4 py-3 space-y-3">
                  {req.status === 'pending' && req.pickup_place && (
                    <div className="rounded-lg bg-gray-50 border border-gray-200 px-3 py-2 text-sm text-gray-700">
                      รอเจ้าหน้าที่อนุมัติ อนุมัติแล้วไปรับของที่ <b>{req.pickup_place}</b>
                    </div>
                  )}
                  {(req.pickup_at || req.pickup_location) && req.status === 'approved' && (
                    <div className="rounded-lg bg-blue-50 border border-blue-100 px-3 py-2 text-sm text-blue-800">
                      <b>{req.pickup_at ? 'นัดรับของ:' : 'รับของที่:'}</b> {req.pickup_at ? formatDateTime(req.pickup_at) : ''}
                      {req.pickup_location ? `${req.pickup_at ? ' ที่ ' : ''}${req.pickup_location}` : ''}
                      {req.pickup_note && <p className="text-xs text-blue-600 mt-0.5">{req.pickup_note}</p>}
                    </div>
                  )}
                  {/* ยังไม่ได้ลงชื่อใบยืม (ยื่นแบบไม่ลงชื่อ/วันคืนถูกปรับตอนอนุมัติ/คำขอเก่า) — ลงชื่อจากเครื่องตัวเองได้เลย (23 พ.ย. 69) */}
                  {['pending', 'approved'].includes(req.status) && !req.handover_at && !req.signed_form_file
                    && !isSigned(req, 'handover_borrower') && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
                      <span className="flex-1">ใบยืมยังไม่มีลายมือชื่อของคุณ ลงชื่อด้วยรหัสผ่านตรงนี้ได้เลย ไม่ต้องไปที่เคาน์เตอร์</span>
                      <button onClick={() => setSignTarget({ req, phase: 'borrow' })}
                        className="rounded-lg bg-amber-600 px-3 py-1 font-semibold text-white hover:bg-amber-700">
                        ลงชื่อใบยืม
                      </button>
                    </div>
                  )}
                  {req.rejection_reason && (
                    <p className="text-sm text-red-600">เหตุผลที่ปฏิเสธ: {req.rejection_reason}</p>
                  )}
                  {req.cancel_reason && (
                    <p className="text-sm text-gray-500">เหตุผลที่ยกเลิก: {req.cancel_reason}</p>
                  )}

                  {/* ── รายการ ── */}
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">รายการอุปกรณ์</p>
                  <div className="divide-y divide-gray-100 rounded-lg border border-gray-100 overflow-hidden">
                    {req.items.map((item) => (
                      <div key={item.id} className="flex items-start justify-between gap-3 px-3 py-2.5 text-sm">
                        <div className="flex min-w-0 items-start gap-2">
                          {selectableIds.includes(item.id) && (
                            <input
                              type="checkbox"
                              checked={selectedItems.has(item.id)}
                              onChange={() => toggleSelect(item.id)}
                              className="mt-1 h-4 w-4 shrink-0 rounded border-gray-300"
                            />
                          )}
                          <div>
                            <span className="text-gray-700">{item.equipment_name ?? item.equipment_id}</span>
                            <span className="ml-2 text-xs text-gray-400">×{item.quantity} {item.equipment_unit ?? ''}</span>
                            {item.fine_rate_snapshot != null && !item.returned && (
                              <span className="ml-2 text-xs text-amber-700">คืนช้าปรับ {fineMoney(item.fine_rate_snapshot)} บาท/วัน</span>
                            )}
                            <ItemLineTag item={item} items={req.items} className="ml-2" />
                            {item.returned ? (
                              <span className={`ml-2 text-xs ${['ok', 'returned_full'].includes(item.condition_on_return) ? 'text-green-600' : 'text-red-500'}`}>
                                {ITEM_CONDITION_LABEL[item.condition_on_return] ?? 'คืนแล้ว'}
                              </span>
                            ) : item.return_requested ? (
                              <span className="ml-2 text-xs text-amber-700">
                                รอเจ้าหน้าที่รับคืน{item.return_appoint_at ? ` · นัด ${formatDateTime(item.return_appoint_at)}` : ''}
                                {item.return_appoint_location ? ` ที่ ${item.return_appoint_location}` : ''}
                              </span>
                            ) : (
                              req.status === 'approved' && item.item_status !== 'rejected' && item.item_type_snapshot === 'consumable' &&
                              <span className="ml-2 text-xs text-primary-500">เบิกแล้ว (รอสรุป)</span>
                            )}
                            {item.renewed_count > 0 && (
                              <span className="ml-2 text-xs text-primary-500">ต่อเวลา {item.renewed_count}×</span>
                            )}
                            {/* วันครบกำหนดใหม่หลังได้ต่อเวลา — backend ส่งค่านี้มาตลอดแต่ไม่เคยถูกแสดง
                                ผู้ยืมจึงเห็นแต่วันเดิมของทั้งคำขอ ไม่รู้ว่าจริง ๆ ต้องคืนวันไหน */}
                            {item.extended_due_date && !item.returned ? (
                              <span className="ml-2 text-xs font-medium text-green-700">
                                กำหนดคืนใหม่ {formatDate(item.extended_due_date)}
                              </span>
                            ) : (
                              /* วันคืนเฉพาะชิ้นนี้ (ไม่ตรงกับวันของทั้งใบที่หัวแถว) — ไม่โชว์ก็เท่ากับบอกวันผิด */
                              !item.returned && hasOwnDueDate(item, req) && (
                                <span className="ml-2 text-xs font-medium text-gray-600">
                                  คืน {formatDate(itemDueDate(item, req))}
                                </span>
                              )
                            )}
                            {/* เกินกำหนดรายชิ้น (8 ก.ย. 69) — ต้องรู้ว่า "ชิ้นไหน" ที่เกิน ไม่ใช่แค่ทั้งใบเกิน */}
                            {overdueDays(item, req) > 0 && (
                              <span className="ml-2 inline-block whitespace-nowrap text-xs font-semibold px-1.5 py-0.5 rounded bg-red-100 text-red-700">
                                เกินกำหนด {overdueDays(item, req)} วัน
                              </span>
                            )}
                            {item.item_status === 'rejected' && (
                              <span className="ml-2 text-xs text-red-500">
                                ไม่อนุมัติ{item.rejection_reason ? `: ${item.rejection_reason}` : ''}
                              </span>
                            )}
                            {item.renew_requested ? (
                              <span className="ml-2 text-xs text-amber-600">
                                รอเจ้าหน้าที่อนุมัติต่อเวลา ({formatDate(item.renew_requested_date)})
                              </span>
                            ) : item.renew_rejected_reason && (
                              <span className="ml-2 text-xs text-red-500">ต่อเวลาถูกปฏิเสธ: {item.renew_rejected_reason}</span>
                            )}
                            {/* ค่าปรับของตัวเองพร้อมที่มา — ต้องรู้ตั้งแต่ในระบบ ไม่ใช่รู้ตอนไปถึงเคาน์เตอร์ */}
                            {item.fine_status !== 'none' && (
                              <span className={`ml-2 text-xs font-medium px-1.5 py-0.5 rounded ${FINE_STATUS[item.fine_status]?.cls}`}>
                                ค่าปรับ {fineMoney(item.fine_total)} บาท
                                {item.fine_days_late > 0 && ` (ล่าช้า ${item.fine_days_late} วัน)`}
                                {' · '}{FINE_STATUS[item.fine_status]?.label}
                                {item.fine_waiver_name && ` โดย ${item.fine_waiver_name}`}
                              </span>
                            )}
                          </div>
                        </div>
                        {req.status === 'approved' && !item.returned && !item.renew_requested
                          && item.item_status !== 'rejected' && (
                          <button
                            onClick={() => setRenewTarget({ reqId: req.id, item })}
                            className="h-9 shrink-0 whitespace-nowrap rounded-lg border border-gray-300 bg-white px-3 text-sm text-gray-700 hover:bg-gray-50"
                          >
                            ต่อเวลา
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* ── การจัดการ ── */}
                  {selectableIds.length > 0 && (
                    <div className="flex items-center justify-between">
                      {selectableIds.length > 1 ? (
                        <button
                          onClick={() => setSelectedItems(allSelected ? new Set() : new Set(selectableIds))}
                          className="text-xs text-gray-500 hover:underline"
                        >
                          {allSelected ? 'ยกเลิกเลือกทั้งหมด' : 'เลือกทั้งหมด'}
                        </button>
                      ) : <span />}
                      {selectedItems.size > 0 && (
                        <button
                          onClick={() => setReturnTarget({
                            reqId: req.id, itemIds: [...selectedItems], location: req.pickup_location,
                          })}
                          className="h-9 rounded-lg bg-primary-600 px-4 text-sm font-semibold text-white hover:bg-primary-700"
                        >
                          แจ้งขอคืนที่เลือก ({selectedItems.size})
                        </button>
                      )}
                    </div>
                  )}

                  {/* ── เอกสาร ── ใบยืมกับใบคืนคนละบรรทัด พร้อมบอกว่าฉบับที่เห็นสะท้อนถึงเมื่อไหร่ */}
                  <div className="rounded-lg border border-gray-200 divide-y divide-gray-100">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                      {/* อัปโหลดใบที่เซ็นแล้ว = ใบนั้นแทนที่ใบยืมเปล่าไปเลย (8 ก.ย. 69) ไม่ต้องมี 2 ปุ่มให้เลือกผิด */}
                      {req.signed_form_file ? (
                        <>
                          <button onClick={() => viewSignedForm(req.id)}
                            className="text-sm font-medium text-emerald-700 hover:underline">
                            ดูใบยืมที่เซ็นแล้ว
                          </button>
                          <span className="text-xs text-gray-400">
                            อัปโหลดเมื่อ {formatDateTime(req.signed_form_at)}
                          </span>
                          <button onClick={() => viewPdf(req.id)}
                            className="text-xs text-gray-400 hover:underline">ดูใบเปล่าที่ระบบออกให้</button>
                        </>
                      ) : (
                        <button onClick={() => viewPdf(req.id)}
                          className="text-sm font-medium text-primary-600 hover:underline">
                          {req.status === 'pending' ? 'ดูใบร่างคำขอ'
                            : isSigned(req, 'handover_borrower') ? 'ดูใบยืม (ลงนามในระบบแล้ว)' : 'ดูใบยืม (ยังไม่ได้เซ็น)'}
                        </button>
                      )}
                      {req.status === 'approved' && (
                        <label className={`ml-auto rounded-lg border border-gray-300 px-3 py-1 text-xs font-medium
                          ${uploadingId === req.id ? 'opacity-50' : 'cursor-pointer hover:bg-gray-50'}`}>
                          {uploadingId === req.id ? 'กำลังอัปโหลด…'
                            : req.signed_form_file ? 'อัปโหลดใบใหม่ (ทับของเดิม)' : 'อัปโหลดใบที่เซ็นแล้ว'}
                          <input type="file" accept=".pdf,image/*" className="hidden"
                            disabled={uploadingId === req.id}
                            onChange={(e) => { uploadSignedForm(req.id, e.target.files[0]); e.target.value = '' }} />
                        </label>
                      )}
                    </div>
                    {/* ลายเซ็นบนหน้าจอ (เฟส 11) — ผู้ยืมเปิดดูของตัวเองได้ ผ่าน endpoint ที่ตรวจสิทธิ์ + ลง audit */}
                    {/* handover_at ด้วย — จ่ายของด้วยใบที่อัปโหลดแล้วไม่มีลายเซ็นบนจอ แต่ผู้ยืมต้องเห็นว่ารับของแล้ว */}
                    {(req.signatures?.length > 0 || req.esignatures?.length > 0 || req.handover_at) && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                        {req.handover_at && (
                          <span className="text-xs text-gray-500">
                            รับของแล้ว {formatDateTime(req.handover_at)}{req.handover_by_name ? ` · ผู้จ่าย ${req.handover_by_name}` : ''}
                          </span>
                        )}
                        {req.signatures.map((kind) => (
                          <button key={kind} onClick={() => viewSignature(req.id, kind)}
                            className="text-sm text-primary-600 hover:underline">
                            ✍ {SIGNATURE_LABEL[kind]}
                          </button>
                        ))}
                        {req.esignatures?.map((e) => (
                          <span key={e.kind} className="text-xs text-gray-500">✔ {esignText(e)}</span>
                        ))}
                      </div>
                    )}
                    {req.items.some((i) => i.returned) && (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                        <button onClick={() => viewReturnPdf(req.id)}
                          className="text-sm font-medium text-emerald-600 hover:underline">
                          ดูใบรับคืน
                        </button>
                        {!isSigned(req, 'return_borrower') && (
                          <button onClick={() => setSignTarget({ req, phase: 'return' })}
                            className="ml-auto rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700">
                            ลงชื่อใบคืน
                          </button>
                        )}
                        {lastReturnAt && (
                          <span className="text-xs text-gray-400">
                            รับคืนชิ้นล่าสุดเมื่อ {formatDateTime(lastReturnAt)}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* ── การจัดการ ── */}
                  {req.status === 'pending' && (
                    <div className="flex gap-2 pt-1">
                      <button onClick={() => setCancelTarget(req)}
                        className="text-sm text-red-600 hover:underline">
                        ยกเลิกคำขอ
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )})}
        </div>
      )}

      <Pagination page={page} total={data.total} pageSize={10} onChange={setPage} />

      {renewTarget && (
        <RenewModal
          item={renewTarget.item}
          requestId={renewTarget.reqId}
          onClose={() => setRenewTarget(null)}
          onDone={() => { setRenewTarget(null); load(true) }}
        />
      )}

      {signTarget && (
        <SignPasswordModal
          title={signTarget.phase === 'borrow' ? `ลงชื่อใบยืม ${signTarget.req.request_code}` : `ลงชื่อใบคืน ${signTarget.req.request_code}`}
          onSign={async (pw) => { await borrowApi.selfSign(signTarget.req.id, signTarget.phase, pw); setSignTarget(null); load() }}
          onClose={() => setSignTarget(null)}>
          <p className="text-sm text-gray-600">
            {signTarget.phase === 'borrow'
              ? 'ยืนยันว่าขอยืมอุปกรณ์ตามรายการในใบยืม และรับรองว่าจะดูแลรักษาและคืนภายในกำหนด'
              : 'ยืนยันว่าได้คืนอุปกรณ์ และรับทราบสภาพเมื่อคืน/ค่าปรับตามที่เจ้าหน้าที่บันทึกไว้ในใบคืน'}
          </p>
          {signTarget.phase === 'return' && (
            <button type="button" onClick={() => viewReturnPdf(signTarget.req.id)}
              className="text-sm font-medium text-emerald-600 hover:underline">เปิดดูใบคืนก่อนลงชื่อ</button>
          )}
        </SignPasswordModal>
      )}

      {cancelTarget && (
        <ReasonModal
          title="ยกเลิกคำขอยืม"
          message={`ยกเลิกคำขอ ${cancelTarget.request_code}?\nอุปกรณ์ที่กันไว้ให้จะถูกปล่อยคืนให้คนอื่นยืมได้ทันที`}
          presets={CANCEL_REASONS}
          confirmLabel="ยกเลิกคำขอ"
          danger
          onCancel={() => setCancelTarget(null)}
          onConfirm={async (reason) => {
            await borrowApi.cancel(cancelTarget.id, reason)
            setCancelledCode(cancelTarget.request_code)
            setCancelTarget(null)
            load(true)
          }}
        />
      )}

      {returnTarget && (
        <ReturnAppointModal
          requestId={returnTarget.reqId}
          itemIds={returnTarget.itemIds}
          defaultLocation={returnTarget.location}
          onClose={() => setReturnTarget(null)}
          onDone={returnDone}
        />
      )}
    </div>
  )
}
