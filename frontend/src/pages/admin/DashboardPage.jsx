import { useEffect, useState } from 'react'
import PushPromptBanner from '../../components/common/PushPromptBanner.jsx'
import { Link } from 'react-router-dom'
import { dashboardApi } from '../../api/dashboardApi.js'
import { borrowApi } from '../../api/borrowApi.js'
import Tooltip from '../../components/common/Tooltip.jsx'
import { formatDate, formatDateTime, todayTH } from '../../utils/formatDate.js'
import { maxOverdueDays } from '../../utils/dueDate.js'

const MAJOR_LABEL = { comp_eng: 'วิศวกรรมคอมพิวเตอร์', digital_design: 'ออกแบบดิจิทัล' }
const money = (v) => v.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
// "DD/MM/YYYY" / "HH:MM" ตามเวลาไทยของ ISO datetime — ผ่าน formatDateTime จุดเดียว (ห้ามใช้ getHours ตรง ๆ)
const dayOf = (iso) => formatDateTime(iso).slice(0, 10)
const timeOf = (iso) => formatDateTime(iso).slice(11)
// วันนี้ = เวลา · วันอื่น = วว/ดด (คำขอค้างหลายวันโชว์แค่เวลาแล้วดูเหมือนเพิ่งเข้ามาวันนี้)
const whenShort = (iso) => (dayOf(iso) === formatDate(todayTH()) ? timeOf(iso) : dayOf(iso).slice(0, 5))
const itemsText = (req, pick = () => true) => req.items.filter(pick)
  .map((i) => `${i.equipment_name ?? ''}${i.quantity > 1 ? ` ×${i.quantity}` : ''}`).join(' · ')

const Panel = ({ title, link, children }) => (
  <section className="rounded-xl border border-gray-200 bg-white">
    <header className="flex items-center gap-3 border-b border-gray-100 px-4 py-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      {link && <Link to={link.to} className="ml-auto text-sm text-primary-700 underline-offset-4 hover:underline">{link.label}</Link>}
    </header>
    {children}
  </section>
)
const Row = ({ to, label, value, strong, tone }) => (
  <Link to={to} className={`flex items-center justify-between gap-3 border-b border-gray-100 px-4 py-2.5 last:border-0 hover:bg-gray-50 ${strong ? 'font-semibold' : ''}`}>
    <span>{label}</span><span className={`tabular-nums ${tone ?? ''}`}>{value}</span>
  </Link>
)


