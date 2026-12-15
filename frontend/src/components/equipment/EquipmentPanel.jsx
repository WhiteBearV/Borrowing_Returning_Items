import { useEffect, useState } from 'react'
import { equipmentApi } from '../../api/equipmentApi.js'
import { daysSinceTH, formatAge, formatDate, formatMoney } from '../../utils/formatDate.js'
import Menu from '../common/Menu.jsx'
import StatusBadge from './StatusBadge.jsx'

const TYPE_LABEL = { durable: 'ครุภัณฑ์', material: 'วัสดุใช้ซ้ำ', consumable: 'วัสดุสิ้นเปลือง' }
const IMG_BASE = import.meta.env.VITE_API_URL || 'http://localhost:8000'
const imageSrc = (url) => (url?.startsWith('/') ? `${IMG_BASE}${url}` : url)
const ROOM_PREVIEW = 8 // ห้องที่มีหลายหน่วยโชว์แค่นี้ก่อน กด "แสดงอีก" ค่อยกาง

/** รูปอุปกรณ์ — ไฟล์หาย/เสีย ขึ้นช่อง "ไม่มีรูป" แทนไอคอนรูปแตกของเบราว์เซอร์ */
export function EquipmentImage({ url, className, label = 'ยังไม่มีรูป' }) {
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [url])
  if (!url || broken) {
    return (
      <div className={`flex items-center justify-center rounded-lg border border-dashed border-gray-300 bg-gray-50 text-center text-xs leading-tight text-gray-400 ${className}`}>
        {label}
      </div>
    )
  }
  return <img src={imageSrc(url)} alt="" onError={() => setBroken(true)} className={`rounded-lg border border-gray-200 bg-white object-cover ${className}`} />
}

function HolderLine({ h }) {
  const late = h.due_date ? daysSinceTH(h.due_date) : 0
  return (
    <span>
      {h.holder_name ?? 'มีผู้ยืมอยู่'}{h.student_number ? ` (${h.student_number})` : ''}{h.quantity > 1 ? ` ×${h.quantity}` : ''}
      {late > 0
        ? <span className="ml-1 font-medium text-st-bad">· เกินกำหนด {late} วัน</span>
        : h.due_date && <span className="text-gray-500"> · คืน {formatDate(h.due_date)}</span>}
    </span>
  )
}

/**
 * แผงขวาของหน้าจัดการอุปกรณ์ (4 ธ.ค. 69) — ทุกอย่างของรุ่นเดียวอยู่ที่เดียว แทนลิงก์ 7 ตัวต่อแถวและการกางแถวในตาราง
 * eq = แถวจากรายการ (โชว์หัวได้ทันที) · รายหน่วย/ผู้ยืมโหลดจาก /equipment/grouped/{id}
 * act.* = ตัวจัดการเดิมของหน้า (แก้ไข ปลดระวาง ฯลฯ) — แผงนี้ไม่ยิง API เปลี่ยนข้อมูลเอง
 */
