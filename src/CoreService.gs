/**
 * CoreService.gs — Nghiệp vụ Lõi BlueCore:
 * 1. Quản lý Phòng ban / Dự án (Core_Departments)
 * 2. Tạo mới Nhân sự chống trùng lặp 2 lớp (Email chặn cứng + Họ tên cảnh báo)
 * 3. Phân quyền đa Ứng dụng (BLUEDOC / BLUECARE / BLUECONNECT) & Chuyển phòng ban
 * 4. Nút 1-Click Offboarding (Khóa NV + Thu hồi quyền tất cả App + Phát sự kiện USER_OFFBOARDED)
 */

function getCoreActor_() {
  const cfg = getCoreConfig();
  if (cfg.demoMode) return 'admin.core@demo.org';

  const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  if (!email) {
    throw new Error('UNAUTHORIZED: Chưa đăng nhập tài khoản Google Workspace.');
  }

  // WHITELIST ADMIN BẮT BUỘC TRÊN PRODUCTION: Chặn nhân viên phổ thông truy cập BlueCore Admin
  const isWhitelisted = cfg.adminEmails.indexOf(email) !== -1;
  if (!isWhitelisted) {
    writeCoreAudit(email, 'ACCESS_DENIED_ADMIN', 'BlueCore', 'Email không nằm trong BLUECORE_ADMIN_EMAILS');
    throw new Error('FORBIDDEN: Tài khoản "' + email + '" không có quyền Quản trị BlueCore.');
  }
  return email;
}

/**
 * Lấy toàn bộ dữ liệu hiển thị cho màn hình quản trị BlueCore
 */
function getBlueCoreDashboard() {
  const actor = getCoreActor_();
  const bundle = getCoreBundle();

  const deptMap = {};
  bundle.departments.forEach(d => { deptMap[String(d.dept_id)] = String(d.dept_name); });

  const employees = bundle.employees.map(emp => {
    const empId = String(emp.employee_id);
    const mems = bundle.memberships.filter(m => String(m.employee_id) === empId);
    const perms = bundle.permissions.filter(p => String(p.employee_id) === empId && String(p.status) === 'ACTIVE');

    return {
      employee_id: empId,
      email: String(emp.email),
      full_name: String(emp.full_name),
      title: String(emp.title || ''),
      org_role: String(emp.org_role || (perms[0] ? perms[0].app_role : 'STAFF')),
      status: String(emp.status || 'ACTIVE'),
      joined_date: String(emp.joined_date || '').slice(0, 10),
      left_date: String(emp.left_date || '').slice(0, 10),
      dept_ids: mems.map(m => String(m.dept_id)),
      dept_names: mems.map(m => (deptMap[String(m.dept_id)] || m.dept_id) + (asBool(m.is_head) ? ' ★' : '')),
      app_permissions: perms.map(p => ({
        app_id: String(p.app_id),
        app_role: String(p.app_role),
        app_options_json: String(p.app_options_json || '{}'),
      })),
    };
  });

  const departments = bundle.departments.map(d => {
    const did = String(d.dept_id);
    const memberIds = bundle.memberships.filter(m => String(m.dept_id) === did).map(m => String(m.employee_id));
    const activeMembers = employees.filter(e => e.status === 'ACTIVE' && memberIds.indexOf(e.employee_id) !== -1).length;
    const inactiveMembers = employees.filter(e => e.status !== 'ACTIVE' && memberIds.indexOf(e.employee_id) !== -1).length;
    return {
      dept_id: did,
      dept_name: String(d.dept_name),
      dept_type: String(d.dept_type),
      head_employee_id: String(d.head_employee_id || ''),
      status: String(d.status || 'ACTIVE'),
      google_group_email: String(d.google_group_email || ''),
      member_count: memberIds.length,
      active_count: activeMembers,
      inactive_count: inactiveMembers,
    };
  });

  const roles = (bundle.roles || []).map(r => ({
    role_code: String(r.role_code),
    role_name: String(r.role_name),
    description: String(r.description || ''),
    status: String(r.status || 'ACTIVE'),
  }));

  const jobTitles = (bundle.jobTitles || []).map(j => ({
    title_id: String(j.title_id),
    title_name: String(j.title_name),
    level: String(j.level || 'Staff'),
    status: String(j.status || 'ACTIVE'),
  }));

  const apps = bundle.apps.map(a => {
    const aid = String(a.app_id);
    const activePerms = bundle.permissions.filter(p => String(p.app_id) === aid && String(p.status) === 'ACTIVE');
    const roleCounts = { STAFF: 0, LEAD: 0, EDITOR: 0, ADMIN: 0 };
    activePerms.forEach(p => {
      const r = String(p.app_role || 'STAFF').toUpperCase();
      if (roleCounts[r] !== undefined) roleCounts[r]++;
    });
    return {
      app_id: aid,
      app_name: String(a.app_name),
      description: String(a.description || ''),
      sync_webhook_url: String(a.sync_webhook_url || ''),
      status: String(a.status || 'ACTIVE'),
      conn_status: String(a.conn_status || (String(a.sync_webhook_url || '').trim() ? 'UNKNOWN' : 'NOT_CONFIGURED')),
      last_checked_at: String(a.last_checked_at || ''),
      last_error: String(a.last_error || ''),
      user_count: activePerms.length,
      role_counts: roleCounts,
    };
  });

  // Tính toán thống kê tổng quan cho Tab Thống kê
  const activeEmps = employees.filter(e => e.status === 'ACTIVE');
  const inactiveEmps = employees.filter(e => e.status !== 'ACTIVE');
  const titleDistMap = {};
  activeEmps.forEach(e => {
    const t = e.title || 'Chưa phân chức danh';
    titleDistMap[t] = (titleDistMap[t] || 0) + 1;
  });
  const titleDistribution = Object.keys(titleDistMap)
    .map(k => ({ title_name: k, count: titleDistMap[k] }))
    .sort((a, b) => b.count - a.count);

  return {
    ok: true,
    actor: actor,
    demoMode: getCoreConfig().demoMode,
    employees: employees,
    departments: departments,
    roles: roles,
    jobTitles: jobTitles,
    apps: apps,
    stats: {
      total_employees: employees.length,
      active_employees: activeEmps.length,
      inactive_employees: inactiveEmps.length,
      total_departments: departments.filter(d => d.dept_id !== 'GRP_ALL' && d.status === 'ACTIVE').length,
      title_distribution: titleDistribution,
    },
    recentEvents: getRecentOutboxEvents(25),
  };
}

