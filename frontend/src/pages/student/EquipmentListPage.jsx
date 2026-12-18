import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { equipmentApi } from '../../api/equipmentApi.js'
import { bundleApi } from '../../api/bundleApi.js'
import { useCart } from '../../context/CartContext.jsx'
import Pagination from '../../components/common/Pagination.jsx'
import { STATUS_LABEL } from '../../components/equipment/StatusBadge.jsx'
import EmptyState from '../../components/common/EmptyState.jsx'
import QrScanModal from '../../components/common/QrScanModal.jsx'
import ImageSearchModal from '../../components/equipment/ImageSearchModal.jsx'
import SearchSuggestInput from '../../components/common/SearchSuggestInput.jsx'
import DidYouMean from '../../components/equipment/DidYouMean.jsx'

const TYPE_LABEL = { durable: 'ครุภัณฑ์', material: 'วัสดุใช้ซ้ำ', consumable: 'วัสดุสิ้นเปลือง' }

export default function EquipmentListPage() {
  const navigate = useNavigate()
  const { cart, addItem, addBundle } = useCart()
  const [data, setData] = useState({ items: [], total: 0 })
  const [categories, setCategories] = useState([])
  const [bundles, setBundles] = useState([])
  const [bundleMsg, setBundleMsg] = useState('')
  const [loading, setLoading] = useState(true)
  const [scanning, setScanning] = useState(false)
  const [imageSearch, setImageSearch] = useState(false)
  // รูปที่โหลดไม่ขึ้น (ไฟล์หาย) — ขึ้นกรอบ "ไม่มีรูป" แทนไอคอนรูปแตกของเบราว์เซอร์
  const [brokenImgs, setBrokenImgs] = useState(() => new Set())

  // เก็บ filter ไว้ใน URL เพื่อให้กดย้อนกลับจากหน้ารายละเอียดแล้วหมวด/หน้าเดิมยังอยู่
  const [params, setParams] = useSearchParams()
  const search = params.get('q') ?? ''
  const categoryId = params.get('cat') ?? ''
  const page = Number(params.get('page') || 1)
  const patch = (obj) => setParams((prev) => {
    const p = new URLSearchParams(prev)
    for (const [k, v] of Object.entries(obj)) v ? p.set(k, v) : p.delete(k)
    return p
  }, { replace: true })
  const setSearch = (v) => patch({ q: v, page: '' })
  const setCategoryId = (v) => patch({ cat: v, page: '' })
  const setPage = (v) => patch({ page: v > 1 ? String(v) : '' })

  // สแกนเจอ = เปิดหน้ารายละเอียดทันที · รหัสที่ไม่ตรงตัวเป๊ะ (พิมพ์บางส่วน) = ค้นหาในรายการแทน
  const handleScan = async ({ equipmentId, code }) => {
    setScanning(false)
    if (equipmentId) return navigate(`/equipment/${equipmentId}`)
    const res = await equipmentApi.list({ search: code, page_size: 5 }).catch(() => null)
    // สติกเกอร์ราชการเป็นเลขครุภัณฑ์ ไม่ใช่รหัสระบบ — จับคู่ได้ทั้งสองเลข
    const exact = res?.items?.find((e) => [e.code, e.asset_number].some((v) => v?.toLowerCase() === code.toLowerCase()))
    exact ? navigate(`/equipment/${exact.id}`) : setSearch(code)
  }

  const cartIds = new Set(cart.map((c) => c.equipment.id))

  useEffect(() => {
    equipmentApi.listCategories().then(setCategories).catch(() => {})
    bundleApi.list().then(setBundles).catch(() => {})
  }, [])

  const handleAddBundle = (b) => {
    const skipped = addBundle(b)
    setBundleMsg(skipped.length
      ? `เพิ่ม "${b.name}" ลงตะกร้าแล้ว แต่ ${skipped.join(', ')} ยืมไม่ได้ตอนนี้ จึงไม่ได้ใส่ให้`
      : `เพิ่ม "${b.name}" ลงตะกร้าแล้ว`)
  }

  // อุปกรณ์ที่เป็นตัวกระตุ้นของชุด → กดเพิ่มแล้วขยายเป็นทั้งชุดแทนการเพิ่มชิ้นเดียว
  // จับคู่ตามชื่อรุ่นด้วย เพื่อครอบทุกยูนิตที่ชื่อเดียวกัน (คอมตั้งโต๊ะ 40 เครื่องใช้ชุดเดียว)
  const bundleFor = (eq) => bundles.find(
    (b) => b.trigger_equipment_id === eq.id || (b.trigger_equipment_name && b.trigger_equipment_name === eq.name),
  )
  const handleAdd = (eq) => {
    const bundle = bundleFor(eq)
    if (bundle) {
      addItem(eq)                     // ยูนิตที่กดจริง (เช่น คอม 0006) — ชุดเก็บแค่อุปกรณ์ต่อพ่วง
      return handleAddBundle(bundle)  // + เมาส์/คีย์บอร์ด/สายไฟ ในชุด
    }
    addItem(eq)
  }

  useEffect(() => {
    // ช่องค้นหา debounce แล้ว — แต่คำตอบของคำค้นเก่าที่มาถึงช้าก็ยังต้องไม่ทับผลล่าสุด
    let stale = false
    setLoading(true)
    equipmentApi
      .listGrouped({ search: search || undefined, category_id: categoryId || undefined, page, page_size: 12 })
      .then((res) => { if (!stale) setData(res) })
      .finally(() => { if (!stale) setLoading(false) })
    return () => { stale = true }
  }, [search, categoryId, page])

  const isAvailable = (eq) => eq.is_borrowable && eq.status === 'available' && eq.quantity_available > 0

  // เหตุผลที่ยืมไม่ได้ — ของประจำห้องมาก่อน แล้วดู status (unavailable/damaged/…), สุดท้ายค่อยบอกว่ายืมหมด/ของหมด
  const unavailableReason = (eq) =>
    !eq.is_borrowable
      ? 'ของประจำห้อง'
      : eq.status !== 'available'
        ? (STATUS_LABEL[eq.status] ?? eq.status)
        : (eq.item_type !== 'durable' ? 'หมด' : 'ถูกยืมอยู่')

  return (
    <div className="max-w-5xl mx-auto px-4 py-8">
      {scanning && <QrScanModal onResult={handleScan} onClose={() => setScanning(false)} />}
      {imageSearch && <ImageSearchModal onClose={() => setImageSearch(false)} />}
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-semibold text-gray-900">อุปกรณ์ทั้งหมด</h1>
        <button
          onClick={() => navigate('/borrow')}
          className="relative rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700"
        >
          ตะกร้า
          {cart.length > 0 && (
            <span className="absolute -top-2 -right-2 bg-red-500 text-white text-xs rounded-full w-5 h-5 flex items-center justify-center">
              {cart.length}
            </span>
          )}
        </button>
      </div>

      {/* ชุดอุปกรณ์ขยายอัตโนมัติตอนกด "+ เพิ่มในตะกร้า" บนอุปกรณ์ตัวกระตุ้น (ดู handleAdd) — ข้อความผลลัพธ์ */}
      {bundleMsg && (
        <p className="mb-4 rounded-lg bg-primary-50 border border-primary-100 px-3 py-2 text-xs text-gray-600">{bundleMsg}</p>
      )}

      {/* Filters */}
      {/* มือถือ: ค้นหา/หมวดเต็มแถว · สแกน QR กับค้นด้วยรูปคู่กันแถวเดียว ไม่ดันรายการลงไปครึ่งจอ */}
      <div className="grid grid-cols-2 gap-3 mb-6 sm:flex">
        <SearchSuggestInput value={search} onChange={setSearch} placeholder="ค้นหาชื่ออุปกรณ์ ไทยหรืออังกฤษ…"
          className="col-span-2 flex-1 min-w-0" />
        <button type="button" onClick={() => setScanning(true)}
          className="shrink-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-50">
          สแกน QR
        </button>
        <button type="button" onClick={() => setImageSearch(true)}
          className="shrink-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-50">
          ค้นด้วยรูป
        </button>
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          className="col-span-2 w-full sm:w-48 shrink-0 rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-primary-500"
        >
          <option value="">ทุกหมวดหมู่</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <EmptyState>กำลังโหลด…</EmptyState>
      ) : data.items.length === 0 ? (
        search ? <DidYouMean query={search} onPick={setSearch} /> : <EmptyState>ไม่พบอุปกรณ์</EmptyState>
      ) : (
        // มือถือ = แถวรูป 72px (เห็นได้ทีละหลายรายการ) · ≥640px = การ์ดตามเดิม — markup ชุดเดียวสลับด้วย sm:
        <div className="-mx-4 divide-y divide-gray-100 border-y border-gray-200 bg-white sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-4 sm:divide-y-0 sm:border-0 sm:bg-transparent lg:grid-cols-3">
          {data.items.map((eq) => {
            const available = isAvailable(eq)
            const inCart = cartIds.has(eq.id)
            const img = !brokenImgs.has(eq.id) && eq.image_url && (eq.image_url.startsWith('/') ? `${import.meta.env.VITE_API_URL || 'http://localhost:8000'}${eq.image_url}` : eq.image_url)
            return (
              <div key={eq.id} className="grid grid-cols-[72px_minmax(0,1fr)] gap-3 px-4 py-3 sm:flex sm:flex-col sm:gap-2 sm:rounded-xl sm:border sm:border-gray-200 sm:bg-white sm:p-4 sm:shadow-sm">
                {img ? (
                  <img src={img} alt={eq.name} loading="lazy"
                    onError={() => setBrokenImgs((s) => new Set(s).add(eq.id))}
                    className={`h-[72px] w-[72px] rounded-lg border border-gray-100 bg-gray-50 object-cover sm:mb-1 sm:h-36 sm:w-full sm:border-0 sm:object-contain ${available ? '' : 'opacity-70 grayscale-[.6] sm:opacity-100 sm:grayscale-0'}`} />
                ) : (
                  <div aria-hidden="true" className="flex h-[72px] w-[72px] items-center justify-center rounded-lg border border-gray-100 bg-gray-50 text-gray-300 sm:mb-1 sm:h-36 sm:w-full sm:border-0">
                    <svg className="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-9 9" /></svg>
                  </div>
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-1 sm:gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <Link to={`/equipment/${eq.id}`} className={`line-clamp-2 font-semibold leading-tight hover:text-primary-600 sm:line-clamp-none ${available ? 'text-gray-800' : 'text-gray-600 sm:text-gray-800'}`}>
                      {eq.name}
                    </Link>
                    <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium before:h-1.5 before:w-1.5 before:rounded-full before:bg-current before:content-[''] ${
                      available ? 'bg-st-ok-bg text-st-ok' : 'bg-st-off-bg text-st-off'
                    }`}>
                      {available ? 'พร้อมให้ยืม' : unavailableReason(eq)}
                    </span>
                  </div>
                  {/* ซ่อนรหัสหน่วยเจาะจงถ้ามีมากกว่า 1 หน่วย — ระบบยังไม่การันตีว่าจะได้หน่วยรหัสนี้จริงตอนอนุมัติ */}
                  <p className="text-xs text-gray-400">{TYPE_LABEL[eq.item_type]}{eq.unit_count === 1 ? ` · ${eq.code}` : ''}</p>
                  {eq.unit_count === 1 && eq.asset_number && <p className="hidden text-[10px] text-gray-400 sm:block">ครุภัณฑ์ {eq.asset_number}</p>}
                  <div className="flex items-center gap-2 sm:mt-auto sm:flex-col sm:items-stretch">
                    {available ? (
                      <p className="text-xs text-gray-500">เหลือให้ยืม: {eq.quantity_available} {eq.unit ?? 'ชิ้น'}</p>
                    ) : (
                      <p className="text-xs text-red-500">{unavailableReason(eq)} · ยืมไม่ได้ตอนนี้</p>
                    )}
                    {/* มือถือซ่อนปุ่มของที่ยืมไม่ได้ (ป้ายบอกแล้ว) — แถวสั้นลง · จอใหญ่คงปุ่มเทาไว้ให้การ์ดสูงเท่ากัน */}
                    <button
                      disabled={!available || inCart}
                      onClick={() => handleAdd(eq)}
                      className={`ml-auto h-9 shrink-0 rounded-lg px-3 text-sm font-medium transition-colors sm:ml-0 sm:h-auto sm:w-full sm:py-1.5
                        disabled:cursor-not-allowed disabled:bg-gray-100 disabled:text-gray-400
                        enabled:bg-primary-50 enabled:text-primary-600 enabled:hover:bg-primary-100 ${available || inCart ? '' : 'hidden sm:block'}`}
                    >
                      {inCart ? 'ในตะกร้าแล้ว' : available ? '+ เพิ่มในตะกร้า' : 'ไม่พร้อมให้ยืม'}
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      <Pagination page={page} total={data.total} pageSize={12} onChange={setPage} />
    </div>
  )
}