export default function EquipmentPanel({ eq, reloadKey, inRoom, selected, onSelect, onClose, act }) {
  const [detail, setDetail] = useState(null)
  const [tab, setTab] = useState('units')
  const [img, setImg] = useState(0)
  const [openRooms, setOpenRooms] = useState({})

  useEffect(() => { setTab('units'); setImg(0); setOpenRooms({}) }, [eq.id])
  useEffect(() => {
    let alive = true
    equipmentApi.getGrouped(eq.id).then((d) => { if (alive) setDetail(d) }).catch(() => {})
    return () => { alive = false }
  }, [eq.id, reloadKey])

  const d = detail?.id === eq.id ? detail : null
  const members = inRoom(d?.members ?? [])
  const grouped = eq.unit_count > 1
  const images = eq.image_urls?.length ? eq.image_urls : (eq.image_url ? [eq.image_url] : [])
  const holders = d?.holders ?? eq.holders ?? []
  const codes = members.map((m) => m.code).sort()
  const missing = [
    !images.length && 'รูป', !eq.manufacturer && 'ผู้ผลิต', !eq.model_number && 'รุ่น',
    eq.unit_value == null && 'ราคา', !eq.acquired_at && 'วันที่ได้มา',
  ].filter(Boolean)

  const rooms = {}
  for (const m of members) (rooms[m.location || 'ไม่ระบุห้อง'] ??= []).push(m)
  const roomList = Object.entries(rooms).sort(([a], [b]) => a.localeCompare(b, 'th'))

  const unitMenu = (u) => [
    { label: 'รายละเอียด', onClick: () => act.info(u.id) },
    { label: 'แก้ไข', onClick: () => act.edit(u.id) },
    { label: 'QR', onClick: () => act.qr(u.id, eq.name) },
    { label: 'ประวัติ', onClick: () => act.history(u.id, eq.name, u.code) },
    { label: 'ปรับยอดคงเหลือ', onClick: () => act.adjust(u, eq.name) },
    '-',
    { label: 'ปลดระวาง', onClick: () => act.retire(u.id, eq.name), hidden: u.status === 'retired' },
    { label: 'ลบถาวร', danger: true, onClick: () => act.remove(u.id, eq.name), hidden: u.status !== 'retired' },
  ]

  // แถวเดี่ยว (หน่วยเดียว/วัสดุสิ้นเปลือง) — ปุ่มระดับหน่วยขึ้นบนแผงเลย ไม่ต้องกางรายหน่วย
  const single = !grouped
  const moreSingle = [
    { label: 'ปรับยอดคงเหลือ', onClick: () => act.adjust(eq, eq.name) },
    { label: 'แยกเป็นรายชิ้น', onClick: () => act.split(eq.id, eq.name, eq.quantity_total),
      hidden: !(eq.item_type === 'material' && eq.quantity_total > 1 && eq.status !== 'retired') },
    '-',
    { label: 'ปลดระวาง', onClick: () => act.retire(eq.id, eq.name), hidden: eq.status === 'retired' },
    { label: 'ลบถาวร', danger: true, onClick: () => act.remove(eq.id, eq.name), hidden: eq.status !== 'retired' },
  ]

  const btn = 'inline-flex h-9 items-center rounded-lg border border-gray-300 bg-white px-3 text-sm font-medium text-gray-700 hover:bg-gray-50'
  const facts = [
    ['ประเภท', TYPE_LABEL[eq.item_type] ?? eq.item_type],
    ['หมวดหมู่', eq.categories?.map((c) => c.name).join(', ')],
    ['ผู้ผลิต / รุ่น', [eq.manufacturer, eq.model_number].filter(Boolean).join(' · ')],
    ['ราคาต่อหน่วย', eq.unit_value != null && `${formatMoney(eq.unit_value)} บาท`],
    ['มูลค่าตามบัญชี', eq.book_value != null && `${formatMoney(eq.book_value)} บาท`],
    ['ได้มาเมื่อ', eq.acquired_at && `${formatDate(eq.acquired_at)} (${formatAge(eq.acquired_at)})`],
    ['ค่าปรับ', eq.fine_rate_per_day != null && `${formatMoney(eq.fine_rate_per_day)} บาท/วัน`],
    ['ยืมออกนอกห้อง', eq.is_borrowable ? 'ได้' : 'ไม่ได้ (ของประจำห้อง)'],
    ['คุณภาพ', eq.quality_tracked && (eq.current_quality == null ? 'ยังไม่ประเมิน' : `${eq.current_quality}%${eq.quality_needs_inspection ? ' · ควรตรวจสภาพ' : ''}`)],
  ].filter(([, v]) => v)

  return (
    <div className="bg-white lg:rounded-xl lg:border lg:border-gray-200">
      <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2 lg:hidden">
        <span className="text-sm text-gray-500">รายละเอียดอุปกรณ์</span>
        <button type="button" onClick={onClose} className="h-9 rounded-lg px-3 text-sm font-medium text-primary-700 hover:bg-primary-50">← กลับไปรายการ</button>
      </div>

      <div className="flex flex-col gap-4 p-4 sm:flex-row">
        <div className="shrink-0">
          <EquipmentImage url={images[img]} className="h-44 w-full sm:w-44" label='ยังไม่มีรูป เพิ่มได้ที่ปุ่ม "แก้ไข"' />
          {images.length > 1 && (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {images.map((u, i) => (
                <button key={u} type="button" onClick={() => setImg(i)} aria-label={`รูปที่ ${i + 1}`}
                  className={`rounded-md ${i === img ? 'ring-2 ring-primary-600' : ''}`}>
                  <EquipmentImage url={u} className="h-10 w-10 rounded-md" label="" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h2 className="text-lg font-semibold text-gray-900">{eq.name}</h2>
            {lgCloseButton(onClose)}
          </div>
          <p className="font-mono text-xs text-gray-500">
            {grouped && codes.length > 1 ? `${codes[0]} – ${codes[codes.length - 1]} · ${members.length} หน่วย` : eq.code}
            {single && eq.asset_number && ` · ครุภัณฑ์ ${eq.asset_number}`}
          </p>
          {eq.asset_name && eq.asset_name !== eq.name && <p className="text-xs text-gray-500">ชื่อตามทะเบียน: {eq.asset_name}</p>}
          <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-sm">
            {facts.map(([k, v]) => (
              <div key={k} className="contents"><dt className="text-gray-500">{k}</dt><dd className="text-gray-800">{v}</dd></div>
            ))}
          </dl>
          {missing.length > 0 && (
            <p className="mt-2 inline-block rounded-md bg-sun-100 px-2 py-0.5 text-xs text-sun-ink">ยังไม่กรอก: {missing.join(' · ')}</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 px-4 pb-4">
        {single ? (
          <>
            <button type="button" onClick={() => act.edit(eq.id)} className="inline-flex h-9 items-center rounded-lg bg-primary-600 px-4 text-sm font-semibold text-white hover:bg-primary-700">แก้ไข</button>
            <button type="button" onClick={() => act.qr(eq.id, eq.name)} className={btn}>QR</button>
            <button type="button" onClick={() => act.history(eq.id, eq.name, eq.code)} className={btn}>ประวัติ</button>
            <button type="button" onClick={() => act.restock(eq.id, eq.name)} className={btn}>+ เพิ่มจำนวน</button>
            <button type="button" onClick={() => act.info(eq.id)} className={btn}>ข้อมูลทั้งหมด</button>
            <Menu label="⋯" ariaLabel="คำสั่งอื่น" items={moreSingle} buttonClassName={btn} />
          </>
        ) : (
          <>
            <button type="button" onClick={() => onSelect(members.map((m) => m.id), !members.every((m) => selected.has(m.id)))}
              disabled={!d} className="inline-flex h-9 items-center rounded-lg bg-primary-600 px-4 text-sm font-semibold text-white hover:bg-primary-700 disabled:opacity-50">
              {d && members.length && members.every((m) => selected.has(m.id)) ? 'ยกเลิกเลือกทุกหน่วย' : `เลือกทุกหน่วย (${members.length || eq.unit_count})`}
            </button>
            <button type="button" onClick={() => act.restock(eq.id, eq.name)} className={btn}>+ เพิ่มจำนวน</button>
            <button type="button" onClick={() => act.info(eq.id)} className={btn}>ข้อมูลทั้งหมด</button>
          </>
        )}
      </div>

      {grouped && (
        <div className="flex gap-5 border-b border-gray-200 px-4 text-sm">
          {[['units', `หน่วยตามห้อง (${members.length || eq.unit_count})`], ['holders', `ผู้ยืมอยู่ (${holders.length})`]].map(([k, label]) => (
            <button key={k} type="button" onClick={() => setTab(k)}
              className={`-mb-px border-b-2 py-2 ${tab === k ? 'border-primary-600 font-semibold text-primary-700' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
              {label}
            </button>
          ))}
        </div>
      )}

      <div className="p-4 pt-3">
        {!d ? (
          <p className="text-sm text-gray-500">กำลังโหลด…</p>
        ) : (single || tab === 'holders') ? (
          holders.length
            ? <ul className="space-y-1 text-sm text-gray-800">{holders.map((h, i) => <li key={i}><HolderLine h={h} /></li>)}</ul>
            : <p className="text-sm text-gray-500">{single ? 'ไม่มีผู้ยืมอยู่ตอนนี้' : 'ไม่มีหน่วยไหนถูกยืมอยู่'}</p>
        ) : roomList.map(([room, units]) => {
          const ok = units.filter((u) => u.status === 'available' && u.is_borrowable && !u.is_currently_borrowed).length
          const out = units.filter((u) => u.is_currently_borrowed).length
          const broken = units.filter((u) => ['damaged', 'under_repair'].includes(u.status)).length
          const off = units.length - ok - out - broken
          const all = units.every((u) => selected.has(u.id))
          const shown = openRooms[room] ? units : units.slice(0, ROOM_PREVIEW)
          return (
            <div key={room} className="mb-3 rounded-lg border border-gray-200">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-t-lg bg-gray-50 px-3 py-2">
                <input type="checkbox" checked={all} aria-label={`เลือกทุกหน่วยในห้อง ${room}`}
                  onChange={() => onSelect(units.map((u) => u.id), !all)} />
                <span className="font-semibold text-gray-900">{room}</span>
                <span className="text-xs text-gray-500">
                  {units.length} หน่วย · ว่าง {ok}{out ? ` · ถูกยืม ${out}` : ''}{broken ? ` · ชำรุด/ซ่อม ${broken}` : ''}{off > 0 ? ` · ยืมไม่ได้ ${off}` : ''}
                </span>
              </div>
              <ul className="divide-y divide-gray-100">
                {shown.map((u) => (
                  <li key={u.id} className="grid grid-cols-[18px_minmax(0,1fr)_auto_36px] items-center gap-3 px-3 py-1.5 text-sm">
                    <input type="checkbox" checked={selected.has(u.id)} onChange={() => onSelect([u.id], !selected.has(u.id))} aria-label={`เลือก ${u.code}`} />
                    <div className="min-w-0">
                      <span className="font-mono text-xs text-gray-700">{u.code}</span>
                      {u.location_detail && <span className="ml-2 text-xs text-gray-500">{u.location_detail}</span>}
                      {(u.holder || u.serial_number || u.asset_number) && (
                        <div className="truncate text-xs text-gray-500">
                          {u.holder ? <HolderLine h={u.holder} /> : [u.asset_number && `ครุภัณฑ์ ${u.asset_number}`, u.serial_number && `SN ${u.serial_number}`].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </div>
                    <StatusBadge status={u.status} isCurrentlyBorrowed={u.is_currently_borrowed} isBorrowable={u.is_borrowable} />
                    <Menu label="⋯" ariaLabel={`คำสั่งของ ${u.code}`} items={unitMenu(u)}
                      buttonClassName="h-8 w-8 rounded-md text-gray-500 hover:bg-gray-100" />
                  </li>
                ))}
              </ul>
              {units.length > ROOM_PREVIEW && (
                <button type="button" onClick={() => setOpenRooms((o) => ({ ...o, [room]: !o[room] }))}
                  className="w-full border-t border-gray-100 px-3 py-1.5 text-left text-sm text-primary-700 hover:bg-gray-50">
                  {openRooms[room] ? 'ย่อ ▴' : `แสดงอีก ${units.length - ROOM_PREVIEW} หน่วย ▾`}
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function lgCloseButton(onClose) {
  return (
    <button type="button" onClick={onClose} aria-label="ปิดแผง"
      className="hidden h-8 w-8 shrink-0 rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-600 lg:block">✕</button>
  )
}
