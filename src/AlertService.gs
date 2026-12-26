/**
 * AlertService.gs — Hệ thống Cảnh báo Email P0 Khẩn cấp & Giám sát toàn hệ sinh thái (BlueCore)
 *
 * CẤU HÌNH TRONG SCRIPT PROPERTIES:
 * - ALERT_EMAILS           : Danh sách email nhận cảnh báo, cách nhau bởi dấu phẩy (VD: it@bluedragon.org,admin@bluedragon.org)
 * - ALERT_COOLDOWN_MINUTES : (Tùy chọn, mặc định 15) Thời gian chống gửi trùng cùng 1 mã lỗi.
 *
 * CÁCH DÙNG:
 * 1. Chạy hàm testP0AlertEmail() 1 lần trong Apps Script Editor để cấp quyền gửi mail và kiểm tra hộp thư.
 * 2. Cài Time-driven Trigger chạy hàm runP0SystemHealthCheck() mỗi 15 phút:
 *    - Tự kiểm tra Database BlueCore.
 *    - Tự phát hiện sự kiện FAILED trong Core_Event_Outbox (đặc biệt là USER_OFFBOARDED).
 *    - Tự ping HEALTH_CHECK tới toàn bộ ứng dụng vệ tinh ACTIVE (VD: BlueDocument) để báo ngay nếu app bị sập!
 */

function sendP0CoreAlertEmail(alertKey, title, details, forceBypassCooldown) {
  try {
    const props = PropertiesService.getScriptProperties();
    const rawEmails = String(props.getProperty('ALERT_EMAILS') || '').trim();
    if (!rawEmails) {
      return { ok: false, skipped: true, reason: 'Chưa cấu hình ALERT_EMAILS trong Script Properties' };
    }

    const recipients = rawEmails
      .split(/[,;\s]+/)
      .map(e => e.trim())
      .filter(e => e.indexOf('@') > 0);
    if (recipients.length === 0) {
      return { ok: false, skipped: true, reason: 'ALERT_EMAILS không có địa chỉ email hợp lệ' };
    }

    const cooldownMin = Math.max(1, parseInt(props.getProperty('ALERT_COOLDOWN_MINUTES') || '15', 10) || 15);
    const cacheKey = 'CORE_P0_' + String(alertKey || 'GENERAL').replace(/[^A-Za-z0-9_]/g, '_').slice(0, 60);
    const cache = CacheService.getScriptCache();

    if (!forceBypassCooldown && cache.get(cacheKey)) {
      return { ok: true, skipped: true, reason: 'Đang trong thời gian chống spam (' + cooldownMin + ' phút)' };
    }

    const nowStr = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd HH:mm:ss');
    const subject = '[P0 KHẨN CẤP][BlueCore] ' + String(title || 'Sự cố hệ thống');
    const detailStr = typeof details === 'string' ? details : JSON.stringify(details || {}, null, 2);

    const plainBody = [
      'CẢNH BÁO SỰ CỐ NGHIÊM TRỌNG (MỨC P0) — HỆ THỐNG BLUECORE',
      '------------------------------------------------------------',
      'Thời gian : ' + nowStr + ' (GMT+7)',
      'Mã lỗi    : ' + String(alertKey || 'GENERAL'),
      'Tiêu đề   : ' + String(title || ''),
      '',
      'Chi tiết sự cố:',
      detailStr,
      '',
      'Hành động khuyến nghị:',
      '- Mở tab Hàng đợi sự kiện (Outbox) & Ứng dụng kết nối trên BlueCore để kiểm tra.',
      '- Nếu là lỗi đồng bộ USER_OFFBOARDED, cần xác minh ngay quyền truy cập của nhân sự trên ứng dụng vệ tinh.',
      '- Kiểm tra tab Executions trong Google Apps Script để xem log chi tiết.',
    ].join('\n');

    const htmlBody =
      '<div style="font-family:Arial,sans-serif;max-width:640px;border:2px solid #dc2626;border-radius:10px;overflow:hidden;">' +
        '<div style="background:#dc2626;color:#ffffff;padding:14px 18px;">' +
          '<div style="font-size:12px;letter-spacing:0.6px;opacity:0.9;">CẢNH BÁO MỨC P0 — KHẨN CẤP</div>' +
          '<div style="font-size:17px;font-weight:700;margin-top:4px;">🚨 [BlueCore] ' + escapeCoreAlertHtml_(title) + '</div>' +
        '</div>' +
        '<div style="padding:16px 18px;color:#1e293b;font-size:14px;line-height:1.5;">' +
          '<p style="margin:0 0 8px;"><strong>Thời gian:</strong> ' + escapeCoreAlertHtml_(nowStr) + ' (GMT+7)</p>' +
          '<p style="margin:0 0 12px;"><strong>Mã cảnh báo:</strong> <code>' + escapeCoreAlertHtml_(alertKey) + '</code></p>' +
          '<div style="background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:12px;font-family:Consolas,monospace;font-size:12.5px;white-space:pre-wrap;word-break:break-word;">' +
            escapeCoreAlertHtml_(detailStr) +
          '</div>' +
          '<p style="margin:14px 0 0;font-size:12.5px;color:#64748b;">' +
            'Email được gửi tự động bởi BlueCore Watchdog. Cooldown chống spam: ' + cooldownMin + ' phút/mã lỗi.' +
          '</p>' +
        '</div>' +
      '</div>';

    MailApp.sendEmail({
      to: recipients.join(','),
      subject: subject,
      body: plainBody,
      htmlBody: htmlBody,
    });

    cache.put(cacheKey, nowStr, cooldownMin * 60);
    try {
      writeCoreAudit('system_watchdog', 'P0_ALERT_SENT', alertKey, 'Gửi tới: ' + recipients.join(','));
    } catch (logErr) {}

    return { ok: true, sent_to: recipients };
  } catch (e) {
    Logger.log('sendP0CoreAlertEmail failed: ' + e.toString());
    return { ok: false, message: e.toString() };
  }
}

