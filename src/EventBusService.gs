/**
 * EventBusService.gs — Core_Event_Outbox & Điều phối sự kiện đa ứng dụng (n8n Bus / Direct Webhook)
 *
 * Cơ chế hoạt động:
 * 1. Mọi thay đổi trên BlueCore (USER_UPSERT, USER_OFFBOARDED, DEPT_SYNC) đều ghi vào Core_Event_Outbox.
 * 2. Nếu có N8N_BUS_WEBHOOK_URL trong ScriptProperties -> bắn JSON chuẩn sang n8n để n8n phân phối tới
 *    BlueDocument, BlueCare, BlueConnect và Google Groups.
 * 3. Nếu chưa có n8n nhưng App trong Core_App_Registry có sync_webhook_url -> bắn trực tiếp sang App đó!
 * 4. Nếu cả hai đều trống (chạy thử độc lập Phase 1) -> lưu trạng thái PENDING để n8n kéo về sau (pull/reconcile).
 */

function publishCoreEvent(eventType, targetAppId, payloadObj) {
  const cfg = getCoreConfig();
  const props = PropertiesService.getScriptProperties();
  const outboxSheet = getCoreSheetStrict(CORE_TABS.EVENT_OUTBOX);
  const eventId = genId('CEVT');
  const nowStr = fmtDateTime(new Date());

  const envelope = {
    event_id: eventId,
    event_type: eventType,
    target_app_id: targetAppId || 'ALL',
    timestamp: nowStr,
    data: payloadObj || {},
  };

  let status = 'PENDING';
  let retryCount = 0;
  const directResults = {};

  if (cfg.n8nBusWebhookUrl) {
    try {
      const resp = UrlFetchApp.fetch(cfg.n8nBusWebhookUrl, {
        method: 'post',
        contentType: 'application/json',
        payload: JSON.stringify({ api_key: cfg.apiSecretKey, event: envelope }),
        muteHttpExceptions: true,
      });
      const code = resp.getResponseCode();
      status = (code >= 200 && code < 300) ? 'SENT_TO_BUS' : 'FAILED';
      if (status === 'FAILED') retryCount = 1;
    } catch (e) {
      status = 'FAILED';
      retryCount = 1;
    }
  } else {
    // PHASE 1 DIRECT SYNC (không cần n8n): Gửi trực tiếp sang các App ACTIVE có cấu hình sync_webhook_url
    const targetApps = getCoreBundle().apps.filter(a => {
      if (String(a.status) !== 'ACTIVE') return false;
      if (!String(a.sync_webhook_url || '').trim()) return false;
      if (!targetAppId || targetAppId === 'ALL') return true;
      return String(a.app_id) === String(targetAppId);
    });

    if (targetApps.length > 0) {
      let anyFailed = false;
      let anySent = false;
      targetApps.forEach(app => {
        const directUrl = String(app.sync_webhook_url || '').trim();
        const appApiKey = app.api_key_prop ? (props.getProperty(String(app.api_key_prop)) || '') : '';
        try {
          const resp = UrlFetchApp.fetch(directUrl, {
            method: 'post',
            contentType: 'application/json',
            payload: JSON.stringify({ api_key: appApiKey, action: 'CORE_' + eventType, data: payloadObj }),
            muteHttpExceptions: true,
          });
          const code = resp.getResponseCode();
          if (code >= 200 && code < 300) {
            anySent = true;
            try { directResults[String(app.app_id)] = JSON.parse(resp.getContentText() || '{}'); } catch (pe) {}
          } else {
            anyFailed = true;
          }
        } catch (e) {
          anyFailed = true;
        }
      });
      status = anyFailed ? 'FAILED' : (anySent ? 'SENT_DIRECT' : 'PENDING');
      if (status === 'FAILED') retryCount = 1;
    }
  }

  outboxSheet.appendRow([eventId, nowStr, eventType, targetAppId || 'ALL', JSON.stringify(envelope), status, retryCount]);

  // Nếu đồng bộ thất bại -> Bắn cảnh báo Email P0 ngay (riêng USER_OFFBOARDED luôn bỏ qua cooldown để báo khẩn!)
  if (status === 'FAILED') {
    const isSecurityCritical = String(eventType).toUpperCase() === 'USER_OFFBOARDED';
    sendP0CoreAlertEmail(
      'EVENT_SYNC_FAIL_' + eventType + '_' + (targetAppId || 'ALL'),
      isSecurityCritical
        ? 'KHẨN CẤP BẢO MẬT: Đồng bộ thu hồi quyền Offboard bị thất bại!'
        : 'Đồng bộ sự kiện ' + eventType + ' tới ' + (targetAppId || 'ALL') + ' bị thất bại',
      'Event ID: ' + eventId + '\nLoại sự kiện: ' + eventType + '\nỨng dụng đích: ' + (targetAppId || 'ALL') + '\nDữ liệu: ' + JSON.stringify(payloadObj || {}).slice(0, 400),
      isSecurityCritical
    );
  }

  return { event_id: eventId, delivery_status: status, direct_results: directResults };
}

function getRecentOutboxEvents(limit) {
  const rows = readSheetObjects(CORE_TABS.EVENT_OUTBOX);
  return rows.slice(-(limit || 30)).reverse().map(r => ({
    event_id: String(r.event_id),
    created_at: String(r.created_at),
    event_type: String(r.event_type),
    target_app_id: String(r.target_app_id),
    delivery_status: String(r.delivery_status),
    payload_preview: String(r.payload_json || '').slice(0, 180),
  }));
}
