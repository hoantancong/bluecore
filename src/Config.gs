/**
 * Config.gs — Cấu hình trung tâm & Unified Cache cho BlueCore (SSOT)
 */

const CORE_TABS = {
  DEPARTMENTS: 'Core_Departments',
  ROLES: 'Core_Roles',
  JOB_TITLES: 'Core_Job_Titles',
  EMPLOYEES: 'Core_Employees',
  MEMBERSHIPS: 'Core_Memberships',
  APP_REGISTRY: 'Core_App_Registry',
  APP_PERMISSIONS: 'Core_App_Permissions',
  EVENT_OUTBOX: 'Core_Event_Outbox',
  AUDIT_LOGS: 'Core_Audit_Logs',
};

const CORE_CACHE_KEY = 'BLUECORE_BUNDLE_V1';
const CORE_CACHE_TTL = 300; // 5 phút

let _coreSsMemo = null;
let _coreBundleMemo = null;

function getCoreConfig() {
  const props = PropertiesService.getScriptProperties();
  return {
    dbSheetId: props.getProperty('DB_SHEET_ID') || '',
    apiSecretKey: props.getProperty('API_SECRET_KEY') || '',
    n8nBusWebhookUrl: props.getProperty('N8N_BUS_WEBHOOK_URL') || '',
    enableGoogleGroupSync: (props.getProperty('ENABLE_GOOGLE_GROUP_SYNC') || 'false').toLowerCase() === 'true',
    adminEmails: String(props.getProperty('BLUECORE_ADMIN_EMAILS') || '')
      .split(',')
      .map(e => e.trim().toLowerCase())
      .filter(Boolean),
    demoMode: (props.getProperty('DEMO_MODE') || 'true').toLowerCase() === 'true',
  };
}

function getCoreSpreadsheet() {
  if (_coreSsMemo) return _coreSsMemo;
  const cfg = getCoreConfig();
  _coreSsMemo = cfg.dbSheetId ? SpreadsheetApp.openById(cfg.dbSheetId) : SpreadsheetApp.getActiveSpreadsheet();
  return _coreSsMemo;
}

function getCoreSheetStrict(name) {
  const sheet = getCoreSpreadsheet().getSheetByName(name);
  if (!sheet) {
    throw new Error('Không tìm thấy tab "' + name + '". Hãy chạy setupBlueCoreDatabase() trước.');
  }
  return sheet;
}

function readSheetObjects(tabName) {
  const sheet = getCoreSheetStrict(tabName);
  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  const headers = values[0].map(h => String(h).trim());
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row.every(c => c === '' || c === null)) continue;
    const obj = { _rowIndex: i + 1 };
    for (let j = 0; j < headers.length; j++) {
      obj[headers[j]] = row[j];
    }
    rows.push(obj);
  }
  return rows;
}

function getCoreBundle() {
  if (_coreBundleMemo) return _coreBundleMemo;
  const cache = CacheService.getScriptCache();
  const raw = cache.get(CORE_CACHE_KEY);
  if (raw) {
    try {
      _coreBundleMemo = JSON.parse(raw);
      return _coreBundleMemo;
    } catch (e) {}
  }

  const bundle = {
    departments: readSheetObjects(CORE_TABS.DEPARTMENTS),
    roles: readRolesSafe_(),
    jobTitles: readJobTitlesSafe_(),
    employees: readSheetObjects(CORE_TABS.EMPLOYEES),
    memberships: readSheetObjects(CORE_TABS.MEMBERSHIPS),
    apps: readSheetObjects(CORE_TABS.APP_REGISTRY),
    permissions: readSheetObjects(CORE_TABS.APP_PERMISSIONS),
  };

  try {
    const str = JSON.stringify(bundle);
    if (str.length < 95000) cache.put(CORE_CACHE_KEY, str, CORE_CACHE_TTL);
  } catch (e) {}

  _coreBundleMemo = bundle;
  return bundle;
}