/**
 * Chạy thử trong Apps Script Editor để xác nhận quyền gửi mail & kiểm tra hộp thư.
 */
function testP0AlertEmail() {
  const res = sendP0CoreAlertEmail(
    'TEST_P0_BLUECORE',
    'Kiểm tra hệ thống cảnh báo P0 thành công',
    'Đây là email thử nghiệm từ BlueCore. Hệ thống sẽ tự động gửi cảnh báo khi phát hiện lỗi DB, lỗi đồng bộ Offboard, hoặc khi ứng dụng vệ tinh (như BlueDocument) ngừng hoạt động.',
    true
  );
  Logger.log(JSON.stringify(res));
  return res;
}

/**
 * Watchdog định kỳ (Gắn Time-driven Trigger mỗi 15 phút trong Apps Script của BlueCore):
 * 1. Kiểm tra Database BlueCore.
 * 2. Kiểm tra sự kiện FAILED trong Core_Event_Outbox.
 * 3. Ping HEALTH_CHECK tới tất cả ứng dụng vệ tinh đang ACTIVE (VD: BlueDocument).
 */
function runP0SystemHealthCheck() {
  const issues = [];
  const props = PropertiesService.getScriptProperties();

  // 1. Kiểm tra Database BlueCore
  try {
    const db = getCoreDb();
    const requiredTabs = [
      CORE_TABS.EMPLOYEES,
      CORE_TABS.DEPARTMENTS,
      CORE_TABS.PERMISSIONS,
      CORE_TABS.EVENT_OUTBOX,
    ];
    requiredTabs.forEach(tabName => {
      const sh = db.getSheetByName(tabName);
      if (!sh || sh.getLastRow() < 1) {
        issues.push('[DB] Thiếu hoặc trống hoàn toàn sheet: ' + tabName);
      }
    });
  } catch (e) {
    issues.push('[DB] Không thể mở Google Sheet BlueCore: ' + e.toString());
  }

  // 2. Kiểm tra sự kiện FAILED gần nhất trong Outbox
  try {
    const recentEvents = readSheetObjects(CORE_TABS.EVENT_OUTBOX).slice(-20);
    const failedEvents = recentEvents.filter(ev => String(ev.delivery_status).toUpperCase() === 'FAILED');
    if (failedEvents.length > 0) {
      const summary = failedEvents.map(ev => ev.event_id + ' (' + ev.event_type + ' -> ' + ev.target_app_id + ')').join(', ');
      issues.push('[OUTBOX] Có ' + failedEvents.length + ' sự kiện đồng bộ bị FAILED gần đây: ' + summary);
    }
  } catch (e) {
    issues.push('[OUTBOX] Lỗi đọc Core_Event_Outbox: ' + e.toString());
  }

  // 3. Ping HEALTH_CHECK các ứng dụng vệ tinh ACTIVE (VD: BlueDocument)
  try {
    const apps = readSheetObjects(CORE_TABS.APP_REGISTRY).filter(a =>
      String(a.status).toUpperCase() === 'ACTIVE' && String(a.sync_webhook_url || '').trim() !== ''
    );
    apps.forEach(app => {
      const appId = String(app.app_id);
      const url = String(app.sync_webhook_url).trim();
      const apiKey = app.api_key_prop ? String(props.getProperty(String(app.api_key_prop)) || '') : '';
      try {
        const resp = UrlFetchApp.fetch(url, {
          method: 'post',
          contentType: 'application/json',
          payload: JSON.stringify({ api_key: apiKey, action: 'HEALTH_CHECK' }),
          muteHttpExceptions: true,
        });
        const code = resp.getResponseCode();
        const text = resp.getContentText();
        let ok = false;
        try {
          const parsed = JSON.parse(text);
          ok = (code >= 200 && code < 300 && parsed.status === 'ok');
        } catch (parseErr) {
          ok = false;
        }
        if (!ok) {
          issues.push('[APP DOWN] Ứng dụng ' + appId + ' phản hồi bất thường (HTTP ' + code + '): ' + text.slice(0, 160));
        }
      } catch (fetchErr) {
        issues.push('[APP DOWN] Không thể kết nối tới ứng dụng ' + appId + ': ' + fetchErr.toString());
      }
    });
  } catch (e) {
    issues.push('[APP CHECK] Lỗi khi kiểm tra ứng dụng kết nối: ' + e.toString());
  }

  if (issues.length > 0) {
    sendP0CoreAlertEmail(
      'SYSTEM_HEALTH_FAIL',
      'Phát hiện ' + issues.length + ' sự cố nghiêm trọng trên hệ sinh thái BlueCore',
      issues.join('\n\n'),
      false
    );
    return { ok: false, issues: issues };
  }
  return { ok: true, checked_at: fmtDateTime(new Date()) };
}

function escapeCoreAlertHtml_(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
