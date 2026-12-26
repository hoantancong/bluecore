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
  } else if (targetAppId && targetAppId !== 'ALL') {
    const app = getCoreBundle().apps.find(a => String(a.app_id) === String(targetAppId) && String(a.status) === 'ACTIVE');
    const directUrl = app ? String(app.sync_webhook_url || '').trim() : '';
    if (directUrl) {
      const appApiKey = app.api_key_prop ? (props.getProperty(String(app.api_key_prop)) || '') : '';
      try {
        const resp = UrlFetchApp.fetch(directUrl, {
          method: 'post',
          contentType: 'application/json',
          payload: JSON.stringify({ api_key: appApiKey, action: 'CORE_' + eventType, data: payloadObj }),
          muteHttpExceptions: true,
        });
        const code = resp.getResponseCode();
        status = (code >= 200 && code < 300) ? 'SENT_DIRECT' : 'FAILED';
        if (status === 'FAILED') retryCount = 1;
      } catch (e) {
        status = 'FAILED';
        retryCount = 1;
      }
    }
  }

  outboxSheet.appendRow([eventId, nowStr, eventType, targetAppId || 'ALL', JSON.stringify(envelope), status, retryCount]);
  return { event_id: eventId, delivery_status: status };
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