function readRolesSafe_() {
  const ss = getCoreSpreadsheet();
  let sheet = ss.getSheetByName(CORE_TABS.ROLES);
  if (!sheet) {
    sheet = ss.insertSheet(CORE_TABS.ROLES);
    const defaults = [
      ['STAFF', 'Nhân viên (Staff)', 'Chỉ xem & tra cứu tài liệu trong phạm vi được cấp quyền', 'ACTIVE'],
      ['LEAD', 'Trưởng phòng / Dự án (Lead)', 'Quản lý tài liệu nội bộ & ghim Onboarding cho nhóm mình', 'ACTIVE'],
      ['EDITOR', 'Biên tập / Hành chính (Editor)', 'Xuất bản, cập nhật quy trình chung & quản trị nội dung', 'ACTIVE'],
      ['ADMIN', 'Quản trị hệ thống (Admin)', 'Toàn quyền cấu hình hệ thống, phân quyền & kiểm toán', 'ACTIVE'],
    ];
    sheet.appendRow(['role_code', 'role_name', 'description', 'status']);
    sheet.getRange(2, 1, defaults.length, 4).setValues(defaults);
    sheet.getRange(1, 1, 1, 4).setFontWeight('bold').setBackground('#0B2545').setFontColor('#FFFFFF');
    sheet.setFrozenRows(1);
  }
  return readSheetObjects(CORE_TABS.ROLES);
}

function readJobTitlesSafe_() {
  const ss = getCoreSpreadsheet();
  let sheet = ss.getSheetByName(CORE_TABS.JOB_TITLES);
  if (!sheet) {
    // Tự tương thích ngược nếu DB cũ chưa có tab Core_Job_Titles -> tự khởi tạo mặc định!
    sheet = ss.insertSheet(CORE_TABS.JOB_TITLES);
    const defaults = [
      ['JT-001', 'Cán bộ địa bàn', 'Staff', 'ACTIVE'],
      ['JT-002', 'Trưởng dự án', 'Manager', 'ACTIVE'],
      ['JT-003', 'Trưởng phòng', 'Manager', 'ACTIVE'],
      ['JT-004', 'Chuyên viên Nhân sự (HR)', 'Specialist', 'ACTIVE'],
      ['JT-005', 'Cán bộ Hành chính Tổng hợp', 'Specialist', 'ACTIVE'],
      ['JT-006', 'Digital Transformation Lead', 'Lead', 'ACTIVE'],
      ['JT-007', 'Kế toán / Tài chính', 'Specialist', 'ACTIVE'],
      ['JT-008', 'Chuyên viên Truyền thông & Gây quỹ', 'Specialist', 'ACTIVE'],
      ['JT-009', 'Chuyên viên Giám sát & Đánh giá (MERL)', 'Specialist', 'ACTIVE'],
      ['JT-010', 'Chuyên viên Tâm lý / Công tác Xã hội', 'Specialist', 'ACTIVE'],
    ];
    sheet.appendRow(['title_id', 'title_name', 'level', 'status']);
    sheet.getRange(2, 1, defaults.length, 4).setValues(defaults);
    sheet.getRange(1, 1, 1, 4).setFontWeight('bold').setBackground('#0B2545').setFontColor('#FFFFFF');
    sheet.setFrozenRows(1);
  }
  return readSheetObjects(CORE_TABS.JOB_TITLES);
}

function invalidateCoreCache() {
  _coreBundleMemo = null;
  CacheService.getScriptCache().remove(CORE_CACHE_KEY);
}

function normalizeVi(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fmtDateTime(d) {
  return Utilities.formatDate(d || new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd HH:mm:ss');
}

function fmtDate(d) {
  return Utilities.formatDate(d || new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd');
}

function genId(prefix) {
  const ts = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyyMMddHHmmss');
  const rnd = Math.floor(100 + Math.random() * 900);
  return prefix + '-' + ts + '-' + rnd;
}

function asBool(val) {
  if (typeof val === 'boolean') return val;
  return String(val || '').trim().toUpperCase() === 'TRUE';
}

function writeCoreAudit(actorEmail, action, target, detail) {
  try {
    const sheet = getCoreSheetStrict(CORE_TABS.AUDIT_LOGS);
    sheet.appendRow([fmtDateTime(new Date()), String(actorEmail || 'system'), String(action), String(target || ''), String(detail || '').slice(0, 300)]);
  } catch (e) {}
}
