/**
 * ApiRouter.gs — Web App UI (doGet) & JSON REST API cho n8n / Các module vệ tinh (doPost)
 */

function doGet() {
  try {
    return HtmlService.createTemplateFromFile('Index')
      .evaluate()
      .setTitle('BlueCore — Quản trị Tổ chức & Phân quyền Đa Ứng dụng')
      .addMetaTag('viewport', 'width=device-width, initial-scale=1, maximum-scale=1')
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
  } catch (err) {
    sendP0CoreAlertEmail('DOGET_CRASH', 'Web App BlueCore bị lỗi không tải được trang', err.toString(), false);
    throw err;
  }
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

/**
 * JSON API cho n8n (Đối soát 2:00 sáng, kéo sự kiện Pending từ Outbox, cập nhật trạng thái giao sự kiện)
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const cfg = getCoreConfig();
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');

    if (!cfg.apiSecretKey || String(body.api_key || '') !== cfg.apiSecretKey) {
      writeCoreAudit('api_caller', 'API_UNAUTHORIZED', String(body.action || ''), 'Sai api_key');
      return coreJson_({ status: 'error', code: 401, message: 'Unauthorized' });
    }

    const action = String(body.action || '').trim().toUpperCase();

    if (action === 'HEALTH_CHECK') {
      try {
        const db = getCoreDb();
        const empSheet = db.getSheetByName(CORE_TABS.EMPLOYEES);
        if (!empSheet) throw new Error('Thiếu sheet ' + CORE_TABS.EMPLOYEES);
        return coreJson_({ status: 'ok', service: 'bluecore', db_ok: true, timestamp: fmtDateTime(new Date()) });
      } catch (dbErr) {
        sendP0CoreAlertEmail('DB_HEALTH_FAIL', 'BlueCore mất kết nối Database trong HEALTH_CHECK', dbErr.toString(), false);
        return coreJson_({ status: 'error', service: 'bluecore', db_ok: false, message: dbErr.toString(), timestamp: fmtDateTime(new Date()) });
      }
    }

    if (action === 'EXPORT_DEPARTMENTS') {
      const depts = readSheetObjects(CORE_TABS.DEPARTMENTS).map(d => ({
        dept_id: String(d.dept_id),
        dept_name: String(d.dept_name),
        dept_type: String(d.dept_type),
        head_employee_id: String(d.head_employee_id || ''),
        status: String(d.status),
      }));
      return coreJson_({ status: 'ok', count: depts.length, items: depts });
    }

    if (action === 'EXPORT_APP_USERS') {
      // n8n gọi để đối soát danh sách nhân sự cho 1 app cụ thể (VD: app_id = 'BLUEDOC' hoặc 'BLUECARE')
      const appId = String(body.app_id || '').trim().toUpperCase();
      const bundle = getCoreBundle();
      const items = bundle.employees.map(emp => {
        const empId = String(emp.employee_id);
        const deptIds = ['GRP_ALL'].concat(
          bundle.memberships.filter(m => String(m.employee_id) === empId).map(m => String(m.dept_id))
        );
        const perm = bundle.permissions.find(p => String(p.employee_id) === empId && String(p.app_id) === appId && String(p.status) === 'ACTIVE');
        return {
          employee_id: empId,
          email: String(emp.email),
          full_name: String(emp.full_name),
          title: String(emp.title || ''),
          status: (String(emp.status) === 'ACTIVE' && perm) ? 'ACTIVE' : 'INACTIVE',
          dept_ids: deptIds,
          app_role: perm ? String(perm.app_role) : 'NONE',
          app_options_json: perm ? String(perm.app_options_json || '{}') : '{}',
        };
      });
      return coreJson_({ status: 'ok', app_id: appId, count: items.length, items: items });
    }

    if (action === 'GET_PENDING_EVENTS') {
      const events = readSheetObjects(CORE_TABS.EVENT_OUTBOX)
        .filter(r => String(r.delivery_status) === 'PENDING' || String(r.delivery_status) === 'FAILED')
        .map(r => ({
          event_id: String(r.event_id),
          event_type: String(r.event_type),
          target_app_id: String(r.target_app_id),
          payload: JSON.parse(String(r.payload_json || '{}')),
        }));
      return coreJson_({ status: 'ok', count: events.length, items: events });
    }

    if (action === 'MARK_EVENT_DELIVERED') {
      const eventId = String(body.event_id || '').trim();
      const newStatus = String(body.delivery_status || 'SENT_TO_BUS').trim().toUpperCase();
      const sheet = getCoreSheetStrict(CORE_TABS.EVENT_OUTBOX);
      const rows = readSheetObjects(CORE_TABS.EVENT_OUTBOX);
      const found = rows.find(r => String(r.event_id) === eventId);
      if (!found) return coreJson_({ status: 'error', message: 'Event not found' });
      sheet.getRange(found._rowIndex, 6).setValue(newStatus);
      return coreJson_({ status: 'ok', event_id: eventId, delivery_status: newStatus });
    }

    return coreJson_({ status: 'error', message: 'Unsupported action: ' + action });
  } catch (err) {
    sendP0CoreAlertEmail(
      'DOPOST_CRASH',
      'Lỗi nghiêm trọng API doPost trên BlueCore',
      'Lỗi: ' + err.toString() + '\nPayload snippet: ' + String((e && e.postData && e.postData.contents) || '').slice(0, 300),
      false
    );
    return coreJson_({ status: 'error', message: err.toString() });
  } finally {
    lock.releaseLock();
  }
}

function coreJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
