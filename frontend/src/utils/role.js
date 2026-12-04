// ระดับสิทธิ์ผู้ใช้ — ต้องตรงกับ backend app/utils/roles.py เสมอ
// เดิมคำว่า "Admin" ถูก hardcode ไว้หลายที่ พอเพิ่มระดับใหม่จะลืมแก้ที่ใดที่หนึ่ง

export const SUPERADMIN = 'superadmin'
export const ADMIN = 'admin'
export const STUDENT = 'student'

// ทุกระดับ เรียงจากสูงไปต่ำ — ใช้เติมตัวเลือกใน dropdown ทุกที่ ไม่ต้องเขียนรายการมือซ้ำ
// (เดิมหน้า Audit เขียนมือแล้วลืม superadmin จนกรองหาการกระทำของผู้ดูแลระบบสูงสุดไม่ได้)
export const ALL_ROLES = [SUPERADMIN, ADMIN, STUDENT]

export const ROLE_LABEL = {
  [SUPERADMIN]: 'ผู้ดูแลระบบสูงสุด',
  [ADMIN]: 'ผู้ดูแลคลัง',
  [STUDENT]: 'ผู้ใช้งาน',
}

// สีป้าย — ต้องแยกออกจากกันชัดพอให้เหลือบตาแล้วรู้ว่าตอนนี้ล็อกอินสิทธิ์ไหนอยู่
export const ROLE_BADGE_CLASS = {
  // ดีไซน์ 4 ธ.ค. 69: ยศสูงสุด = ฟ้าเข้มแบบแถบบน · ผู้ดูแลคลัง = ฟ้าอ่อน (เดิมแดง/ม่วง — แดงอ่านเป็น "ผิดพลาด")
  [SUPERADMIN]: 'bg-primary-900 text-white',
  [ADMIN]: 'bg-st-info-bg text-st-info',
  [STUDENT]: 'bg-gray-100 text-gray-600',
}

export const roleLabel = (role) => ROLE_LABEL[role] ?? role
export const roleBadgeClass = (role) => ROLE_BADGE_CLASS[role] ?? ROLE_BADGE_CLASS[STUDENT]

/** เจ้าหน้าที่ (ผู้ดูแลคลังขึ้นไป) — ใช้แทนการเทียบ role === 'admin' ทุกที่
 *  ไม่งั้น superadmin จะกลายเป็นสิทธิ์ "น้อยกว่า" admin ซึ่งผิดความตั้งใจ */
export const isStaff = (user) => user?.role === ADMIN || user?.role === SUPERADMIN
export const isSuperadmin = (user) => user?.role === SUPERADMIN

// ลำดับยศ — คู่แฝดของ backend app/utils/roles.py::can_manage_user (backend คือด่านจริง ที่นี่แค่ซ่อนปุ่ม)
// จัดการบัญชีคนอื่น (เปิด/ปิด · แก้ชั้นปี) ได้เฉพาะยศที่ต่ำกว่าตัวเอง ผู้ดูแลระบบสูงสุดจัดการได้ทุกคน
const ROLE_RANK = { [STUDENT]: 0, [ADMIN]: 1, [SUPERADMIN]: 2 }
export const canManageUser = (actor, target) =>
  isSuperadmin(actor) || (ROLE_RANK[target?.role] ?? 0) < (ROLE_RANK[actor?.role] ?? 0)
