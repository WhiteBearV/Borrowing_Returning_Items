import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { borrowApi } from '../../api/borrowApi.js'
import { equipmentApi } from '../../api/equipmentApi.js'
import ConfirmModal from '../../components/common/ConfirmModal.jsx'
import ReasonModal from '../../components/common/ReasonModal.jsx'
import { useAuthContext } from '../../context/AuthContext.jsx'
import { isSuperadmin } from '../../utils/role.js'
import Pagination from '../../components/common/Pagination.jsx'
import SwapModal from '../../components/borrow/SwapModal.jsx'
import { ReturnModal, CONDITION_LABEL } from '../../components/borrow/ReturnModal.jsx'
import { SignatureModal, SIGNATURE_LABEL, esignText, isSigned } from '../../components/borrow/SignatureModal.jsx'
import BorrowStatusBadge, { STATUS_LABEL } from '../../components/borrow/BorrowStatusBadge.jsx'
import { openPdf } from '../../utils/openPdf.js'
import { formatDate, formatDateTime } from '../../utils/formatDate.js'
import { itemDueDate, hasOwnDueDate } from '../../utils/dueDate.js'
import EmptyState from '../../components/common/EmptyState.jsx'
import QrScanModal from '../../components/common/QrScanModal.jsx'
import { downloadCsv, fetchAllPages } from '../../utils/csv.js'
import ItemLineTag from '../../components/borrow/ItemLineTag.jsx'

const imgSrc = (url) => (url?.startsWith('/') ? `${import.meta.env.VITE_API_URL || 'http://localhost:8000'}${url}` : url)

// เหตุผลสำเร็จรูปตอนลบ (ซ่อน) ประวัติ — ของจริงที่ทำให้ต้องลบคือบันทึกผิด ไม่ใช่ "ไม่อยากให้เห็น"
const HIDE_PRESETS = ['บันทึกซ้ำ', 'ข้อมูลทดสอบระบบ', 'สร้างผิดคน/ผิดรายการ']

