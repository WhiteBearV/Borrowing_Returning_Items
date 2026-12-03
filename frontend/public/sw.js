// Service worker ของ BEARS — รับแจ้งเตือนบนมือถือ (Web Push) อย่างเดียว
// ตั้งใจไม่มี fetch handler = ไม่แคชหน้าเว็บ (กันผู้ใช้ค้างเว็บเวอร์ชันเก่าหลัง deploy) — ห้ามเพิ่มแคชโดยไม่วางแผนอัปเดตเวอร์ชัน
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let d = {}
  try { d = event.data ? event.data.json() : {} } catch { d = { body: event.data && event.data.text() } }
  event.waitUntil((async () => {
    const opts = { body: d.body || '', icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', tag: d.id, data: d }
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    // เปิดเว็บดูอยู่ = กระดิ่ง+เสียงทำหน้าที่แล้ว ไม่เด้งซ้ำ — Chrome/Firefox ไม่บังคับแสดงเมื่อแท็บของเว็บเปิดดูอยู่
    // ห้ามใช้วิธี "แสดงแล้วปิดทันที": บน Linux/Windows ศูนย์แจ้งเตือนของระบบยังเก็บไว้ และกดแล้วไม่ไปไหน (ทดสอบ 2 ธ.ค. 69)
    // ยกเว้น Apple: Safari ยกเลิกการสมัครถ้า push มาแล้วไม่แสดงอะไร — ซ้ำกับกระดิ่งดีกว่าเครื่องหลุดการแจ้งเตือน
    const apple = /iPhone|iPad|iPod|Macintosh/.test(self.navigator.userAgent) && !/Chrome|Firefox/.test(self.navigator.userAgent)
    if (!apple && wins.some((c) => c.visibilityState === 'visible')) return
    await self.registration.showNotification(d.title || 'BEARS', opts)
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const d = event.notification.data || {}
  const q = new URLSearchParams({ n: d.id || '', type: d.type || '', request: d.borrow_request_id || '' })
  const url = `/go?${q}`
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of wins) {
      if ('focus' in c) {
        await c.focus()
        if ('navigate' in c) return c.navigate(url)
      }
    }
    return self.clients.openWindow(url)
  })())
})
