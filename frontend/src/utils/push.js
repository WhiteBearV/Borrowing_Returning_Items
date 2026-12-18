// แจ้งเตือนบนมือถือ (Web Push) — จุดเดียวที่คุยกับ service worker / PushManager (แผน Plans/2026-12-02-web-push.md)
import { pushApi } from '../api/pushApi.js'

const OWNER_KEY = 'pushOwner' // บัญชีที่เปิดรับบนเครื่องนี้ — กันคนถัดไปบนเครื่องใช้ร่วมได้แจ้งเตือนของคนก่อน

const store = {
  get: (k) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch { /* private mode */ } },
}

export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true

/** 'ok' | 'insecure' (ไม่ใช่ https ที่เชื่อถือ) | 'ios-install' (iPhone ต้องเพิ่มลงหน้าจอโฮมก่อน) | 'unsupported' | 'denied' */
export function pushSupport() {
  if (!window.isSecureContext) return 'insecure'
  if (isIOS() && !isStandalone()) return 'ios-install'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  return 'ok'
}

export function registerServiceWorker() {
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/sw.js').catch(() => { /* เว็บยังใช้ได้ปกติ แค่ไม่มี push */ })
  }
}

async function currentSub() {
  if (!('serviceWorker' in navigator)) return null
  const reg = await navigator.serviceWorker.getRegistration()
  return reg ? reg.pushManager.getSubscription() : null
}

export async function isPushOn() {
  if (pushSupport() !== 'ok' || Notification.permission !== 'granted') return false
  return !!(await currentSub())
}

const toBytes = (b64) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(s, (c) => c.charCodeAt(0))
}
const sameKey = (a, b) => a && b && a.byteLength === b.byteLength && new Uint8Array(a).every((x, i) => x === b[i])

/** เปิดรับบนเครื่องนี้ — ต้องเรียกจากการกดปุ่มตรง ๆ (Safari ขออนุญาตได้เฉพาะใน user gesture จึงขอก่อน await อื่น) */
export async function enablePush(userId) {
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') throw new Error('ยังไม่ได้อนุญาตให้แจ้งเตือน เปิดได้ที่การตั้งค่าของเบราว์เซอร์หรือมือถือ')
  const key = toBytes(await pushApi.publicKey())
  let reg
  try {
    reg = await navigator.serviceWorker.register('/sw.js')
  } catch {
    // ส่วนใหญ่ = เข้าผ่านเลข IP แล้วกดข้ามคำเตือนใบรับรอง (Chrome ไม่โหลด sw.js จาก cert ที่ไม่เชื่อถือ) — ข้อความดิบเป็นอังกฤษ
    // ตั้งแต่มีโดเมน + ใบจริง (17 ธ.ค. 69) ทางแก้คือเข้าผ่านโดเมน ไม่ใช่ติดตั้ง CA
    throw new Error('เครื่องนี้ยังเปิดแจ้งเตือนจากเว็บนี้ไม่ได้ ถ้าเข้าเว็บด้วยเลข IP ให้เปิดผ่าน bears.cdti.ac.th แทน แล้วลองใหม่')
  }
  await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  if (sub && !sameKey(sub.options?.applicationServerKey, key)) { await sub.unsubscribe(); sub = null } // เปลี่ยนกุญแจ/ย้ายเซิร์ฟเวอร์
  if (!sub) {
    try {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
    } catch {
      // ต่อบริการ push ของผู้ผลิตเบราว์เซอร์ไม่ได้ — ที่เจอจริง (17 ธ.ค. 69) = Wi-Fi บล็อกพอร์ต 5228 ของ FCM
      // รองลงมา = Chrome โหมดไม่ระบุตัวตน · ข้อความดิบเป็นอังกฤษ ("Registration failed - push service error")
      throw new Error('ต่อบริการแจ้งเตือนของเบราว์เซอร์ไม่ได้ ลองสลับไปใช้เน็ตมือถือหรือ Wi-Fi อื่นแล้วกดเปิดอีกครั้ง (หน้าต่างไม่ระบุตัวตนก็เปิดไม่ได้)')
    }
  }
  await pushApi.subscribe(sub.toJSON())
  store.set(OWNER_KEY, userId)
}

/** เลิกรับบนเครื่องนี้ — แจ้งเซิร์ฟเวอร์ (ถ้าทำได้) แล้วยกเลิกที่เบราว์เซอร์เสมอ
 *  ต่อให้เรียก API ไม่สำเร็จ บริการ push จะตอบ 410 ครั้งถัดไปแล้วเซิร์ฟเวอร์ลบแถวเอง */
export async function disablePush(token) {
  const sub = await currentSub()
  store.set(OWNER_KEY, null)
  if (!sub) return
  try { await pushApi.unsubscribe(sub.endpoint, token) } catch { /* ไม่เป็นไร */ }
  await sub.unsubscribe()
}

/** หลังล็อกอิน: เครื่องนี้เปิดรับไว้ให้คนอื่น (token หมดอายุโดยไม่ได้กดออก) = ยกเลิกทิ้ง · คนเดิม = ยืนยันกับเซิร์ฟเวอร์ซ้ำ */
export async function syncPushOwner(userId) {
  try {
    const sub = await currentSub()
    if (!sub) return
    if (store.get(OWNER_KEY) !== String(userId)) { store.set(OWNER_KEY, null); await sub.unsubscribe(); return }
    await pushApi.subscribe(sub.toJSON())
  } catch { /* ไม่กระทบการใช้งานเว็บ */ }
}