export default function AllBorrowsPage() {
  const { user } = useAuthContext()
  const canDelete = isSuperadmin(user)
  const [hideTarget, setHideTarget] = useState(null) // { id, code }
  const [hidden, setHidden] = useState(null) // null = ยังไม่เปิดดูรายการที่ซ่อน
  const loadHidden = () => borrowApi.listHidden().then(setHidden)
  const [searchParams, setSearchParams] = useSearchParams()
  const highlightId = searchParams.get('request')
  const [data, setData] = useState({ items: [], total: 0 })
  const [filterStatus, setFilterStatus] = useState('')
  const [overdueOnly, setOverdueOnly] = useState(false)
  const [search, setSearch] = useState(searchParams.get('q') || '')  // ?q= จากหน้าตรวจสอบระบบ
  const [filterCategory, setFilterCategory] = useState('')
  const [filterType, setFilterType] = useState('')
  const [categories, setCategories] = useState([])
  const [page, setPage] = useState(1)
  const [expanded, setExpanded] = useState(highlightId)
  const [swapTarget, setSwapTarget] = useState(null) // { item, req } — เปลี่ยนตัวระหว่างยืม
  const [returnTarget, setReturnTarget] = useState(null) // { requestId, itemId }
  const [signTarget, setSignTarget] = useState(null) // { id, code, mode } — เซ็นรับของ/รับคืน (เฟส 11)
  const [confirmDelete, setConfirmDelete] = useState(null) // { id, code }
  const [loading, setLoading] = useState(true)
  const [scanning, setScanning] = useState(false)
  const [scanMsg, setScanMsg] = useState('')
  const [actionError, setActionError] = useState('') // แทน alert() ของเบราว์เซอร์
  const [exporting, setExporting] = useState(false)
  const highlightRef = useRef(null)

  // พิมพ์ค้นทีละตัว = ยิงหลายรอบ — รับเฉพาะคำตอบของรอบล่าสุด ไม่งั้นผลของคำค้นเก่าที่มาช้าทับผลที่ถูก
  const loadSeq = useRef(0)
  const load = () => {
    const seq = ++loadSeq.current
    setLoading(true)
    borrowApi.list({
      status: filterStatus || undefined, overdue_only: overdueOnly || undefined,
      search: search || undefined, page, page_size: 20,
      category_id: filterCategory || undefined, item_type: filterType || undefined,
    }).then((res) => { if (seq === loadSeq.current) setData(res) })
      .finally(() => { if (seq === loadSeq.current) setLoading(false) })
  }

  // สแกนรับคืนที่เคาน์เตอร์: หาชิ้นที่ยังไม่คืนของอุปกรณ์ตัวนี้ — เจอใบเดียวเปิดโมดัลรับคืนเลย
  // เจอหลายใบ (วัสดุก้อนเดียวกันที่หลายคนยืม) หรือไม่เจอ = กรองรายการด้วยรหัสให้เลือกเอง
  const handleScan = async ({ equipmentId, code }) => {
    setScanning(false)
    setScanMsg('')
    try {
      const eq = equipmentId
        ? await equipmentApi.get(equipmentId)
        : (await equipmentApi.list({ search: code, page_size: 5 })).items
          .find((e) => [e.code, e.asset_number].some((v) => v?.toLowerCase() === code.toLowerCase()))
      if (!eq) {
        setScanMsg(`ไม่พบอุปกรณ์รหัส ${code}`)
        return
      }
      const res = await borrowApi.list({ status: 'approved', search: eq.code, page_size: 20 })
      const hits = res.items.flatMap((req) => req.items
        .filter((i) => i.equipment_id === eq.id && !i.returned && i.item_status !== 'rejected')
        .map((item) => ({ requestId: req.id, item, req })))
      if (hits.length === 1) return setReturnTarget(hits[0])
      setScanMsg(hits.length
        ? `${eq.code} มีผู้ยืมค้างอยู่ ${hits.length} ใบ เลือกใบที่จะรับคืนจากรายการด้านล่าง`
        : `${eq.code} (${eq.name}) ไม่มีรายการที่รอรับคืน`)
      setOverdueOnly(false)
      setFilterStatus('approved')
      setSearch(eq.code)
      setPage(1)
    } catch {
      setScanMsg('ค้นหาอุปกรณ์จากการสแกนไม่สำเร็จ')
    }
  }

  // ส่งออก 1 แถวต่อ 1 ชิ้น (ไม่ใช่ต่อใบ) ตามตัวกรองปัจจุบัน — วันคืน/ค่าปรับอยู่ระดับรายชิ้นอยู่แล้ว
  const exportCsv = async () => {
    setExporting(true)
    try {
      const reqs = await fetchAllPages(borrowApi.list, {
        status: filterStatus || undefined, overdue_only: overdueOnly || undefined, search: search || undefined,
        category_id: filterCategory || undefined, item_type: filterType || undefined,
      })
      const itemState = (i) => (i.item_status === 'rejected' ? 'ไม่อนุมัติ' : i.returned ? 'คืนแล้ว' : '')
      downloadCsv('borrow-history', [
        'เลขคำขอ', 'ผู้ยืม', 'รหัสประจำตัว', 'สถานะคำขอ', 'ยื่นเมื่อ', 'อนุมัติเมื่อ', 'ผู้อนุมัติ', 'วัตถุประสงค์',
        'อุปกรณ์', 'รหัสอุปกรณ์', 'จำนวน', 'หน่วย', 'สถานะรายการ', 'กำหนดคืน', 'คืนเมื่อ', 'สภาพเมื่อคืน',
        'ค่าปรับรวม (บาท)',
      ], reqs.flatMap((r) => r.items.map((i) => [
        r.request_code, r.student_name, r.borrower_identifier ?? r.student_number, STATUS_LABEL[r.status] ?? r.status,
        formatDateTime(r.requested_at), r.approved_at ? formatDateTime(r.approved_at) : '', r.approver_name, r.purpose,
        i.equipment_name, i.equipment_code, i.quantity, i.equipment_unit, itemState(i),
        i.item_status === 'rejected' ? '' : formatDate(itemDueDate(i, r)),
        i.returned_at ? formatDateTime(i.returned_at) : '', CONDITION_LABEL[i.condition_on_return] ?? '',
        i.fine_total || '',
      ])))
    } finally {
      setExporting(false)
    }
  }

  useEffect(() => { load() }, [filterStatus, overdueOnly, search, page, filterCategory, filterType])

  useEffect(() => { equipmentApi.listCategories().then(setCategories).catch(() => {}) }, [])

  // มาจากลิงก์แจ้งเตือน — คำขออาจไม่อยู่ในหน้า/ตัวกรองสถานะปัจจุบัน ดึงมาแสดงแยกแล้ว scroll ไปหา
  useEffect(() => {
    if (!highlightId) return
    borrowApi.get(highlightId).then((req) => {
      setData((d) => (d.items.some((i) => i.id === req.id) ? d : { ...d, items: [req, ...d.items] }))
      setExpanded(req.id)
    }).catch(() => {})
  }, [highlightId])

  useEffect(() => {
    if (highlightId && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
      setSearchParams({}, { replace: true })
    }
  }, [highlightId, data.items])

  return (
    <div className="px-6 py-8">
      {actionError && (
        <div role="alert" className="mb-4 flex items-start justify-between gap-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          <span>{actionError}</span>
          <button onClick={() => setActionError('')} className="shrink-0 text-red-500 hover:underline">ปิด</button>
        </div>
      )}
      {/* หัวข้อ+ปุ่มแถวบน · ค้นหา+ตัวกรองแถวล่าง — เดิมอัด 7 ชิ้นแถวเดียว ช่องค้นหาถูกบีบจนอ่านคำค้นไม่ออก */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">ประวัติการยืมทั้งหมด</h1>
        <div className="flex gap-2">
        <button type="button" onClick={() => setScanning(true)}
          className="shrink-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-50">
          สแกนรับคืน
        </button>
        <button type="button" onClick={exportCsv} disabled={exporting || data.total === 0}
          className="shrink-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          {exporting ? 'กำลังสร้างไฟล์…' : 'ส่งออก CSV'}
        </button>
        </div>
      </div>
      {/* มือถือ: ค้นหาเต็มแถว + ตัวกรอง 3 ตัวแถวเดียว (เดิมเรียงลง 4 แถว ดันรายการลงไปครึ่งจอ) */}
      <div className="mb-6 grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1) }}
          placeholder="ค้นหาชื่อ/รหัสนักศึกษา/ชื่ออุปกรณ์…"
          className="col-span-3 w-full min-w-0 sm:min-w-[18rem] sm:flex-1 rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary-500"
        />
        <select
          value={overdueOnly ? 'overdue' : filterStatus}
          onChange={(e) => {
            const v = e.target.value
            setOverdueOnly(v === 'overdue')
            setFilterStatus(v === 'overdue' ? '' : v)
            setPage(1)
          }}
          className="w-full min-w-0 sm:w-48 shrink-0 rounded-lg border border-gray-300 px-2 py-2 sm:px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary-500"
        >
          <option value="">ทุกสถานะ</option>
          {Object.entries({ ...STATUS_LABEL, approved: 'ยังไม่คืน (อนุมัติแล้ว)' }).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          <option value="overdue">เกินกำหนด</option>
        </select>
        <select value={filterCategory} onChange={(e) => { setFilterCategory(e.target.value); setPage(1) }}
          className="w-full min-w-0 sm:w-44 shrink-0 rounded-lg border border-gray-300 px-2 py-2 sm:px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary-500">
          <option value="">ทุกหมวดหมู่</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select value={filterType} onChange={(e) => { setFilterType(e.target.value); setPage(1) }}
          className="w-full min-w-0 sm:w-40 shrink-0 rounded-lg border border-gray-300 px-2 py-2 sm:px-3 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary-500">
          <option value="">ทุกประเภท</option>
          <option value="durable">ครุภัณฑ์</option>
          <option value="material">วัสดุใช้ซ้ำ</option>
          <option value="consumable">วัสดุสิ้นเปลือง</option>
        </select>
      </div>

      {scanning && <QrScanModal title="สแกนอุปกรณ์ที่รับคืน" onResult={handleScan} onClose={() => setScanning(false)} />}
      {scanMsg && (
        <p className="mb-4 rounded-lg bg-primary-50 border border-primary-100 px-3 py-2 text-sm text-gray-700">{scanMsg}</p>
      )}

      {loading ? (
        <EmptyState>กำลังโหลด…</EmptyState>
      ) : data.items.length === 0 ? (
        <EmptyState>ไม่พบรายการ</EmptyState>
      ) : (
        <div className="space-y-3">
          {data.items.map((req) => (
            <div key={req.id} ref={req.id === highlightId ? highlightRef : null}
              className={`bg-white rounded-xl border shadow-sm overflow-hidden ${req.id === highlightId ? 'border-primary-400 ring-2 ring-primary-100' : 'border-gray-200'}`}>
              <button
                onClick={() => setExpanded(expanded === req.id ? null : req.id)}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 hover:bg-gray-50 text-left"
              >
                <div className="flex flex-col gap-1 min-w-0">
                  {/* เลขคำขอห้ามตัดกลางเลข (มือถือเคยขึ้น "REQ-2026-" แล้วขึ้นบรรทัดใหม่) — ป้ายตกบรรทัดแทน */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="whitespace-nowrap font-mono text-sm font-semibold text-gray-700">{req.request_code}</span>
                    <BorrowStatusBadge status={req.status} />
                    {req.is_overdue && <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-600 font-medium">เกินกำหนด</span>}
                  </div>
                  <span className="text-xs text-gray-500 truncate">
                    ผู้ยืม: {req.student_name ?? '—'}{req.student_number ? ` (${req.student_number})` : ''}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  {req.due_date && <span className="whitespace-nowrap text-xs text-gray-400">ครบ {formatDate(req.due_date)}</span>}
                  <span className="text-xs text-gray-400">{expanded === req.id ? '▲' : '▼'}</span>
                </div>
              </button>

              {expanded === req.id && (
                <div className="border-t px-4 py-3 space-y-3">
                  {req.pickup_at && (
                    <p className="text-sm text-blue-700">
                      นัดรับของ: {formatDateTime(req.pickup_at)}
                      {req.pickup_location ? ` ที่ ${req.pickup_location}` : ''}
                    </p>
                  )}
                  {req.purpose && <p className="text-sm text-gray-500">วัตถุประสงค์: {req.purpose}</p>}
                  {/* จ่ายของแล้ว (เฟส 11) — ลายเซ็นเปิดดูผ่าน endpoint ที่ตรวจสิทธิ์ ไม่มี URL สาธารณะ */}
                  {req.handover_at && (
                    <p className="text-sm text-gray-600">
                      จ่ายของแล้ว {formatDateTime(req.handover_at)}
                      {req.handover_by_name ? ` โดย ${req.handover_by_name}` : ''}
                      {req.signatures?.map((kind) => (
                        <button key={kind}
                          onClick={async () => await openPdf(borrowApi.downloadSignature(req.id, kind))}
                          className="ml-2 text-primary-600 hover:underline">
                          ✍ {SIGNATURE_LABEL[kind]}
                        </button>
                      ))}
                      {req.esignatures?.map((e) => (
                        <span key={e.kind} className="block text-xs text-gray-500">✔ {esignText(e)}</span>
                      ))}
                    </p>
                  )}
                  {/* ใบยืมที่ผู้ยืมเซ็นแล้วอัปโหลดมา — แอดมินต้องเปิดตรวจก่อนจ่ายของได้โดยไม่ต้องรอกระดาษ */}
                  {req.signed_form_file && (
                    <p className="text-sm">
                      <button onClick={async () => await openPdf(borrowApi.downloadSignedForm(req.id))}
                        className="text-emerald-700 hover:underline">
                        📎 ใบยืมที่เซ็นแล้ว ({formatDateTime(req.signed_form_at)})
                      </button>
                    </p>
                  )}

                  <div className="rounded-lg border border-gray-100 overflow-hidden divide-y divide-gray-100">
                    {req.items.map((item) => {
                      const isConsumable = item.item_type_snapshot === 'consumable'
                      return (
                      <div key={item.id} className="flex items-start justify-between px-3 py-2 text-sm gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-gray-700">{item.equipment_name ?? item.equipment_id}</span>
                            <span className="text-gray-400">×{item.quantity} {item.equipment_unit ?? ''}</span>
                            <ItemLineTag item={item} items={req.items} />
                            {isConsumable && <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-600">วัสดุสิ้นเปลือง</span>}
                            {item.returned ? (
                              <span className={`text-xs ${['ok', 'returned_full'].includes(item.condition_on_return) ? 'text-green-600' : 'text-red-500'}`}>
                                {CONDITION_LABEL[item.condition_on_return] ?? 'สรุปแล้ว'}
                              </span>
                            ) : (
                              // ชิ้นที่ไม่อนุมัติไม่เคยออกจากคลัง — ห้ามขึ้น "เบิกแล้ว/ยังไม่คืน" คู่กับ "ไม่อนุมัติ" (QA-24)
                              req.status === 'approved' && item.item_status !== 'rejected' && <span className="text-xs text-primary-500">{isConsumable ? 'เบิกแล้ว (รอสรุป)' : 'ยังไม่คืน'}</span>
                            )}
                            {!item.returned && item.return_requested && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700 font-medium">
                                นัดคืน {item.return_appoint_at ? formatDateTime(item.return_appoint_at) : 'แล้ว'}
                                {item.return_appoint_location ? ` · ${item.return_appoint_location}` : ''}
                              </span>
                            )}
                            {/* รายการที่ได้ต่อเวลาแล้วมีวันครบกำหนดของตัวเอง ต่างจากวันของทั้งคำขอที่หัวแถว */}
                            {item.extended_due_date && !item.returned ? (
                              <span className="text-xs font-medium text-green-700">
                                กำหนดคืนใหม่ {formatDate(item.extended_due_date)}
                              </span>
                            ) : (
                              !item.returned && hasOwnDueDate(item, req) && (
                                <span className="text-xs font-medium text-gray-600">
                                  คืน {formatDate(itemDueDate(item, req))}
                                </span>
                              )
                            )}
                            {item.item_status === 'rejected' && (
                              <span className="text-xs text-red-500">
                                ไม่อนุมัติ{item.rejection_reason ? `: ${item.rejection_reason}` : ''}
                              </span>
                            )}
                          </div>
                          {item.damage_note && <p className="text-xs text-gray-400 mt-0.5">หมายเหตุ: {item.damage_note}</p>}
                          {item.damage_photo_urls?.length > 0 && (
                            <div className="mt-1 flex flex-wrap gap-1.5">
                              {item.damage_photo_urls.map((url) => (
                                <a key={url} href={imgSrc(url)} target="_blank" rel="noreferrer">
                                  <img src={imgSrc(url)} alt="ความเสียหาย" className="w-12 h-12 rounded object-cover border" />
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                        {req.status === 'approved' && !item.returned && item.item_status !== 'rejected' && (
                          <div className="flex shrink-0 gap-1.5">
                            {!isConsumable && item.quantity === 1 && (
                              <button onClick={() => setSwapTarget({ item, req })}
                                className="shrink-0 text-xs rounded-lg bg-amber-50 text-amber-700 px-3 py-1 hover:bg-amber-100 font-medium">
                                เปลี่ยนตัว
                              </button>
                            )}
                            <button
                              onClick={() => setReturnTarget({ requestId: req.id, item, req })}
                              className="shrink-0 text-xs rounded-lg bg-primary-50 text-primary-600 px-3 py-1 hover:bg-primary-100 font-medium"
                            >
                              {isConsumable ? 'สรุปผล' : 'รับคืน'}
                            </button>
                          </div>
                        )}
                      </div>
                    )})}
                  </div>

                  <div className="flex items-center gap-4 pt-1">
                    {/* จ่ายของ + เซ็นรับบนหน้าจอ (เฟส 11) — ไม่บังคับ แต่ถ้าทำแล้วลายเซ็นจะขึ้นบนใบยืม */}
                    {/* ผู้ยืมอัปโหลดใบยืมที่เซ็นแล้ว = มีลายเซ็นแล้ว แค่บันทึกว่าจ่ายของ ไม่ต้องเซ็นซ้ำบนจอ (10 พ.ย. 69) */}
                    {/* ผู้ยืมลงชื่อแล้ว (ตอนยื่น/จากมือถือ) หรืออัปโหลดใบที่เซ็นแล้ว = กดปุ่มเดียวจ่ายของ (23 พ.ย. 69) */}
                    {req.status === 'approved' && !req.handover_at && (req.signed_form_file || isSigned(req, 'handover_borrower')) && (
                      <button
                        onClick={async () => {
                          try { await borrowApi.handover(req.id); load() }
                          catch (err) { setActionError(err.response?.data?.detail ?? 'บันทึกจ่ายของไม่สำเร็จ') }
                        }}
                        className="text-sm rounded-lg bg-primary-50 text-primary-700 px-3 py-1 hover:bg-primary-100 font-medium border border-primary-200"
                      >
                        บันทึกจ่ายของ
                      </button>
                    )}
                    {req.status === 'approved' && !req.handover_at && !req.signed_form_file && !isSigned(req, 'handover_borrower') && (
                      <button
                        onClick={() => setSignTarget({ id: req.id, code: req.request_code, name: req.student_name, mode: 'handover', signed: (req.esignatures ?? []).map((e) => e.kind) })}
                        className="text-sm rounded-lg bg-primary-50 text-primary-700 px-3 py-1 hover:bg-primary-100 font-medium border border-primary-200"
                      >
                        จ่ายของ + ลงชื่อใบยืม
                      </button>
                    )}
                    {req.items?.some((i) => i.returned) && !(isSigned(req, 'return_borrower') && isSigned(req, 'return_staff')) && (
                      <button
                        onClick={() => setSignTarget({ id: req.id, code: req.request_code, name: req.student_name, mode: 'return', signed: (req.esignatures ?? []).map((e) => e.kind) })}
                        className="text-sm rounded-lg bg-emerald-50 text-emerald-700 px-3 py-1 hover:bg-emerald-100 font-medium border border-emerald-200"
                      >
                        ลงชื่อใบคืน
                      </button>
                    )}
                    {req.status === 'approved' && req.items.some((i) => !i.returned && i.item_type_snapshot === 'durable') && (
                      <button
                        onClick={() => setConfirmDelete({ id: req.id, code: req.request_code, action: 'returnAll' })}
                        className="text-sm rounded-lg bg-green-50 text-green-700 px-3 py-1 hover:bg-green-100 font-medium border border-green-200"
                      >
                        รับคืนครุภัณฑ์ทั้งหมด
                      </button>
                    )}
                    <button
                      onClick={async () => await openPdf(borrowApi.downloadPdf(req.id))}
                      className="text-sm text-primary-600 hover:underline"
                    >
                      {req.status === 'pending' ? 'ดูใบร่างคำขอ' : 'ดูใบยืม'}
                    </button>
                    {req.items?.some((i) => i.returned) && (
                      <button
                        onClick={async () => await openPdf(borrowApi.downloadReturnPdf(req.id))}
                        className="text-sm text-emerald-600 hover:underline"
                      >
                        ดูใบรับคืน
                      </button>
                    )}
                    {canDelete && ['completed', 'rejected', 'cancelled'].includes(req.status) && (
                      <button
                        onClick={() => setHideTarget({ id: req.id, code: req.request_code })}
                        className="text-sm text-red-500 hover:underline ml-auto"
                      >
                        ลบประวัติ
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Pagination page={page} total={data.total} pageSize={20} onChange={setPage} />

      {canDelete && (
        <div className="mt-8">
          <button onClick={() => (hidden ? setHidden(null) : loadHidden())}
            className="text-sm text-gray-500 hover:underline">
            {hidden ? 'ซ่อนรายการ' : 'ดูประวัติที่ถูกลบ (กู้คืนได้)'}
          </button>
          {hidden && (hidden.length === 0
            ? <p className="mt-2 text-sm text-gray-400">ไม่มีประวัติที่ถูกลบ</p>
            : (
              <div className="mt-2 divide-y rounded-xl border bg-white">
                {hidden.map((h) => (
                  <div key={h.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
                    <span className="font-mono">{h.request_code}</span>
                    <span className="text-gray-600">{h.borrower_name} {h.borrower_identifier}</span>
                    <span className="text-gray-400">
                      ลบเมื่อ {formatDateTime(h.deleted_at)} โดย {h.deleted_by_name ?? '—'} · {h.delete_reason}
                    </span>
                    <button onClick={async () => { await borrowApi.restore(h.id); loadHidden(); load() }}
                      className="ml-auto text-primary-600 hover:underline">กู้คืน</button>
                  </div>
                ))}
              </div>
            ))}
        </div>
      )}

      {hideTarget && (
        <ReasonModal
          title="ลบประวัติการยืม"
          message={`ลบ "${hideTarget.code}" ออกจากทุกหน้าจอและสถิติ\nกู้คืนได้ที่ "ดูประวัติที่ถูกลบ" ท้ายหน้านี้ ระบบจะบันทึกการลบพร้อมเหตุผลไว้ใน Audit`}
          presets={HIDE_PRESETS}
          confirmLabel="ลบ"
          danger
          onCancel={() => setHideTarget(null)}
          onConfirm={async (reason) => {
            await borrowApi.deleteRequest(hideTarget.id, reason)
            setHideTarget(null)
            load()
            if (hidden) loadHidden()
          }}
        />
      )}

      {signTarget && (
        <SignatureModal
          requestId={signTarget.id}
          requestCode={signTarget.code}
          borrowerName={signTarget.name}
          mode={signTarget.mode}
          signed={signTarget.signed}
          onClose={() => setSignTarget(null)}
          onDone={() => { setSignTarget(null); load() }}
        />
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

      {confirmDelete && (
        <ConfirmModal
          title="รับคืนทั้งหมด"
          message={`รับคืนครุภัณฑ์ทุกชิ้นในคำขอ "${confirmDelete.code}" (สภาพปกติทั้งหมด)?\nวัสดุสิ้นเปลืองต้องสรุปผลทีละชิ้น`}
          confirmLabel="ยืนยันรับคืน"
          onConfirm={async () => {
            const { id } = confirmDelete
            setConfirmDelete(null)
            await borrowApi.returnAll(id)
            load()
          }}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  )
}
