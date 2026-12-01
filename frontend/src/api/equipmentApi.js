import { api } from './axiosInstance.js'

export const equipmentApi = {
  list: (params) => api.get('/equipment', { params }).then((r) => r.data),
  get: (id) => api.get(`/equipment/${id}`).then((r) => r.data),
  // อุปกรณ์รุ่นเดียวกันหลายหน่วย (ครุภัณฑ์/วัสดุ) ยุบเป็นการ์ดเดียว — หน้ายืมของนักศึกษาใช้ตัวนี้
  listGrouped: (params) => api.get('/equipment/grouped', { params }).then((r) => r.data),
  listLocations: () => api.get('/equipment/locations').then((r) => r.data),
  // ชื่อรุ่นที่แนะนำตอนพิมพ์ค้นหา / ตอนค้นไม่เจอ (ไทย-อังกฤษ สะกดผิดเล็กน้อยได้)
  suggest: (q) => api.get('/equipment/search-suggest', { params: { q } }).then((r) => r.data),
  // recommendFor (เฉพาะเจ้าหน้าที่, ไม่บังคับ): user_id ของผู้ยืม — ได้ recommended_unit_id กลับมาด้วย
  // (equipment_service.dispatch_order กฎเดียวกับตอนอนุมัติจริง) ใช้ใน UnitPickerModal
  getGrouped: (id, recommendFor) =>
    api.get(`/equipment/grouped/${id}`, { params: recommendFor ? { recommend_for: recommendFor } : {} })
      .then((r) => r.data),
  create: (data) => api.post('/equipment', data).then((r) => r.data),
  update: (id, data) => api.patch(`/equipment/${id}`, data).then((r) => r.data),
  retire: (id, reason) => api.delete(`/equipment/${id}`, { params: reason ? { reason } : {} }),
  // ปลดระวางหลายรายการพร้อมกันแบบ best-effort — เหตุผลเดียวกันใช้กับทุกชิ้น คืน { retired: [id], failed: [{equipment_id, reason}] }
  bulkRetire: (equipment_ids, reason) => api.post('/equipment/bulk-retire', { equipment_ids, reason }).then((r) => r.data),
  // แยกวัสดุ (material) ก้อนเดียวที่ quantity_total > 1 เป็นรายชิ้นคนละรหัส — คืนหน่วยใหม่ทั้งหมด
  split: (id) => api.post(`/equipment/${id}/split`).then((r) => r.data),
  // เติมของเข้าคลัง (ซื้อเพิ่ม) — พิมพ์แค่จำนวนที่เพิ่ม ระบบตัดสินเองว่าจะบวกเข้าแถวเดิม (ก้อน/สิ้นเปลือง)
  // หรือสร้างแถวใหม่แยกรหัส (ครุภัณฑ์/วัสดุที่แยกรายชิ้นแล้ว)
  restock: (id, count) => api.post(`/equipment/${id}/restock`, { count }).then((r) => r.data),
  // ปรับยอดคงเหลือให้ตรงกับการนับจริง (SET ตรง ๆ ต่างจาก restock ที่บวกเพิ่ม) — เหตุผลบังคับ, รูปไม่บังคับ
  adjustStock: (id, newAvailable, reason, photoUrls) =>
    api.post(`/equipment/${id}/adjust-stock`, { new_available: newAvailable, reason, photo_urls: photoUrls }).then((r) => r.data),
  // ใบรับเข้าคลัง (receipt) / ใบปลดระวาง (disposal) เป็น PDF ตามช่วงวันที่
  stockDocument: (kind, date_from, date_to) =>
    api.get('/equipment/stock-document', { params: { kind, date_from, date_to }, responseType: 'blob' }).then((r) => r.data),
  // บันทึกขออนุมัติซ่อมแซมครุภัณฑ์ — ของที่สถานะชำรุด/กำลังซ่อมทั้งหมด
  repairDocument: () =>
    api.get('/equipment/repair-document', { responseType: 'blob' }).then((r) => r.data),
  deletePermanent: (id) => api.delete(`/equipment/${id}/permanent`),
  // ลบถาวรหลายรายการพร้อมกันแบบ best-effort — คืน { deleted: [id], failed: [{equipment_id, reason}] }
  bulkDelete: (equipment_ids) => api.post('/equipment/bulk-delete', { equipment_ids }).then((r) => r.data),
  // แก้ไขฟิลด์ปลอดภัยของหลายหน่วยพร้อมกัน (all-or-nothing) — คืน { updated: [...] }
  // status_reason บังคับเมื่อ update.status ถูกส่งมา (เฟส 8 — เปลี่ยนสถานะต้องอธิบายได้เสมอ)
  // quality_baseline/quality_reason (เฟส 10, ไม่บังคับ): ประเมินคุณภาพทั้งชุดพร้อมกัน
  bulkUpdate: (equipment_ids, update, status_reason, quality_baseline, quality_reason) =>
    api.patch('/equipment/bulk-update', {
      equipment_ids, update, status_reason, quality_baseline, quality_reason,
    }).then((r) => r.data),
  // ประเมินคุณภาพอุปกรณ์ (เฟส 10) — ปุ่ม "ประเมินคุณภาพ" บังคับเหตุผลเสมอ
  assessQuality: (id, quality_after, reason) =>
    api.post(`/equipment/${id}/quality`, { quality_after, reason }).then((r) => r.data),
  // ปรับยอดคงเหลือหลายรายการพร้อมกันแบบ delta (บวก/ลบเท่ากันทุกแถว) — clamp อิสระต่อแถว คืน { updated: [...] }
  bulkAdjustStock: (equipment_ids, delta, reason) =>
    api.patch('/equipment/bulk-adjust-stock', { equipment_ids, delta, reason }).then((r) => r.data),
  // นำเข้าจากไฟล์ทะเบียน (Excel): อ่านไฟล์ → ดูร่าง → ยืนยัน
  importPreview: (file) => {
    const fd = new FormData()
    fd.append('file', file)
    return api.post('/equipment/import/preview', fd, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data)
  },
  // body = ร่างที่แอดมินตรวจ/แก้แล้ว: { filename, rows: [{ code, action, name, location, status, category, reason }] }
  // แม่แบบนำเข้า .xlsx (ครุภัณฑ์ · วัสดุ · SN) — หัวตารางตรงกับตัวอ่านไฟล์ฝั่ง backend
  importTemplate: () => api.get('/equipment/import/template', { responseType: 'blob' }).then((r) => r.data),
  importCommit: (importId, body) =>
    api.post(`/equipment/import/${importId}/commit`, body).then((r) => r.data),
  uploadImage: (file) => {
    const fd = new FormData()
    fd.append('file', file)
    // ต้อง override ให้ axios ตั้ง multipart boundary เอง (default ของ instance เป็น application/json)
    return api.post('/equipment/upload-image', fd, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data)
  },
  // ค้นหาด้วยรูป → 5 รุ่นที่ใกล้ที่สุด (รูปไม่ถูกเก็บที่เซิร์ฟเวอร์)
  searchByImage: (file) => {
    const fd = new FormData()
    fd.append('file', file)
    return api.post('/equipment/search-by-image', fd, { headers: { 'Content-Type': 'multipart/form-data' } }).then((r) => r.data)
  },
  qrcode: (id) => api.get(`/equipment/${id}/qrcode`, { responseType: 'blob' }).then((r) => r.data),
  // ชิ้นส่วน/การอัพเกรด — อายุและมูลค่าของแต่ละชิ้นแยกจากเครื่องหลัก (ถอดออกแล้วยังอยู่เป็นประวัติ)
  listParts: (id, includeRemoved = true) =>
    api.get(`/equipment/${id}/parts`, { params: { include_removed: includeRemoved } }).then((r) => r.data),
  addPart: (id, data) => api.post(`/equipment/${id}/parts`, data).then((r) => r.data),
  updatePart: (id, partId, data) => api.patch(`/equipment/${id}/parts/${partId}`, data).then((r) => r.data),
  removePart: (id, partId, data) => api.post(`/equipment/${id}/parts/${partId}/remove`, data).then((r) => r.data),
  listCategories: () => api.get('/equipment-categories').then((r) => r.data),
  createCategory: (data) => api.post('/equipment-categories', data).then((r) => r.data),
  updateCategory: (id, data) => api.patch(`/equipment-categories/${id}`, data).then((r) => r.data),
  deleteCategory: (id) => api.delete(`/equipment-categories/${id}`),
}
