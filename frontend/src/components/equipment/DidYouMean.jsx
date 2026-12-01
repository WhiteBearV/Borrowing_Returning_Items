import { useEffect, useState } from 'react'
import { equipmentApi } from '../../api/equipmentApi.js'
import EmptyState from '../common/EmptyState.jsx'

// ค้นไม่เจอ → เสนอชื่อรุ่นที่ใกล้เคียง (พิมพ์ผิด/สะกดต่าง/พิมพ์อังกฤษ) ใช้ตัวแนะนำเดียวกับกล่องใต้ช่องค้นหา
export default function DidYouMean({ query, onPick, className }) {
  const [items, setItems] = useState([])

  useEffect(() => {
    const q = (query || '').trim()
    if (q.length < 2) { setItems([]); return }
    let stale = false
    equipmentApi.suggest(q).then((r) => { if (!stale) setItems(r) }).catch(() => { if (!stale) setItems([]) })
    return () => { stale = true }
  }, [query])

  if (!items.length) return <EmptyState className={className}>ไม่พบอุปกรณ์</EmptyState>
  return (
    <div className={`text-center ${className ?? 'py-16'}`}>
      <p className="text-gray-400">ไม่พบ "{query.trim()}"</p>
      <p className="mt-3 text-sm text-gray-600">หมายถึง:</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        {items.map((s) => (
          <button key={`${s.name}|${s.item_type}`} type="button" onClick={() => onPick(s.name)}
            className="rounded-full border border-primary-200 bg-primary-50 px-3 py-1 text-sm text-primary-700 hover:bg-primary-100">
            {s.name}
          </button>
        ))}
      </div>
    </div>
  )
}
