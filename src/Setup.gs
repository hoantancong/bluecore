/**
 * Setup.gs — Khởi tạo 1-click 7 tab chuẩn của BlueCore + Khóa Dropdown/Checkbox + Dữ liệu mẫu
 */

const CORE_VAL_ROWS = 500;

const CORE_LISTS = {
  DEPT_TYPES: ['ORG', 'DEPARTMENT', 'PROJECT'],
  EMP_STATUS: ['ACTIVE', 'ON_LEAVE', 'INACTIVE'],
  ACTIVE_STATUS: ['ACTIVE', 'ARCHIVED', 'INACTIVE'],
  APP_ROLES: ['STAFF', 'LEAD', 'EDITOR', 'ADMIN'],
  PERM_STATUS: ['ACTIVE', 'REVOKED'],
  EVENT_TYPES: ['DEPT_SYNC', 'USER_UPSERT', 'USER_OFFBOARDED', 'GOOGLE_GROUP_SYNC', 'APP_REGISTERED'],
  DELIVERY_STATUS: ['PENDING', 'SENT_TO_BUS', 'SENT_DIRECT', 'FAILED'],
};

function setupBlueCoreDatabase() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new Error('Hãy mở script từ Google Sheets (Extensions -> Apps Script) trước khi chạy.');

  const props = PropertiesService.getScriptProperties();
  props.setProperty('DB_SHEET_ID', ss.getId());
  if (!props.getProperty('API_SECRET_KEY')) {
    props.setProperty('API_SECRET_KEY', 'bluecore-secret-' + Utilities.getUuid().slice(0, 12));
  }
  if (!props.getProperty('DEMO_MODE')) {
    props.setProperty('DEMO_MODE', 'true');
  }
  if (!props.getProperty('ENABLE_GOOGLE_GROUP_SYNC')) {
    props.setProperty('ENABLE_GOOGLE_GROUP_SYNC', 'false'); // Đổi thành 'true' khi chạy trên Google Workspace đã bật Admin SDK
  }
  if (!props.getProperty('BLUECORE_ADMIN_EMAILS')) {
    const ownerEmail = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
    props.setProperty('BLUECORE_ADMIN_EMAILS', ownerEmail || 'minh.it@demo.org');
  }

  const today = fmtDate(new Date());
  const now = fmtDateTime(new Date());

  // 1. Core_Departments (Toàn tổ chức + 10 Phòng ban & Dự án, kèm google_group_email)
  seedCoreSheet_(ss, CORE_TABS.DEPARTMENTS,
    ['dept_id', 'dept_name', 'dept_type', 'parent_dept_id', 'head_employee_id', 'status', 'google_group_email'],
    [
      ['GRP_ALL', 'Toàn tổ chức', 'ORG', '', 'EMP-006', 'ACTIVE', 'all-staff@org.org'],
      ['GRP_PRJ_NAM', 'Dự án Bảo vệ Trẻ em A (Anh Nam)', 'PROJECT', 'GRP_ALL', 'EMP-002', 'ACTIVE', 'prj-a@org.org'],
      ['GRP_HR', 'Phòng Nhân sự (Chị Hà)', 'DEPARTMENT', 'GRP_ALL', 'EMP-003', 'ACTIVE', 'hr@org.org'],
      ['GRP_DEPT_DUC', 'Phòng Kiểm soát & Pháp chế (Anh Đức)', 'DEPARTMENT', 'GRP_ALL', 'EMP-004', 'ACTIVE', 'dept-duc@org.org'],
      ['GRP_ADMIN', 'Phòng Hành chính Tổng hợp (Chị Lan)', 'DEPARTMENT', 'GRP_ALL', 'EMP-005', 'ACTIVE', 'admin@org.org'],
      ['GRP_FIN', 'Phòng Tài chính & Kế toán', 'DEPARTMENT', 'GRP_ALL', 'EMP-007', 'ACTIVE', 'fin@org.org'],
      ['GRP_COMMS', 'Phòng Truyền thông & Gây quỹ', 'DEPARTMENT', 'GRP_ALL', 'EMP-008', 'ACTIVE', 'comms@org.org'],
      ['GRP_MERL', 'Phòng Giám sát & Đánh giá (MERL)', 'DEPARTMENT', 'GRP_ALL', 'EMP-009', 'ACTIVE', 'merl@org.org'],
      ['GRP_IT', 'Tổ Chuyển đổi số & CNTT', 'DEPARTMENT', 'GRP_ALL', 'EMP-006', 'ACTIVE', 'it@org.org'],
      ['GRP_SOCIAL', 'Phòng Công tác Xã hội & Cứu hộ', 'DEPARTMENT', 'GRP_ALL', 'EMP-010', 'ACTIVE', 'social@org.org'],
      ['GRP_EDU', 'Chương trình Giáo dục & Hướng nghiệp', 'PROJECT', 'GRP_ALL', 'EMP-011', 'ACTIVE', 'edu@org.org'],
    ]
  );

  // 1A. Core_Roles (Danh mục Chức vụ / Vai trò chuẩn trong Master Settings)
  seedCoreSheet_(ss, CORE_TABS.ROLES,
    ['role_code', 'role_name', 'description', 'status'],
    [
      ['STAFF', 'Nhân viên (Staff)', 'Chỉ xem & tra cứu tài liệu trong phạm vi được cấp quyền', 'ACTIVE'],
      ['LEAD', 'Trưởng phòng / Dự án (Lead)', 'Quản lý tài liệu nội bộ & ghim Onboarding cho nhóm mình', 'ACTIVE'],
      ['EDITOR', 'Biên tập / Hành chính (Editor)', 'Xuất bản, cập nhật quy trình chung & quản trị nội dung', 'ACTIVE'],
      ['ADMIN', 'Quản trị hệ thống (Admin)', 'Toàn quyền cấu hình hệ thống, phân quyền & kiểm toán', 'ACTIVE'],
    ]
  );

  // 1B. Core_Job_Titles (Danh mục Chức danh chuẩn trong Master Settings)
  seedCoreSheet_(ss, CORE_TABS.JOB_TITLES,
    ['title_id', 'title_name', 'level', 'status'],
    [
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
    ]
  );

  // 2. Core_Employees (tách biệt rõ title = Chức danh và org_role = Chức vụ ở cột 8)
  seedCoreSheet_(ss, CORE_TABS.EMPLOYEES,
    ['employee_id', 'email', 'full_name', 'title', 'status', 'joined_date', 'left_date', 'org_role'],
    [
      ['EMP-001', 'mai@demo.org', 'Chị Mai (Nhân viên mới)', 'Cán bộ địa bàn', 'ACTIVE', '2026-11-01', '', 'STAFF'],
      ['EMP-002', 'nam@demo.org', 'Anh Nam (Trưởng dự án)', 'Trưởng dự án', 'ACTIVE', '2023-03-15', '', 'LEAD'],
      ['EMP-003', 'ha@demo.org', 'Chị Hà (Nhân sự)', 'Chuyên viên Nhân sự (HR)', 'ACTIVE', '2022-05-01', '', 'EDITOR'],
      ['EMP-004', 'duc@demo.org', 'Anh Đức (Trưởng phòng)', 'Trưởng phòng', 'ACTIVE', '2021-01-10', '', 'LEAD'],
      ['EMP-005', 'lan@demo.org', 'Chị Lan (Hành chính)', 'Cán bộ Hành chính Tổng hợp', 'ACTIVE', '2020-08-20', '', 'EDITOR'],
      ['EMP-006', 'minh.it@demo.org', 'Anh Minh (Chuyển đổi số)', 'Digital Transformation Lead', 'ACTIVE', '2022-01-05', '', 'ADMIN'],
      ['EMP-007', 'tuan.fin@demo.org', 'Anh Tuấn (Tài chính)', 'Trưởng phòng', 'ACTIVE', '2021-06-01', '', 'LEAD'],
      ['EMP-008', 'linh.comms@demo.org', 'Chị Linh (Truyền thông)', 'Trưởng phòng', 'ACTIVE', '2022-09-01', '', 'LEAD'],
      ['EMP-009', 'trang.merl@demo.org', 'Chị Trang (MERL)', 'Chuyên viên Giám sát & Đánh giá (MERL)', 'ACTIVE', '2023-01-10', '', 'LEAD'],
      ['EMP-010', 'hung.sw@demo.org', 'Anh Hùng (Công tác XH)', 'Trưởng phòng', 'ACTIVE', '2019-04-01', '', 'LEAD'],
      ['EMP-011', 'quang.edu@demo.org', 'Anh Quang (Giáo dục)', 'Trưởng dự án', 'ACTIVE', '2021-10-01', '', 'LEAD'],
      ['EMP-012', 'nghi.viec@demo.org', 'Cựu nhân viên (Đã nghỉ)', 'Cán bộ địa bàn', 'INACTIVE', '2022-01-01', '2026-10-01', 'STAFF'],
    ]
  );

  // 3. Core_Memberships (Quan hệ Nhiều-Nhiều: Nhân viên <-> Phòng ban/Dự án)
  seedCoreSheet_(ss, CORE_TABS.MEMBERSHIPS,
    ['membership_id', 'employee_id', 'dept_id', 'is_head'],
    [
      ['MEM-001', 'EMP-001', 'GRP_PRJ_NAM', false],
      ['MEM-002', 'EMP-002', 'GRP_PRJ_NAM', true],
      ['MEM-003', 'EMP-003', 'GRP_HR', true],
      ['MEM-004', 'EMP-004', 'GRP_DEPT_DUC', true],
      ['MEM-005', 'EMP-005', 'GRP_ADMIN', true],
      ['MEM-006', 'EMP-006', 'GRP_IT', true],
      ['MEM-007', 'EMP-006', 'GRP_MERL', false],
      ['MEM-008', 'EMP-007', 'GRP_FIN', true],
      ['MEM-009', 'EMP-008', 'GRP_COMMS', true],
      ['MEM-010', 'EMP-009', 'GRP_MERL', true],
      ['MEM-011', 'EMP-010', 'GRP_SOCIAL', true],
      ['MEM-012', 'EMP-011', 'GRP_EDU', true],
    ]
  );

  // 4. Core_App_Registry (Sổ đăng ký các ứng dụng trong hệ sinh thái — Plug-in Architecture)
  seedCoreSheet_(ss, CORE_TABS.APP_REGISTRY,
    ['app_id', 'app_name', 'description', 'sync_webhook_url', 'api_key_prop', 'status'],
    [
      ['BLUEDOC', 'BlueDocument', 'Kho Quy trình, Chính sách & Tri thức Nội bộ (Module #1)', '', 'BLUEDOC_API_KEY', 'ACTIVE'],
      ['BLUECARE', 'BlueCare', 'Hệ thống quản lý người thụ hưởng & bảo vệ trẻ em (PII nhạy cảm - Phase 2)', '', 'BLUECARE_API_KEY', 'ACTIVE'],
      ['BLUECONNECT', 'BlueConnect', 'Hệ thống quản lý nhà tài trợ & gây quỹ (Phase 2)', '', 'BLUECONNECT_API_KEY', 'ACTIVE'],
      ['GOOGLE_GROUPS', 'Google Workspace Groups', 'Đồng bộ tự động thành viên Google Groups (Drive/Mail Layer 2)', '', '', 'ACTIVE'],
    ]
  );

  // 5. Core_App_Permissions (Phân quyền chi tiết theo từng ứng dụng)
  seedCoreSheet_(ss, CORE_TABS.APP_PERMISSIONS,
    ['perm_id', 'employee_id', 'app_id', 'app_role', 'app_options_json', 'status'],
    [
      ['PRM-001', 'EMP-001', 'BLUEDOC', 'STAFF', '{"need_sheet_view":true}', 'ACTIVE'],
      ['PRM-002', 'EMP-001', 'BLUECARE', 'STAFF', '{}', 'ACTIVE'],
      ['PRM-003', 'EMP-002', 'BLUEDOC', 'LEAD', '{"need_sheet_view":true}', 'ACTIVE'],
      ['PRM-004', 'EMP-002', 'BLUECARE', 'LEAD', '{}', 'ACTIVE'],
      ['PRM-005', 'EMP-003', 'BLUEDOC', 'EDITOR', '{"need_sheet_view":true}', 'ACTIVE'],
      ['PRM-006', 'EMP-004', 'BLUEDOC', 'LEAD', '{"need_sheet_view":true}', 'ACTIVE'],
      ['PRM-007', 'EMP-005', 'BLUEDOC', 'EDITOR', '{"need_sheet_view":true}', 'ACTIVE'],
      ['PRM-008', 'EMP-006', 'BLUEDOC', 'ADMIN', '{}', 'ACTIVE'],
      ['PRM-009', 'EMP-006', 'BLUECARE', 'ADMIN', '{}', 'ACTIVE'],
      ['PRM-010', 'EMP-006', 'BLUECONNECT', 'ADMIN', '{}', 'ACTIVE'],
      ['PRM-011', 'EMP-007', 'BLUEDOC', 'LEAD', '{}', 'ACTIVE'],
      ['PRM-012', 'EMP-008', 'BLUEDOC', 'LEAD', '{}', 'ACTIVE'],
      ['PRM-013', 'EMP-008', 'BLUECONNECT', 'LEAD', '{}', 'ACTIVE'],
      ['PRM-014', 'EMP-009', 'BLUEDOC', 'LEAD', '{}', 'ACTIVE'],
      ['PRM-015', 'EMP-010', 'BLUEDOC', 'LEAD', '{}', 'ACTIVE'],
      ['PRM-016', 'EMP-010', 'BLUECARE', 'LEAD', '{}', 'ACTIVE'],
      ['PRM-017', 'EMP-011', 'BLUEDOC', 'LEAD', '{}', 'ACTIVE'],
      ['PRM-018', 'EMP-012', 'BLUEDOC', 'STAFF', '{}', 'REVOKED'],
    ]
  );

  // 6. Core_Event_Outbox & Core_Audit_Logs
  seedCoreSheet_(ss, CORE_TABS.EVENT_OUTBOX,
    ['event_id', 'created_at', 'event_type', 'target_app_id', 'payload_json', 'delivery_status', 'retry_count'],
    []
  );

  seedCoreSheet_(ss, CORE_TABS.AUDIT_LOGS,
    ['timestamp', 'actor_email', 'action', 'target', 'detail'],
    [[now, 'system', 'SETUP_BLUECORE', 'ALL', 'Khởi tạo thành công 7 tab chuẩn BlueCore & 3 ứng dụng hệ sinh thái']]
  );

  applyCoreValidations_(ss);
  invalidateCoreCache();

  Logger.log('=== KHỞI TẠO BLUECORE THÀNH CÔNG ===');
  Logger.log('DB_SHEET_ID: ' + ss.getId());
  Logger.log('API_SECRET_KEY: ' + props.getProperty('API_SECRET_KEY'));
}

