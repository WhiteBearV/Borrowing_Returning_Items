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
    // ส่วนใหญ่ = กดข้ามคำเตือนใบรับรองแต่ยังไม่ได้ติดตั้ง CA (Chrome ไม่โหลด sw.js จาก cert ที่ไม่เชื่อถือ) — ข้อความดิบเป็นอังกฤษ
    throw new Error('เครื่องนี้ยังไม่เชื่อถือใบรับรองของเว็บ ติดตั้งใบรับรองที่หน้า "ติดตั้งใบรับรอง" (/install-cert) ก่อน แล้วลองใหม่')
  }
  await navigator.serviceWorker.ready
  let sub = await reg.pushManager.getSubscription()
  if (sub && !sameKey(sub.options?.applicationServerKey, key)) { await sub.unsubscribe(); sub = null } // เปลี่ยนกุญแจ/ย้ายเซิร์ฟเวอร์
  if (!sub) {
    try {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
    } catch {
      // Chrome โหมดไม่ระบุตัวตน / เบราว์เซอร์ที่ไม่มีบริการ push — ข้อความดิบเป็นอังกฤษ ("Registration failed - permission denied")
      throw new Error('เบราว์เซอร์นี้เปิดรับแจ้งเตือนไม่ได้ (เช่น หน้าต่างไม่ระบุตัวตน) ลองเปิดเว็บในหน้าต่างปกติ')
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
