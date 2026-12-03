import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api } from '../api/axiosInstance.js'
import { authApi } from '../api/authApi.js'
import { disablePush, syncPushOwner } from '../utils/push.js'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)       // User object จาก /users/me
  const [loading, setLoading] = useState(true)  // ตรวจสอบ token ตอน startup

  useEffect(() => {
    const token = localStorage.getItem('access_token')
    if (token) {
      api.get('/users/me')
        .then((res) => { setUser(res.data); syncPushOwner(res.data.id) })
        .catch(() => localStorage.removeItem('access_token'))
        .finally(() => setLoading(false))
    } else {
      setLoading(false)
    }
  }, [])

  const login = useCallback(async (identifier, password) => {
    const data = await authApi.login(identifier, password)
    localStorage.setItem('access_token', data.access_token)
    localStorage.setItem('refresh_token', data.refresh_token)
    const me = await api.get('/users/me')
    setUser(me.data)
    syncPushOwner(me.data.id)  // เครื่องนี้เปิดรับไว้ให้คนอื่น = ยกเลิก (คอมแล็บที่คนก่อนไม่ได้กดออก)
    return me.data
  }, [])

  const logout = useCallback(() => {
    // เลิกรับแจ้งเตือนบนเครื่องนี้ก่อนล้าง token (ต้องใช้ยิง API) — ไม่รอ ออกจากระบบต้องทันที
    disablePush(localStorage.getItem('access_token')).catch(() => {})
    localStorage.removeItem('access_token')
    localStorage.removeItem('refresh_token')
    localStorage.removeItem('borrowCart')  // กันตะกร้าค้างข้ามคนเมื่อสลับบัญชีบนเครื่องเดียวกัน
    setUser(null)
  }, [])

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, setUser }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuthContext() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuthContext must be used inside AuthProvider')
  return ctx
}
