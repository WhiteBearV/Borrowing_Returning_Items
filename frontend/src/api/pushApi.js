import { api } from './axiosInstance.js'

export const pushApi = {
  publicKey: () => api.get('/push/public-key').then((r) => r.data.public_key),
  subscribe: (sub) => api.post('/push/subscribe', sub),
  // token ส่งตรงตอนออกจากระบบ — logout ล้าง token ทันที interceptor อ่านไม่ทันแล้ว
  unsubscribe: (endpoint, token) => api.post('/push/unsubscribe', { endpoint },
    token ? { headers: { Authorization: `Bearer ${token}` } } : undefined),
}
