import { useEffect, useRef, useState } from 'react'

/** เมนูดรอปดาวน์เล็ก ๆ (ปุ่ม ⋯ / "เครื่องมือคลัง ▾") — items: [{ label, onClick, danger, hidden }] หรือ '-' = เส้นคั่น
 *  ปิดเมื่อกดรายการ กดนอกเมนู กด Esc หรือเลื่อนจอ · วางแบบ fixed ตามตำแหน่งปุ่ม จึงไม่ถูกกล่องที่เลื่อนได้ตัดขอบ
 *  ใกล้ขอบล่างจอ = เปิดขึ้นด้านบน */
export default function Menu({ label, items, className = '', buttonClassName = '', align = 'right', ariaLabel }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const ref = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const close = (e) => { if (e.type === 'keydown' ? e.key === 'Escape' : !ref.current?.contains(e.target)) setOpen(false) }
    // เลื่อนจอแล้วปิด (เมนูวางแบบ fixed จะลอยค้างผิดที่) — ยกเว้นช่วงแรกหลังเปิด: แรงเลื่อนค้างของทัชแพด/การเลื่อนปุ่มเข้าจอ
    const openedAt = Date.now()
    const shut = () => { if (Date.now() - openedAt > 250) setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    window.addEventListener('scroll', shut, true)
    window.addEventListener('resize', shut)
    return () => {
      document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close)
      window.removeEventListener('scroll', shut, true); window.removeEventListener('resize', shut)
    }
  }, [open])

  // ตัดเส้นคั่นที่ซ้ำ/อยู่หัวท้ายหลังซ่อนรายการ
  const shown = items.filter((it) => it && !it.hidden)
    .filter((it, i, a) => it !== '-' || (i > 0 && i < a.length - 1 && a[i - 1] !== '-'))
  return (
    <div ref={ref} className={`relative ${className}`}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-label={ariaLabel}
        onClick={(e) => {
          e.stopPropagation()
          const r = e.currentTarget.getBoundingClientRect()
          const up = r.bottom > window.innerHeight - 260
          setPos({
            ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
            ...(align === 'right' ? { right: window.innerWidth - r.right } : { left: r.left }),
          })
          setOpen((v) => !v)
        }} className={buttonClassName}>
        {label}
      </button>
      {open && (
        <div role="menu" style={pos} className="fixed z-50 min-w-[12rem] rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
          {shown.map((it, i) => (it === '-'
            ? <div key={i} className="my-1 border-t border-gray-100" />
            : (
              <button key={i} type="button" role="menuitem"
                onClick={(e) => { e.stopPropagation(); setOpen(false); it.onClick() }}
                className={`block w-full whitespace-nowrap px-4 py-2 text-left text-sm hover:bg-gray-50 ${it.danger ? 'text-red-600' : 'text-gray-700'}`}>
                {it.label}
              </button>
            )))}
        </div>
      )}
    </div>
  )
}