/**
 * 1. Tạo mới Phòng ban / Dự án (chống trùng mã dept_id)
 */
function createDepartment(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const actor = getCoreActor_();
    const deptId = String(payload.dept_id || '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const deptName = String(payload.dept_name || '').trim();
    const deptType = String(payload.dept_type || 'DEPARTMENT').trim().toUpperCase();

    if (!deptId || !deptName) {
      return { ok: false, message: 'Vui lòng nhập đầy đủ Mã phòng ban và Tên phòng ban.' };
    }

    const existing = readSheetObjects(CORE_TABS.DEPARTMENTS);
    if (existing.some(d => String(d.dept_id).toUpperCase() === deptId)) {
      return { ok: false, error: 'DUPLICATE_DEPT', message: 'Mã phòng ban "' + deptId + '" đã tồn tại!' };
    }

    const sheet = getCoreSheetStrict(CORE_TABS.DEPARTMENTS);
    const ggEmail = String(payload.google_group_email || '').trim().toLowerCase();
    sheet.appendRow([deptId, deptName, deptType, 'GRP_ALL', String(payload.head_employee_id || ''), 'ACTIVE', ggEmail]);

    invalidateCoreCache();
    writeCoreAudit(actor, 'CREATE_DEPT', deptId, deptName + (ggEmail ? ' | ' + ggEmail : ''));
    publishCoreEvent('DEPT_SYNC', 'ALL', {
      dept_id: deptId,
      dept_name: deptName,
      dept_type: deptType,
      google_group_email: ggEmail,
      status: 'ACTIVE',
    });

    return { ok: true, dept_id: deptId, message: 'Đã tạo phòng ban "' + deptName + '" (' + deptId + ') và phát sự kiện DEPT_SYNC!' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 1A. Cập nhật chi tiết Phòng ban / Dự án hiện có (Tên, Loại, Trưởng nhóm, Google Group Email, Trạng thái)
 */
function updateDepartment(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const actor = getCoreActor_();
    const deptId = String(payload.dept_id || '').trim();
    const deptName = String(payload.dept_name || '').trim();
    const deptType = String(payload.dept_type || 'DEPARTMENT').trim().toUpperCase();
    const headEmpId = String(payload.head_employee_id || '').trim();
    const status = String(payload.status || 'ACTIVE').trim().toUpperCase();
    const ggEmail = String(payload.google_group_email || '').trim().toLowerCase();

    if (!deptId || !deptName) {
      return { ok: false, message: 'Vui lòng nhập đầy đủ Tên phòng ban / dự án.' };
    }

    const existing = readSheetObjects(CORE_TABS.DEPARTMENTS);
    const found = existing.find(d => String(d.dept_id) === deptId);
    if (!found) {
      return { ok: false, message: 'Không tìm thấy phòng ban mã "' + deptId + '".' };
    }

    const finalType = deptId === 'GRP_ALL' ? 'ORG' : deptType;
    const finalStatus = deptId === 'GRP_ALL' ? 'ACTIVE' : status;
    const sheet = getCoreSheetStrict(CORE_TABS.DEPARTMENTS);
    const r = found._rowIndex;

    sheet.getRange(r, 2).setValue(deptName);
    sheet.getRange(r, 3).setValue(finalType);
    sheet.getRange(r, 5).setValue(headEmpId);
    sheet.getRange(r, 6).setValue(finalStatus);
    if (sheet.getLastColumn() < 7) {
      sheet.getRange(1, 7).setValue('google_group_email').setFontWeight('bold').setBackground('#0B2545').setFontColor('#FFFFFF');
    }
    sheet.getRange(r, 7).setValue(ggEmail);

    invalidateCoreCache();
    writeCoreAudit(actor, 'UPDATE_DEPT', deptId, deptName + ' | ' + finalStatus + (ggEmail ? ' | ' + ggEmail : ''));
    publishCoreEvent('DEPT_SYNC', 'ALL', {
      dept_id: deptId,
      dept_name: deptName,
      dept_type: finalType,
      head_employee_id: headEmpId,
      google_group_email: ggEmail,
      status: finalStatus,
    });

    return { ok: true, dept_id: deptId, message: 'Đã cập nhật "' + deptName + '" (' + deptId + ') và phát sự kiện DEPT_SYNC!' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 1B. CRUD & Lưu trữ Chức vụ (Core_Roles: STAFF, LEAD, EDITOR, ADMIN...)
 */
function saveRole(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const actor = getCoreActor_();
    const isEdit = Boolean(payload.is_edit);
    const roleCode = String(payload.role_code || '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_');
    const roleName = String(payload.role_name || '').trim();
    const description = String(payload.description || '').trim();
    if (!roleCode || !roleName) return { ok: false, message: 'Vui lòng nhập đầy đủ Mã chức vụ và Tên hiển thị.' };

    const existing = readRolesSafe_();
    const sheet = getCoreSheetStrict(CORE_TABS.ROLES);
    const found = existing.find(r => String(r.role_code).toUpperCase() === roleCode);

    if (isEdit) {
      if (!found) return { ok: false, message: 'Không tìm thấy chức vụ "' + roleCode + '".' };
      sheet.getRange(found._rowIndex, 2).setValue(roleName);
      sheet.getRange(found._rowIndex, 3).setValue(description);
      invalidateCoreCache();
      writeCoreAudit(actor, 'UPDATE_ROLE', roleCode, roleName);
      return { ok: true, message: 'Đã cập nhật chức vụ "' + roleName + '" (' + roleCode + ')!' };
    } else {
      if (found) return { ok: false, message: 'Mã chức vụ "' + roleCode + '" đã tồn tại!' };
      sheet.appendRow([roleCode, roleName, description, 'ACTIVE']);
      invalidateCoreCache();
      writeCoreAudit(actor, 'CREATE_ROLE', roleCode, roleName);
      return { ok: true, message: 'Đã thêm chức vụ "' + roleName + '" (' + roleCode + ')!' };
    }
  } finally {
    lock.releaseLock();
  }
}

function toggleRoleStatus(roleCode, nextStatus) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const actor = getCoreActor_();
    const code = String(roleCode || '').trim().toUpperCase();
    const status = String(nextStatus || 'ARCHIVED').trim().toUpperCase();
    const existing = readRolesSafe_();
    const found = existing.find(r => String(r.role_code).toUpperCase() === code);
    if (!found) return { ok: false, message: 'Không tìm thấy chức vụ "' + code + '".' };
    getCoreSheetStrict(CORE_TABS.ROLES).getRange(found._rowIndex, 4).setValue(status);
    invalidateCoreCache();
    writeCoreAudit(actor, status === 'ARCHIVED' ? 'ARCHIVE_ROLE' : 'RESTORE_ROLE', code, status);
    return { ok: true, message: (status === 'ARCHIVED' ? 'Đã lưu trữ chức vụ ' : 'Đã khôi phục chức vụ ') + code + '!' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 1C. CRUD & Lưu trữ Chức danh (Core_Job_Titles: Cán bộ địa bàn, Nhân viên điều phối...)
 */
function saveJobTitle(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const actor = getCoreActor_();
    const titleId = String(payload.title_id || '').trim();
    const titleName = String(payload.title_name || '').replace(/\s+/g, ' ').trim();
    const level = String(payload.level || 'Staff').trim();
    if (!titleName) return { ok: false, message: 'Vui lòng nhập Tên chức danh.' };

    const existing = readJobTitlesSafe_();
    const sheet = getCoreSheetStrict(CORE_TABS.JOB_TITLES);
    const normNew = normalizeVi(titleName);

    if (titleId) {
      const found = existing.find(j => String(j.title_id) === titleId);
      if (!found) return { ok: false, message: 'Không tìm thấy chức danh ' + titleId };
      if (existing.some(j => String(j.title_id) !== titleId && normalizeVi(j.title_name) === normNew)) {
        return { ok: false, message: 'Tên chức danh "' + titleName + '" bị trùng với chức danh khác!' };
      }
      sheet.getRange(found._rowIndex, 2).setValue(titleName);
      sheet.getRange(found._rowIndex, 3).setValue(level);
      invalidateCoreCache();
      writeCoreAudit(actor, 'UPDATE_JOB_TITLE', titleId, titleName + ' (' + level + ')');
      return { ok: true, message: 'Đã cập nhật chức danh "' + titleName + '"!' };
    } else {
      if (existing.some(j => normalizeVi(j.title_name) === normNew)) {
        return { ok: false, message: 'Chức danh "' + titleName + '" đã tồn tại trong Master Settings!' };
      }
      let maxNum = 0;
      existing.forEach(j => {
        const m = String(j.title_id || '').match(/^JT-(\d+)$/i);
        if (m && Number(m[1]) > maxNum) maxNum = Number(m[1]);
      });
      const nextNum = maxNum + 1;
      const newId = 'JT-' + (nextNum < 10 ? '00' : (nextNum < 100 ? '0' : '')) + nextNum;
      sheet.appendRow([newId, titleName, level, 'ACTIVE']);
      invalidateCoreCache();
      writeCoreAudit(actor, 'CREATE_JOB_TITLE', newId, titleName);
      return { ok: true, title_id: newId, message: 'Đã thêm chức danh "' + titleName + '" (' + newId + ')!' };
    }
  } finally {
    lock.releaseLock();
  }
}

function toggleJobTitleStatus(titleId, nextStatus) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const actor = getCoreActor_();
    const id = String(titleId || '').trim();
    const status = String(nextStatus || 'ARCHIVED').trim().toUpperCase();
    const existing = readJobTitlesSafe_();
    const found = existing.find(j => String(j.title_id) === id);
    if (!found) return { ok: false, message: 'Không tìm thấy chức danh ' + id };
    getCoreSheetStrict(CORE_TABS.JOB_TITLES).getRange(found._rowIndex, 4).setValue(status);
    invalidateCoreCache();
    writeCoreAudit(actor, status === 'ARCHIVED' ? 'ARCHIVE_JOB_TITLE' : 'RESTORE_JOB_TITLE', id, status);
    return { ok: true, message: (status === 'ARCHIVED' ? 'Đã lưu trữ chức danh ' : 'Đã khôi phục chức danh ') + found.title_name + '!' };
  } finally {
    lock.releaseLock();
  }
}

// Giữ alias tương thích ngược
function createJobTitle(payload) { return saveJobTitle(payload); }

/**
 * 2. Tạo mới Nhân viên (Chống trùng Email tuyệt đối + Cảnh báo trùng Họ tên) & Cấp quyền đa App
 */
function createCoreEmployee(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const actor = getCoreActor_();
    const fullName = String(payload.full_name || '').replace(/\s+/g, ' ').trim();
    const email = String(payload.email || '').trim().toLowerCase();
    const title = String(payload.title || '').trim() || 'Cán bộ địa bàn';
    const orgRole = String(payload.org_role || 'STAFF').trim().toUpperCase();
    const confirmSameName = Boolean(payload.confirm_same_name);
    const deptIds = Array.isArray(payload.dept_ids) ? payload.dept_ids.map(String).filter(Boolean) : [];
    const appGrants = Array.isArray(payload.app_grants) ? payload.app_grants : []; // [{app_id, app_role, need_sheet_view}]

    if (!fullName || fullName.length < 2) {
      return { ok: false, message: 'Vui lòng nhập Họ và tên nhân sự.' };
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return { ok: false, message: 'Email không hợp lệ.' };
    }

    const existingEmps = readSheetObjects(CORE_TABS.EMPLOYEES);

    // Chặn cứng trùng Email
    const dupEmail = existingEmps.find(e => String(e.email || '').trim().toLowerCase() === email);
    if (dupEmail) {
      return {
        ok: false,
        error: 'DUPLICATE_EMAIL',
        message: 'Email "' + email + '" đã tồn tại (Mã ' + dupEmail.employee_id + ' — ' + dupEmail.full_name + ', Trạng thái: ' + dupEmail.status + ')!',
      };
    }

    // Cảnh báo trùng Họ tên không dấu
    const normName = normalizeVi(fullName);
    const dupName = existingEmps.find(e => normalizeVi(e.full_name) === normName);
    if (dupName && !confirmSameName) {
      return {
        ok: false,
        error: 'DUPLICATE_NAME_WARNING',
        message: 'Đã có nhân sự trùng họ tên "' + dupName.full_name + '" (' + dupName.email + ' — ' + dupName.employee_id + '). Xác nhận nếu đây là người khác.',
      };
    }

    const empId = nextEmpId_(existingEmps);
    const today = fmtDate(new Date());

    // Ghi Core_Employees (tự tương thích nếu DB cũ chưa có cột 8 org_role)
    const empSheet = getCoreSheetStrict(CORE_TABS.EMPLOYEES);
    if (empSheet.getLastColumn() < 8) {
      empSheet.getRange(1, 8).setValue('org_role').setFontWeight('bold').setBackground('#0B2545').setFontColor('#FFFFFF');
    }
    empSheet.appendRow([empId, email, fullName, title, 'ACTIVE', today, '', orgRole]);

    // Ghi Core_Memberships
    const memSheet = getCoreSheetStrict(CORE_TABS.MEMBERSHIPS);
    deptIds.forEach(did => {
      memSheet.appendRow([genId('MEM'), empId, did, Boolean(payload.is_head)]);
    });

    // Ghi Core_App_Permissions & Phát sự kiện USER_UPSERT tới từng App được cấp quyền
    const permSheet = getCoreSheetStrict(CORE_TABS.APP_PERMISSIONS);
    const grantedApps = [];

    appGrants.forEach(g => {
      const appId = String(g.app_id || '').trim().toUpperCase();
      const appRole = String(g.app_role || 'STAFF').trim().toUpperCase();
      const optsObj = g.need_sheet_view ? { need_sheet_view: true } : {};
      if (!appId) return;
      permSheet.appendRow([genId('PRM'), empId, appId, appRole, JSON.stringify(optsObj), 'ACTIVE']);
      const permRowIdx = permSheet.getLastRow();
      grantedApps.push(appId);

      const evRes = publishCoreEvent('USER_UPSERT', appId, {
        employee_id: empId,
        email: email,
        full_name: fullName,
        title: title,
        dept_ids: ['GRP_ALL'].concat(deptIds),
        app_role: appRole,
        app_options: optsObj,
        status: 'ACTIVE',
      });
      const psUrl = evRes && evRes.direct_results && evRes.direct_results[appId] && evRes.direct_results[appId].personal_sheet_url;
      if (psUrl) {
        optsObj.personal_sheet_url = String(psUrl);
        permSheet.getRange(permRowIdx, 5).setValue(JSON.stringify(optsObj));
      }
    });

    invalidateCoreCache();
    emitAndSyncGoogleGroups_(email, ['GRP_ALL'].concat(deptIds), [], 'EMPLOYEE_CREATED');
    writeCoreAudit(actor, 'CREATE_EMPLOYEE', empId, email + ' | Apps: ' + grantedApps.join(','));

    return {
      ok: true,
      employee_id: empId,
      message: 'Đã tạo ' + fullName + ' (' + empId + ') và đẩy sự kiện đồng bộ tới ' + grantedApps.length + ' ứng dụng (' + (grantedApps.join(', ') || 'Chưa cấp app') + ')!',
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 3. Cập nhật Phòng ban & Phân quyền đa App cho nhân viên hiện có
 */
function updateEmployeeAccess(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const actor = getCoreActor_();
    const empId = String(payload.employee_id || '').trim();
    const newTitle = payload.title !== undefined ? String(payload.title).trim() : null;
    const newOrgRole = payload.org_role !== undefined ? String(payload.org_role).trim().toUpperCase() : null;
    const deptIds = Array.isArray(payload.dept_ids) ? payload.dept_ids.map(String).filter(Boolean) : [];
    const appGrants = Array.isArray(payload.app_grants) ? payload.app_grants : [];

    const emps = readSheetObjects(CORE_TABS.EMPLOYEES);
    const emp = emps.find(e => String(e.employee_id) === empId);
    if (!emp || String(emp.status) !== 'ACTIVE') {
      return { ok: false, message: 'Không tìm thấy nhân viên đang ACTIVE với mã ' + empId };
    }

    // Cập nhật Chức danh & Chức vụ nếu có thay đổi
    const empSheet = getCoreSheetStrict(CORE_TABS.EMPLOYEES);
    if (newTitle) empSheet.getRange(emp._rowIndex, 4).setValue(newTitle);
    if (newOrgRole) {
      if (empSheet.getLastColumn() < 8) {
        empSheet.getRange(1, 8).setValue('org_role').setFontWeight('bold').setBackground('#0B2545').setFontColor('#FFFFFF');
      }
      empSheet.getRange(emp._rowIndex, 8).setValue(newOrgRole);
    }

    // Tính chênh lệch phòng ban cũ vs mới để đồng bộ Google Groups chính xác
    const oldDeptIds = readSheetObjects(CORE_TABS.MEMBERSHIPS)
      .filter(m => String(m.employee_id) === empId)
      .map(m => String(m.dept_id));
    const addedDepts = deptIds.filter(d => oldDeptIds.indexOf(d) === -1);
    const removedDepts = oldDeptIds.filter(d => deptIds.indexOf(d) === -1);

    // Cập nhật Core_Memberships (xóa dòng cũ của empId, ghi lại danh sách mới)
    const memSheet = getCoreSheetStrict(CORE_TABS.MEMBERSHIPS);
    deleteRowsByColumnMatch_(memSheet, 2, empId);
    deptIds.forEach(did => {
      memSheet.appendRow([genId('MEM'), empId, did, false]);
    });

    // Tìm các App trước đó user có quyền để phát REVOKED/OFFBOARDED nếu bị gỡ quyền & giữ lại personal_sheet_url cũ
    const permSheet = getCoreSheetStrict(CORE_TABS.APP_PERMISSIONS);
    const oldPerms = readSheetObjects(CORE_TABS.APP_PERMISSIONS)
      .filter(p => String(p.employee_id) === empId && String(p.status) === 'ACTIVE');
    const oldAppIds = oldPerms.map(p => String(p.app_id));
    const oldOptsByApp = {};
    oldPerms.forEach(p => {
      try { oldOptsByApp[String(p.app_id).toUpperCase()] = JSON.parse(String(p.app_options_json || '{}')); } catch (e) {}
    });

    deleteRowsByColumnMatch_(permSheet, 2, empId);

    const newAppIds = [];
    appGrants.forEach(g => {
      const appId = String(g.app_id || '').trim().toUpperCase();
      const appRole = String(g.app_role || 'STAFF').trim().toUpperCase();
      if (!appId) return;
      const prevOpts = oldOptsByApp[appId] || {};
      const optsObj = {};
      if (g.need_sheet_view) optsObj.need_sheet_view = true;
      if (prevOpts.personal_sheet_url) optsObj.personal_sheet_url = prevOpts.personal_sheet_url;

      permSheet.appendRow([genId('PRM'), empId, appId, appRole, JSON.stringify(optsObj), 'ACTIVE']);
      const permRowIdx = permSheet.getLastRow();
      newAppIds.push(appId);

      const evRes = publishCoreEvent('USER_UPSERT', appId, {
        employee_id: empId,
        email: String(emp.email),
        full_name: String(emp.full_name),
        title: String(emp.title || ''),
        dept_ids: ['GRP_ALL'].concat(deptIds),
        app_role: appRole,
        app_options: optsObj,
        status: 'ACTIVE',
      });
      const psUrl = evRes && evRes.direct_results && evRes.direct_results[appId] && evRes.direct_results[appId].personal_sheet_url;
      if (psUrl) {
        optsObj.personal_sheet_url = String(psUrl);
        permSheet.getRange(permRowIdx, 5).setValue(JSON.stringify(optsObj));
      }
    });

    // Các App bị gỡ quyền -> bắn sự kiện thu hồi riêng cho App đó
    oldAppIds.filter(aid => newAppIds.indexOf(aid) === -1).forEach(revokedAppId => {
      publishCoreEvent('USER_OFFBOARDED', revokedAppId, {
        employee_id: empId,
        email: String(emp.email),
        reason: 'APP_ACCESS_REVOKED',
      });
    });

    invalidateCoreCache();
    if (addedDepts.length > 0 || removedDepts.length > 0) {
      emitAndSyncGoogleGroups_(String(emp.email), addedDepts, removedDepts, 'DEPT_TRANSFER');
    }
    writeCoreAudit(actor, 'UPDATE_ACCESS', empId, 'Depts: ' + deptIds.join(',') + ' | Apps: ' + newAppIds.join(','));
    return { ok: true, message: 'Đã cập nhật phòng ban & phân quyền đa ứng dụng cho ' + emp.full_name + '!' };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 4. OFFBOARDING AN TOÀN: Bắt buộc xác nhận đúng mã nhân sự (VD: EMP-003) ở cả Client lẫn Server
 */
function offboardEmployee(employeeId, confirmCode, reason) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const actor = getCoreActor_();
    const empId = String(employeeId || '').trim();
    const typedCode = String(confirmCode || '').trim().toUpperCase();

    if (!typedCode || typedCode !== empId.toUpperCase()) {
      return {
        ok: false,
        error: 'CONFIRM_MISMATCH',
        message: 'Mã xác nhận không khớp! Vui lòng nhập chính xác "' + empId + '" để thực hiện Offboard.',
      };
    }

    const empSheet = getCoreSheetStrict(CORE_TABS.EMPLOYEES);
    const emps = readSheetObjects(CORE_TABS.EMPLOYEES);
    const emp = emps.find(e => String(e.employee_id) === empId);
    if (!emp) return { ok: false, message: 'Không tìm thấy nhân viên ' + empId };

    // 1. Đổi status = INACTIVE & ghi ngày nghỉ việc
    empSheet.getRange(emp._rowIndex, 5).setValue('INACTIVE');
    empSheet.getRange(emp._rowIndex, 7).setValue(fmtDate(new Date()));

    // 2. Thu hồi toàn bộ quyền trong Core_App_Permissions & bắn USER_OFFBOARDED tới từng App
    const permSheet = getCoreSheetStrict(CORE_TABS.APP_PERMISSIONS);
    const allPerms = readSheetObjects(CORE_TABS.APP_PERMISSIONS);
    const revokedApps = [];

    allPerms.forEach(p => {
      if (String(p.employee_id) === empId && String(p.status) === 'ACTIVE') {
        permSheet.getRange(p._rowIndex, 6).setValue('REVOKED');
        const appId = String(p.app_id);
        revokedApps.push(appId);
        publishCoreEvent('USER_OFFBOARDED', appId, {
          employee_id: empId,
          email: String(emp.email),
          full_name: String(emp.full_name),
          reason: String(reason || 'EMPLOYEE_OFFBOARDED'),
          offboarded_at: fmtDateTime(new Date()),
        });
      }
    });

    // 3. Gỡ khỏi toàn bộ Google Groups (GRP_ALL + các phòng ban từng tham gia)
    const empDepts = readSheetObjects(CORE_TABS.MEMBERSHIPS)
      .filter(m => String(m.employee_id) === empId)
      .map(m => String(m.dept_id));
    invalidateCoreCache();
    emitAndSyncGoogleGroups_(String(emp.email), [], ['GRP_ALL'].concat(empDepts), 'EMPLOYEE_OFFBOARDED');
    writeCoreAudit(actor, 'OFFBOARD_EMPLOYEE', empId, emp.email + ' | Revoked: ' + revokedApps.join(','));

    return {
      ok: true,
      revoked_apps: revokedApps,
      message: 'Đã Offboard ' + emp.full_name + ' và phát lệnh thu hồi quyền tới ' + revokedApps.length + ' ứng dụng (' + (revokedApps.join(', ') || 'không có') + ')!',
    };
  } finally {
    lock.releaseLock();
  }
}

function nextEmpId_(existing) {
  let max = 0;
  existing.forEach(e => {
    const m = String(e.employee_id || '').match(/^EMP-(\d+)$/i);
    if (m && Number(m[1]) > max) max = Number(m[1]);
  });
  const n = max + 1;
  return 'EMP-' + (n < 10 ? '00' : (n < 100 ? '0' : '')) + n;
}

function deleteRowsByColumnMatch_(sheet, colIndex1Based, targetVal) {
  const vals = sheet.getDataRange().getValues();
  for (let i = vals.length - 1; i >= 1; i--) {
    if (String(vals[i][colIndex1Based - 1]) === String(targetVal)) {
      sheet.deleteRow(i + 1);
    }
  }
}

/**
 * 5. Cấu hình URL & API Key kết nối tới 1 ứng dụng vệ tinh (VD: BLUEDOC) ngay trên giao diện BlueCore
 */
function saveAppConnection(payload) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const actor = getCoreActor_();
    const appId = String(payload.app_id || '').trim().toUpperCase();
    const webhookUrl = String(payload.sync_webhook_url || '').trim();
    const apiKeyVal = String(payload.api_key_value || '').trim();

    const appSheet = getCoreSheetStrict(CORE_TABS.APP_REGISTRY);
    const apps = readSheetObjects(CORE_TABS.APP_REGISTRY);
    const found = apps.find(a => String(a.app_id) === appId);
    if (!found) return { ok: false, message: 'Không tìm thấy ứng dụng ' + appId };

    appSheet.getRange(found._rowIndex, 4).setValue(webhookUrl);
    const propName = String(found.api_key_prop || (appId + '_API_KEY')).trim();
    appSheet.getRange(found._rowIndex, 5).setValue(propName);

    if (apiKeyVal) {
      PropertiesService.getScriptProperties().setProperty(propName, apiKeyVal);
    }

    invalidateCoreCache();
    writeCoreAudit(actor, 'CONFIG_APP_CONN', appId, webhookUrl);

    // Tự động kiểm tra kết nối (HEALTH_CHECK) ngay sau khi lưu cấu hình
    const checkRes = testAppConnection(appId);
    return {
      ok: true,
      connected: checkRes.ok,
      message: checkRes.ok
        ? 'Đã lưu cấu hình & kết nối thành công tới ' + appId + ' (' + checkRes.latency_ms + 'ms)!'
        : 'Đã lưu cấu hình nhưng kiểm tra kết nối ' + appId + ' thất bại: ' + checkRes.message,
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * 5B. Ghi trạng thái kết nối (CONNECTED / FAILED / NOT_CONFIGURED) vào Core_App_Registry (cột 7, 8, 9)
 */
function updateAppConnStatus_(appId, connStatus, noteText) {
  const appSheet = getCoreSheetStrict(CORE_TABS.APP_REGISTRY);
  if (appSheet.getLastColumn() < 9) {
    appSheet.getRange(1, 7, 1, 3)
      .setValues([['conn_status', 'last_checked_at', 'last_error']])
      .setFontWeight('bold').setBackground('#0B2545').setFontColor('#FFFFFF');
  }
  const apps = readSheetObjects(CORE_TABS.APP_REGISTRY);
  const found = apps.find(a => String(a.app_id || '').trim().toUpperCase() === String(appId).trim().toUpperCase());
  if (!found) return;
  appSheet.getRange(found._rowIndex, 7, 1, 3).setValues([[
    String(connStatus),
    fmtDateTime(new Date()),
    String(noteText || '').slice(0, 220),
  ]]);
  invalidateCoreCache();
}

/**
 * 5C. Kiểm tra kết nối trực tiếp (HEALTH_CHECK) tới ứng dụng vệ tinh
 */
function testAppConnection(appId) {
  const cleanAppId = String(appId || '').trim().toUpperCase();
  const apps = readSheetObjects(CORE_TABS.APP_REGISTRY);
  const app = apps.find(a => String(a.app_id || '').trim().toUpperCase() === cleanAppId);
  if (!app) return { ok: false, message: 'Không tìm thấy ứng dụng ' + cleanAppId };

  const targetUrl = String(app.sync_webhook_url || '').trim();
  if (!targetUrl) {
    updateAppConnStatus_(cleanAppId, 'NOT_CONFIGURED', 'Chưa nhập Web App URL');
    return { ok: false, conn_status: 'NOT_CONFIGURED', message: 'Chưa cấu hình URL cho ' + cleanAppId };
  }

  const propName = String(app.api_key_prop || (cleanAppId + '_API_KEY')).trim();
  const apiKey = PropertiesService.getScriptProperties().getProperty(propName) || '';
  const t0 = new Date().getTime();

  try {
    const resp = UrlFetchApp.fetch(targetUrl, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ api_key: apiKey, action: 'HEALTH_CHECK' }),
      muteHttpExceptions: true,
    });
    const latency = new Date().getTime() - t0;
    const code = resp.getResponseCode();
    const text = resp.getContentText();
    let parsed = {};
    try { parsed = JSON.parse(text); } catch (e) {}

    if (code >= 200 && code < 300 && parsed.status === 'ok') {
      const note = 'OK (' + latency + 'ms)';
      updateAppConnStatus_(cleanAppId, 'CONNECTED', note);
      return { ok: true, conn_status: 'CONNECTED', latency_ms: latency, message: 'Kết nối thành công tới ' + cleanAppId + ' (' + latency + 'ms)!' };
    }

    const errMsg = 'HTTP ' + code + ': ' + (parsed.message || text.slice(0, 120));
    updateAppConnStatus_(cleanAppId, 'FAILED', errMsg);
    return { ok: false, conn_status: 'FAILED', message: errMsg };
  } catch (e) {
    const errMsg = e.toString().slice(0, 150);
    updateAppConnStatus_(cleanAppId, 'FAILED', errMsg);
    return { ok: false, conn_status: 'FAILED', message: errMsg };
  }
}

/**
 * 6. Kiểm tra kết nối (HEALTH_CHECK) & Đồng bộ toàn bộ Phòng ban + Nhân sự sang App đích (VD: BLUEDOC)
 */
function fullSyncToApp(appId) {
  const actor = getCoreActor_();
  const cleanAppId = String(appId || 'BLUEDOC').trim().toUpperCase();
  // Đọc dữ liệu tươi trực tiếp từ Sheets (không dùng cache cũ) để đảm bảo đủ 100% nhân sự mới nhất
  const allApps = readSheetObjects(CORE_TABS.APP_REGISTRY);
  const allDepts = readSheetObjects(CORE_TABS.DEPARTMENTS);
  const allEmps = readSheetObjects(CORE_TABS.EMPLOYEES);
  const allMems = readSheetObjects(CORE_TABS.MEMBERSHIPS);
  const allPerms = readSheetObjects(CORE_TABS.APP_PERMISSIONS);

  const app = allApps.find(a => String(a.app_id || '').trim().toUpperCase() === cleanAppId);
  if (!app) return { ok: false, message: 'Không tìm thấy ứng dụng ' + cleanAppId };

  const targetUrl = String(app.sync_webhook_url || '').trim();
  if (!targetUrl) {
    return { ok: false, message: 'Chưa cấu hình Web App URL cho ' + cleanAppId + '! Hãy bấm "⚙️ Cấu hình kết nối" trước.' };
  }

  const propName = String(app.api_key_prop || (cleanAppId + '_API_KEY')).trim();
  const apiKey = PropertiesService.getScriptProperties().getProperty(propName) || '';
  if (!apiKey) {
    return { ok: false, message: 'Chưa lưu API_SECRET_KEY (' + propName + ') cho ' + cleanAppId + '! Hãy bấm "⚙️ Cấu hình kết nối".' };
  }

  // Chuẩn bị toàn bộ Phòng ban + Nhân sự được cấp quyền trên cleanAppId
  const departments = allDepts.map(d => ({
    dept_id: String(d.dept_id),
    dept_name: String(d.dept_name),
    dept_type: String(d.dept_type || 'DEPARTMENT'),
    head_employee_id: String(d.head_employee_id || ''),
    status: String(d.status || 'ACTIVE'),
  }));

  const users = [];
  allEmps.forEach(emp => {
    const empId = String(emp.employee_id || '').trim();
    const perm = allPerms.find(p =>
      String(p.employee_id || '').trim() === empId &&
      String(p.app_id || '').trim().toUpperCase() === cleanAppId
    );
    if (!perm) return;
    const deptIds = ['GRP_ALL'].concat(
      allMems.filter(m => String(m.employee_id || '').trim() === empId).map(m => String(m.dept_id || '').trim())
    );
    let opts = {};
    try { opts = JSON.parse(String(perm.app_options_json || '{}')); } catch (e) {}
    const isActive = String(emp.status || '').trim().toUpperCase() === 'ACTIVE' &&
                     String(perm.status || '').trim().toUpperCase() === 'ACTIVE';

    users.push({
      employee_id: empId,
      email: String(emp.email || '').trim().toLowerCase(),
      full_name: String(emp.full_name || ''),
      title: String(emp.title || ''),
      app_role: String(perm.app_role || 'STAFF').trim().toUpperCase(),
      dept_ids: deptIds,
      app_options: opts,
      status: isActive ? 'ACTIVE' : 'INACTIVE',
    });
  });

  if (users.length === 0) {
    return {
      ok: false,
      message: 'Không có nhân sự nào được cấp quyền ' + cleanAppId + ' trong Core_App_Permissions! Hãy cấp quyền BLUEDOC cho ít nhất 1 nhân sự trước khi đồng bộ.',
    };
  }

  try {
    const resp = UrlFetchApp.fetch(targetUrl, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({
        api_key: apiKey,
        action: 'CORE_FULL_SYNC',
        data: { departments: departments, users: users },
      }),
      muteHttpExceptions: true,
    });
    const code = resp.getResponseCode();
    const text = resp.getContentText();
    let parsed = {};
    try { parsed = JSON.parse(text); } catch (e) {}

    if (code >= 200 && code < 300 && parsed.status === 'ok') {
      // Lưu ngược personal_sheet_url trả về từ BlueDocument vào Core_App_Permissions để Admin xem & copy trực tiếp!
      if (parsed.personal_sheets && typeof parsed.personal_sheets === 'object') {
        const empEmailById = {};
        allEmps.forEach(e => { empEmailById[String(e.employee_id).trim()] = String(e.email || '').trim().toLowerCase(); });
        const permSheet = getCoreSheetStrict(CORE_TABS.APP_PERMISSIONS);
        allPerms.forEach(p => {
          if (String(p.app_id || '').trim().toUpperCase() !== cleanAppId) return;
          const em = empEmailById[String(p.employee_id).trim()];
          const url = em ? parsed.personal_sheets[em] : '';
          if (url) {
            let opts = {};
            try { opts = JSON.parse(String(p.app_options_json || '{}')); } catch (e) {}
            if (opts.personal_sheet_url !== url) {
              opts.personal_sheet_url = url;
              permSheet.getRange(p._rowIndex, 5).setValue(JSON.stringify(opts));
            }
          }
        });
        invalidateCoreCache();
      }

      const note = 'Sync OK: ' + parsed.synced_groups + ' nhóm, ' + parsed.synced_users + ' NV';
      updateAppConnStatus_(cleanAppId, 'CONNECTED', note);
      writeCoreAudit(actor, 'FULL_SYNC_APP', cleanAppId, note);
      return {
        ok: true,
        message: 'Đồng bộ thành công sang ' + cleanAppId + ': ' + parsed.synced_groups + ' phòng ban & ' + parsed.synced_users + ' nhân sự! Hãy F5 lại trang BlueDocument.',
      };
    }
    const errMsg = 'HTTP ' + code + ': ' + (parsed.message || text.slice(0, 150));
    updateAppConnStatus_(cleanAppId, 'FAILED', errMsg);
    return {
      ok: false,
      message: 'Lỗi kết nối ' + cleanAppId + ' (' + errMsg + ')',
    };
  } catch (e) {
    updateAppConnStatus_(cleanAppId, 'FAILED', e.toString().slice(0, 150));
    return { ok: false, message: 'Không gọi được tới ' + cleanAppId + ': ' + e.toString() };
  }
}
