import { useEffect, useId, useRef, useState } from 'react'
import { equipmentApi } from '../../api/equipmentApi.js'

const COMMIT_DELAY = 300 // ms หลังหยุดพิมพ์ค่อยส่งให้หน้า (เดิมยิง API ทุกครั้งที่กดแป้น)

// ช่องค้นหาอุปกรณ์ + กล่องแนะนำชื่อรุ่น (30 พ.ย. 69) — พิมพ์ไทย/อังกฤษ สะกดผิดเล็กน้อยก็ได้ชื่อที่น่าจะใช่
// value = คำค้นที่หน้าใช้อยู่ · onChange ถูกเรียกหลังหยุดพิมพ์ หรือทันทีเมื่อกด Enter/เลือกชื่อแนะนำ
export default function SearchSuggestInput({ value, onChange, placeholder, className = '' }) {
  const [text, setText] = useState(value)
  const [items, setItems] = useState([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const listId = useId()
  const timer = useRef(null)

  // ค่าจากข้างนอกเปลี่ยน (กด "หมายถึง…" / ย้อนกลับหน้า) → ช่องต้องโชว์ค่านั้น
  useEffect(() => { setText(value) }, [value])
  useEffect(() => () => clearTimeout(timer.current), [])

  useEffect(() => {
    const q = text.trim()
    if (!open || q.length < 2) { setItems([]); return }
    let stale = false
    const t = setTimeout(() => {
      equipmentApi.suggest(q).then((r) => { if (!stale) { setItems(r); setActive(-1) } }).catch(() => {})
    }, 200)
    return () => { stale = true; clearTimeout(t) }
  }, [text, open])

  const commit = (v) => {
    clearTimeout(timer.current)
    if (v !== value) onChange(v)
  }

  const type = (v) => {
    setText(v)
    setOpen(true)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => commit(v), COMMIT_DELAY)
  }

  const pick = (name) => {
    setText(name)
    setOpen(false)
    commit(name)
  }

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' && items.length) {
      e.preventDefault(); setOpen(true); setActive((i) => (i + 1) % items.length)
    } else if (e.key === 'ArrowUp' && items.length) {
      e.preventDefault(); setActive((i) => (i <= 0 ? items.length - 1 : i - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (open && active >= 0 && items[active]) pick(items[active].name)
      else { setOpen(false); commit(text) }
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  const showList = open && items.length > 0

  return (
    <div className={`relative ${className}`}>
      <input
        type="text"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        placeholder={placeholder}
        value={text}
        onChange={(e) => type(e.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-500"
      />
      {showList && (
        <ul id={listId} role="listbox"
          className="absolute z-30 mt-1 w-full max-h-72 overflow-auto rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
          {items.map((s, i) => (
            <li key={`${s.name}|${s.item_type}`} id={`${listId}-${i}`} role="option" aria-selected={i === active}
              // mousedown (ไม่ใช่ click) — ไม่งั้นช่องเสีย focus แล้วกล่องปิดก่อนนิ้ว/เมาส์ปล่อย
              onMouseDown={(e) => { e.preventDefault(); pick(s.name) }}
              onMouseEnter={() => setActive(i)}
              className={`cursor-pointer px-3 py-2 text-sm ${i === active ? 'bg-primary-50' : ''}`}>
              <span className="text-gray-800">{s.name}</span>
              {s.matched && <span className="block text-xs text-gray-400">{s.matched}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