/** แดชบอร์ดเจ้าหน้าที่ "วันนี้ที่เคาน์เตอร์" (ดีไซน์ 3 ธ.ค. 69) — งานที่รอคุณก่อน ตัวเลขคลังทีหลัง */
export default function DashboardPage() {
  const [summary, setSummary] = useState({
    pending_requests: 0, overdue_requests: 0, low_stock_items: 0, active_borrows: 0, equipment_borrowed_out: 0,
    missing_price_items: 0, missing_acquired_at_items: 0,
    equipment_counts: { durable: 0, material: 0, consumable: 0, total: 0 },
    users_total: 0, users_students: 0, users_staff: 0, users_pending_approval: 0, users_by_major: [],
    users_by_year: [],
    quality_low_count: 0, quality_unassessed_count: 0, quality_inspect_overdue_count: 0,
    borrowed_value_this_month: 0,
    borrowed_value_this_year: 0,
  })
  const [attention, setAttention] = useState([]) // รออนุมัติ + แจ้งคืน + ขอต่อเวลา
  const [approved, setApproved] = useState([])   // ยืมอยู่ — หานัดรับวันนี้ / ยังไม่มารับ
  const [overdue, setOverdue] = useState([])

  useEffect(() => {
    dashboardApi.summary().then(setSummary).catch(() => {})
    // ponytail: ดึงครั้งละ 100 (เพดาน API) พอสำหรับคลังคณะ (~50 คำขอที่ยืมอยู่) — เกินเมื่อไหร่ค่อยเพิ่ม endpoint สรุปฝั่ง backend
    borrowApi.list({ needs_attention: true, page_size: 100 }).then((d) => setAttention(d.items)).catch(() => {})
    borrowApi.list({ status: 'approved', page_size: 100 }).then((d) => setApproved(d.items)).catch(() => {})
    borrowApi.list({ overdue_only: true, page_size: 100 }).then((d) => setOverdue(d.items)).catch(() => {})
  }, [])

  const today = formatDate(todayTH())
  const pending = attention.filter((r) => r.status === 'pending')
  const returning = attention.filter((r) => r.items.some((i) => i.return_requested && !i.returned))
  // ยังไม่มารับ = มีนัดรับ เลยเวลานัดแล้ว และยังไม่บันทึกจ่ายของ (คำขอเก่าก่อนมีบันทึกจ่ายของไม่มี pickup_at จึงไม่ถูกนับ)
  const notPickedUp = approved.filter((r) => !r.handover_at && r.pickup_at)
  const missedPickup = notPickedUp.filter((r) => new Date(r.pickup_at) < new Date())
  const pickupsToday = notPickedUp.filter((r) => r.pickup_at && dayOf(r.pickup_at) === today)
  const maxLate = Math.max(0, ...overdue.map(maxOverdueDays))

  // นัดหมายวันนี้: รับของ (pickup_at) + นัดคืน (return_appoint_at รายชิ้น) เรียงตามเวลา
  const appts = [
    ...pickupsToday.map((r) => ({ key: `p${r.id}`, at: r.pickup_at, req: r, kind: 'pickup', text: itemsText(r, (i) => i.item_status !== 'rejected') })),
    ...returning.flatMap((r) => {
      const todays = r.items.filter((i) => i.return_requested && !i.returned && i.return_appoint_at && dayOf(i.return_appoint_at) === today)
      if (!todays.length) return []
      const at = todays.map((i) => i.return_appoint_at).sort()[0]
      return [{ key: `r${r.id}`, at, req: r, kind: 'return', text: itemsText(r, (i) => todays.includes(i)) }]
    }),
  ].sort((a, b) => a.at.localeCompare(b.at))
  const nowHM = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' })
  // แถวที่ "ถึงเวลา" = นัดล่าสุดที่เวลาผ่านมาแล้ว (ไฮไลต์เหลือง + ปุ่มหลัก)
  const dueNow = [...appts].reverse().find((a) => timeOf(a.at) <= nowHM)?.key

  const queues = [
    { n: summary.pending_requests, label: 'คำขอรออนุมัติ', act: true, to: '/admin/borrow-requests', more: `ดูทั้ง ${summary.pending_requests} คำขอ`,
      lines: pending.slice(0, 3).map((r) => [`${r.student_name ?? '—'} · ${itemsText(r)}`, whenShort(r.requested_at)]) },
    { n: returning.length, label: 'แจ้งขอคืน', act: true, to: '/admin/borrow-requests', more: 'ดูนัดคืนทั้งหมด',
      lines: returning.slice(0, 3).map((r) => {
        const at = r.items.filter((i) => i.return_requested && !i.returned && i.return_appoint_at).map((i) => i.return_appoint_at).sort()[0]
        return [`${r.student_name ?? '—'} · ${itemsText(r, (i) => i.return_requested && !i.returned)}`, at ? (dayOf(at) === today ? timeOf(at) : dayOf(at).slice(0, 5)) : '']
      }) },
    { n: pickupsToday.length, label: 'นัดรับของวันนี้', to: '/admin/borrows?status=approved', more: 'ดูรายการที่ยังไม่มารับ',
      lines: missedPickup.length ? [[`เลยเวลานัดแล้วยังไม่มารับ ${missedPickup.length} คำขอ`, '']] : [] },
    { n: summary.overdue_requests, label: 'เกินกำหนดคืน', late: true, to: '/admin/borrows', more: 'ดูรายการ',
      lines: summary.overdue_requests ? [[`เกินมากสุด ${maxLate} วัน`, '']] : [] },
  ]

  const todo = [
    { n: summary.missing_price_items, label: 'ยังไม่มีราคา', to: '/admin/equipment?status=no_price' },
    { n: summary.missing_acquired_at_items, label: 'ยังไม่มีวันที่ได้มา', to: '/admin/equipment?status=no_acquired_at' },
    { n: summary.low_stock_items, label: 'สต็อกต่ำ', to: '/admin/equipment?status=low_stock' },
    // คุณภาพ (เฟส 10) — ยืมได้ตามปกติ แค่เตือนให้ไปตรวจสภาพ
    { n: summary.quality_low_count, label: 'คุณภาพต่ำ ควรตรวจสภาพ', to: '/admin/equipment' },
    { n: summary.quality_inspect_overdue_count, label: 'ถึงรอบตรวจเช็คสภาพ', to: '/admin/equipment' },
    { n: summary.quality_unassessed_count, label: 'เปิดติดตามแล้วแต่ยังไม่ประเมิน', to: '/admin/equipment' },
  ]

  const stock = [
    { label: 'ครุภัณฑ์', value: summary.equipment_counts.durable, to: '/admin/equipment?item_type=durable' },
    { label: 'วัสดุใช้ซ้ำ', value: summary.equipment_counts.material, to: '/admin/equipment?item_type=material' },
    { label: 'วัสดุสิ้นเปลือง', value: summary.equipment_counts.consumable, to: '/admin/equipment?item_type=consumable' },
  ]

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 lg:px-8">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">วันนี้ที่เคาน์เตอร์</h1>
          <p className="text-sm text-gray-500">{today}</p>
        </div>
        <div className="flex gap-2">
          <Link to="/admin/borrows" className="rounded-lg border border-gray-200 bg-white px-4 py-2 font-medium hover:bg-gray-50">สแกนรับคืน</Link>
          <Link to="/admin/borrow-requests" className="rounded-lg bg-primary-600 px-4 py-2 font-medium text-white hover:bg-primary-700">เปิดคิวอนุมัติ</Link>
        </div>
      </div>
      <PushPromptBanner />

      {/* คิวงาน — ช่องที่รอเจ้าหน้าที่ลงมือพื้นเหลืองอ่อน (เหลือง = ถึงตาคุณ) */}
      <section aria-label="งานที่รอคุณ" className="mb-5 grid overflow-hidden rounded-xl border border-gray-200 bg-white sm:grid-cols-2 xl:grid-cols-4">
        {queues.map((q) => (
          <div key={q.label} className={`flex min-w-0 flex-col gap-2 border-b border-gray-100 p-4 sm:border-r xl:border-b-0 ${q.act && q.n ? 'bg-sun-50' : ''}`}>
            <p className="flex items-baseline gap-2">
              <span className={`text-3xl font-semibold tabular-nums ${q.late && q.n ? 'text-st-bad' : q.act && q.n ? 'text-sun-ink' : 'text-gray-900'}`}>{q.n}</span>
              <span className="text-sm text-gray-600">{q.label}</span>
            </p>
            <ul className="space-y-0.5 text-sm text-gray-600">
              {q.lines.map(([t, r], i) => (
                <li key={i} className="flex gap-2"><span className="min-w-0 truncate">{t}</span><span className="ml-auto shrink-0 tabular-nums text-gray-500">{r}</span></li>
              ))}
            </ul>
            <Link to={q.to} className="mt-auto text-sm text-primary-700 underline underline-offset-4">{q.more}</Link>
          </div>
        ))}
      </section>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Panel title="นัดหมายวันนี้">
          {appts.length === 0 ? (
            <p className="px-4 py-6 text-sm text-gray-500">วันนี้ไม่มีนัดรับของหรือนัดคืน</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-gray-500">
                <tr><th className="px-4 py-2 font-medium">เวลา</th><th className="px-4 py-2 font-medium">ผู้ยืม</th>
                  <th className="px-4 py-2 font-medium">อุปกรณ์</th><th className="px-4 py-2 font-medium">เรื่อง</th><th /></tr>
              </thead>
              <tbody>
                {appts.map((a) => (
                  <tr key={a.key} className={`border-t border-gray-100 ${a.key === dueNow ? 'bg-sun-50' : 'hover:bg-gray-50'}`}>
                    <td className="px-4 py-3 font-semibold tabular-nums">{timeOf(a.at)}</td>
                    <td className="px-4 py-3">{a.req.student_name ?? '—'}
                      {a.req.student_year_label && <span className="block text-xs text-gray-500">{a.req.student_year_label}</span>}</td>
                    <td className="max-w-[18rem] truncate px-4 py-3">{a.text}</td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium before:h-1.5 before:w-1.5 before:rounded-full before:bg-current before:content-[''] ${
                        a.kind === 'pickup' ? 'bg-st-info-bg text-st-info' : 'bg-st-wait-bg text-st-wait'}`}>
                        {a.kind === 'pickup' ? 'รับของ' : 'นัดคืน'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link to={a.kind === 'pickup' ? `/admin/borrows?request=${a.req.id}` : `/admin/borrow-requests?request=${a.req.id}`}
                        className={`inline-block whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-medium ${
                          a.key === dueNow ? 'bg-primary-600 text-white hover:bg-primary-700' : 'border border-gray-200 bg-white hover:bg-gray-50'}`}>
                        {a.kind === 'pickup' ? 'จ่ายของ' : 'รับคืน'}
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>

        <div className="space-y-5">
          <Panel title="คลังอุปกรณ์" link={{ to: '/admin/equipment', label: 'จัดการ' }}>
            {stock.map((s) => <Row key={s.label} to={s.to} label={s.label} value={s.value} />)}
            <Row to="/admin/equipment" label="รวม" value={summary.equipment_counts.total.toLocaleString()} strong />
            <Link to="/admin/equipment?status=borrowed" className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-gray-50">
              <span className="flex items-center gap-1.5">ถูกยืมอยู่ตอนนี้
                <span onClick={(e) => e.preventDefault()}><Tooltip text={'นับเป็นชิ้น เฉพาะของในคำขอที่อนุมัติแล้วและยังไม่รับคืน คำขอ 1 ใบมีของได้หลายชิ้น ตัวเลขนี้จึงไม่เท่ากับจำนวนคำขอ'} side="top" /></span>
              </span>
              <span className="tabular-nums">{summary.equipment_borrowed_out} ชิ้น · {summary.active_borrows} คำขอ</span>
            </Link>
          </Panel>

          {/* ซ่อนแถวที่ครบแล้ว จะได้ไม่รกถาวร */}
          {todo.some((t) => t.n > 0) && (
            <Panel title="ข้อมูลที่ยังไม่ครบ">
              {todo.filter((t) => t.n > 0).map((t) => <Row key={t.label} to={t.to} label={t.label} value={t.n.toLocaleString()} tone="font-semibold text-sun-ink" />)}
            </Panel>
          )}

          {/* กดแล้วไปหน้าความคุ้มค่าช่วงเดียวกัน ทุกประเภท — ยอดรายเดือนในหน้านั้นตรงกับตัวเลขนี้ */}
          <Panel title="มูลค่าที่ถูกยืมออก (บาท)">
            <Row to={`/admin/utilization?type=all&from=${todayTH().slice(0, 8) + '01'}&to=${todayTH()}`} label="เดือนนี้" value={money(summary.borrowed_value_this_month)} />
            <Row to={`/admin/utilization?type=all&from=${todayTH().slice(0, 5) + '01-01'}&to=${todayTH()}`} label="ปีนี้" value={money(summary.borrowed_value_this_year)} />
          </Panel>

          {/* ภาพรวมผู้ใช้ (8 ก.ย. 69) + ชั้นปี (เฟส 10) — ลิงก์ด้วยคีย์เครื่องอ่าน y.group ตรง ๆ ไม่แกะป้ายไทย */}
          <Panel title="ผู้ใช้งาน" link={{ to: '/admin/users', label: `ทั้งหมด ${summary.users_total} คน` }}>
            {summary.users_pending_approval > 0 && (
              <Row to="/admin/users" label="ผู้สมัครรออนุมัติ" value={summary.users_pending_approval} tone="font-semibold text-sun-ink" />
            )}
            {(summary.users_by_major ?? []).map((m) => (
              <Row key={m.major ?? 'none'} to={`/admin/users?major=${m.major ?? ''}`} label={MAJOR_LABEL[m.major] ?? 'ไม่ระบุสาขา'} value={m.count} />
            ))}
            <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-4 py-2.5"><span>เจ้าหน้าที่ (ผู้ดูแล)</span><span className="tabular-nums">{summary.users_staff}</span></div>
            {(summary.users_by_year ?? []).length > 0 && (
              <div className="flex flex-wrap gap-2 px-4 py-3">
                {summary.users_by_year.map((y) => (
                  <Link key={y.group} to={`/admin/users?year_group=${y.group}`}
                    className={`rounded-lg px-3 py-1 text-sm hover:opacity-80 ${y.group === 'retained' ? 'bg-sun-100 text-sun-ink' : 'bg-gray-100 text-gray-700'}`}>
                    {y.label} <b className="tabular-nums">{y.count}</b>
                  </Link>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </div>
  )
}
