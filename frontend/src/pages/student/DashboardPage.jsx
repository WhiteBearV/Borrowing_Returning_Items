import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { borrowApi } from '../../api/borrowApi.js'
import { useAuthContext } from '../../context/AuthContext.jsx'
import FineBlockBanner from '../../components/common/FineBlockBanner.jsx'
import PushPromptBanner from '../../components/common/PushPromptBanner.jsx'
import { isSigned } from '../../components/borrow/SignatureModal.jsx'
import { itemDueDate, overdueDays } from '../../utils/dueDate.js'
import { daysSinceTH, formatDate, formatDateTime, todayTH } from '../../utils/formatDate.js'

const SOON_DAYS = 3 // ครบกำหนดภายในกี่วันถึงขึ้นเตือน

/** งานที่ผู้ยืมต้องลงมือเอง (ดีไซน์ 4 ธ.ค. 69 — แบบเดียวกับ "วันนี้ที่เคาน์เตอร์" ของเจ้าหน้าที่) เรียงด่วนสุดก่อน */
function buildTasks(approved, pending) {
  const tasks = []
  for (const req of [...pending, ...approved]) {
    const names = (items) => items.map((i) => i.equipment_name).filter(Boolean).join(' · ')
    // ลงชื่อเฉพาะคำขอที่ยังไม่จ่ายของ — คำขอเก่าก่อนมี E-sign ไม่ต้องตามทวง
    if (!req.handover_at && !isSigned(req, 'handover_borrower')) {
      tasks.push({ id: `${req.id}-sign`, req, rank: 2, tone: 'wait', title: 'ลงชื่อใบยืม', detail: req.request_code })
    }
    if (req.status !== 'approved') continue
    if (!req.handover_at && req.pickup_at) {
      tasks.push({ id: `${req.id}-pick`, req, rank: 1, tone: 'wait', title: `ไปรับของ ${formatDateTime(req.pickup_at)}`,
        detail: `${req.pickup_location ? `ที่ ${req.pickup_location} · ` : ''}${names(req.items.filter((i) => i.item_status !== 'rejected'))}` })
    }
    const out = req.items.filter((i) => !i.returned && i.item_status !== 'rejected' && !i.return_requested)
    const late = out.filter((i) => overdueDays(i, req) > 0)
    const soon = out.filter((i) => {
      const due = itemDueDate(i, req)
      return due && overdueDays(i, req) === 0 && -daysSinceTH(due) <= SOON_DAYS
    })
    if (late.length) {
      const days = Math.max(...late.map((i) => overdueDays(i, req)))
      tasks.push({ id: `${req.id}-late`, req, rank: 0, tone: 'bad', title: `เกินกำหนดคืน ${days} วัน`, detail: names(late) })
    }
    if (soon.length) {
      const due = soon.map((i) => itemDueDate(i, req)).sort()[0]
      tasks.push({ id: `${req.id}-soon`, req, rank: 1, tone: 'wait',
        title: due === todayTH() ? 'ครบกำหนดคืนวันนี้' : `ครบกำหนดคืน ${formatDate(due)}`, detail: names(soon) })
    }
  }
  return tasks.sort((a, b) => a.rank - b.rank)
}

const TONE = {
  bad: 'bg-st-bad-bg text-st-bad',
  wait: 'bg-st-wait-bg text-st-wait',
}

export default function DashboardPage() {
  const { user } = useAuthContext()
  const [data, setData] = useState(null) // { approved, pending, approvedTotal, pendingTotal }

  useEffect(() => {
    Promise.all([
      borrowApi.list({ status: 'approved', page_size: 50 }),
      borrowApi.list({ status: 'pending', page_size: 50 }),
    ]).then(([a, p]) => setData({ approved: a.items, pending: p.items, approvedTotal: a.total, pendingTotal: p.total }))
      .catch(() => setData({ approved: [], pending: [], approvedTotal: 0, pendingTotal: 0 }))
  }, [])

  const tasks = data ? buildTasks(data.approved, data.pending) : []

  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <h1 className="text-2xl font-semibold text-gray-900">สวัสดี, {user?.full_name ?? '…'}</h1>
      <p className="mb-6 text-sm text-gray-500">{formatDate(todayTH())}</p>
      <FineBlockBanner />
      <PushPromptBanner />

      <section className="mb-6 overflow-hidden rounded-xl border border-gray-200 bg-white">
        <h2 className="border-b border-gray-100 px-4 py-3 text-lg font-semibold text-gray-900">สิ่งที่ต้องทำ</h2>
        {!data ? (
          <p className="px-4 py-6 text-sm text-gray-500">กำลังโหลด…</p>
        ) : tasks.length === 0 ? (
          <p className="px-4 py-6 text-sm text-gray-500">ตอนนี้ยังไม่มีอะไรต้องทำ</p>
        ) : (
          <ul className="divide-y divide-gray-100">
            {tasks.map((t) => (
              <li key={t.id}>
                <Link to={`/my-borrows?request=${t.req.id}`}
                  className="flex items-center gap-3 bg-sun-50 px-4 py-3 hover:bg-sun-100">
                  <div className="min-w-0 flex-1">
                    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium before:h-1.5 before:w-1.5 before:rounded-full before:bg-current before:content-[''] ${TONE[t.tone]}`}>
                      {t.title}
                    </span>
                    <p className="mt-1 truncate text-sm text-gray-700">{t.detail}</p>
                  </div>
                  <span aria-hidden="true" className="text-gray-400">›</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="mb-6 grid grid-cols-2 gap-3">
        <Link to="/my-borrows?status=approved" className="rounded-xl border border-gray-200 bg-white px-4 py-3 hover:bg-gray-50">
          <p className="text-sm text-gray-500">กำลังยืมอยู่</p>
          <p className="text-2xl font-semibold tabular-nums text-gray-900">{data?.approvedTotal ?? '–'} <span className="text-sm font-normal text-gray-500">คำขอ</span></p>
        </Link>
        <Link to="/my-borrows?status=pending" className="rounded-xl border border-gray-200 bg-white px-4 py-3 hover:bg-gray-50">
          <p className="text-sm text-gray-500">รออนุมัติ</p>
          <p className="text-2xl font-semibold tabular-nums text-gray-900">{data?.pendingTotal ?? '–'} <span className="text-sm font-normal text-gray-500">คำขอ</span></p>
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Link to="/equipment" className="rounded-lg bg-primary-600 px-4 py-3 text-center font-semibold text-white hover:bg-primary-700">
          ยืมอุปกรณ์
        </Link>
        <Link to="/my-borrows" className="rounded-lg border border-gray-300 bg-white px-4 py-3 text-center font-medium text-gray-700 hover:bg-gray-50">
          คำขอของฉัน
        </Link>
      </div>
    </div>
  )
}
