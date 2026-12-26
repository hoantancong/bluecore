/**
 * Config.gs — Cấu hình trung tâm & Unified Cache cho BlueCore (SSOT)
 */

const CORE_TABS = {
  DEPARTMENTS: 'Core_Departments',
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