function applyCoreValidations_(ss) {
  const listRule = function (vals) {
    return SpreadsheetApp.newDataValidation().requireValueInList(vals, true).setAllowInvalid(false).build();
  };
  const cbRule = SpreadsheetApp.newDataValidation().requireCheckbox().build();

  const deptSheet = ss.getSheetByName(CORE_TABS.DEPARTMENTS);
  deptSheet.getRange(2, 3, CORE_VAL_ROWS, 1).setDataValidation(listRule(CORE_LISTS.DEPT_TYPES));
  deptSheet.getRange(2, 6, CORE_VAL_ROWS, 1).setDataValidation(listRule(CORE_LISTS.ACTIVE_STATUS));

  const roleSheet = ss.getSheetByName(CORE_TABS.ROLES);
  if (roleSheet) {
    roleSheet.getRange(2, 4, CORE_VAL_ROWS, 1).setDataValidation(listRule(['ACTIVE', 'ARCHIVED']));
  }

  const jtSheet = ss.getSheetByName(CORE_TABS.JOB_TITLES);
  if (jtSheet) {
    jtSheet.getRange(2, 4, CORE_VAL_ROWS, 1).setDataValidation(listRule(['ACTIVE', 'ARCHIVED']));
  }

  const empSheet = ss.getSheetByName(CORE_TABS.EMPLOYEES);
  empSheet.getRange(2, 5, CORE_VAL_ROWS, 1).setDataValidation(listRule(CORE_LISTS.EMP_STATUS));

  const memSheet = ss.getSheetByName(CORE_TABS.MEMBERSHIPS);
  memSheet.getRange(2, 4, CORE_VAL_ROWS, 1).setDataValidation(cbRule);

  const appSheet = ss.getSheetByName(CORE_TABS.APP_REGISTRY);
  appSheet.getRange(2, 6, CORE_VAL_ROWS, 1).setDataValidation(listRule(CORE_LISTS.ACTIVE_STATUS));

  const permSheet = ss.getSheetByName(CORE_TABS.APP_PERMISSIONS);
  const appIdRule = SpreadsheetApp.newDataValidation()
    .requireValueInRange(appSheet.getRange('A2:A50'), true)
    .setAllowInvalid(false).build();
  permSheet.getRange(2, 3, CORE_VAL_ROWS, 1).setDataValidation(appIdRule);
  permSheet.getRange(2, 4, CORE_VAL_ROWS, 1).setDataValidation(listRule(CORE_LISTS.APP_ROLES));
  permSheet.getRange(2, 6, CORE_VAL_ROWS, 1).setDataValidation(listRule(CORE_LISTS.PERM_STATUS));

  const outboxSheet = ss.getSheetByName(CORE_TABS.EVENT_OUTBOX);
  outboxSheet.getRange(2, 3, CORE_VAL_ROWS, 1).setDataValidation(listRule(CORE_LISTS.EVENT_TYPES));
  outboxSheet.getRange(2, 6, CORE_VAL_ROWS, 1).setDataValidation(listRule(CORE_LISTS.DELIVERY_STATUS));
}

function seedCoreSheet_(ss, name, headers, rows) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  } else {
    sheet.getRange(1, 1, sheet.getMaxRows(), sheet.getMaxColumns()).clearDataValidations();
    sheet.clear();
  }
  sheet.appendRow(headers);
  if (rows && rows.length) {
    sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  }
  sheet.getRange(1, 1, 1, headers.length)
    .setFontWeight('bold').setBackground('#0B2545').setFontColor('#FFFFFF');
  sheet.setFrozenRows(1);
}
