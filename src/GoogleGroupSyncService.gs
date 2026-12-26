/**
 * GoogleGroupSyncService.gs — Đồng bộ Google Groups (Lớp bảo vệ thứ 2 cho Google Drive & Mail)
 *
 * Cơ chế an toàn 2 chế độ:
 * 1. Luôn ghi sự kiện GOOGLE_GROUP_SYNC vào Core_Event_Outbox (target_app_id = 'GOOGLE_GROUPS')
 *    để n8n có thể lắng nghe và thực thi qua Google Workspace Admin API (khuyên dùng).
 * 2. Nếu bật công tắc ENABLE_GOOGLE_GROUP_SYNC = 'true' trong ScriptProperties VÀ đã bật
 *    Apps Script Service "Admin SDK API (AdminDirectory)" trên Google Workspace:
 *    -> Gọi trực tiếp AdminDirectory.Members.insert / remove ngay trong GAS!
 *    (An toàn 100% trên Gmail cá nhân / chế độ Demo: tự bỏ qua gọi AdminDirectory khi công tắc đang OFF.)
 */

function mapDeptsToGoogleGroups_(deptIds) {
  const depts = getCoreBundle().departments;
  const map = {};
  depts.forEach(d => {
    const gEmail = String(d.google_group_email || '').trim().toLowerCase();
    if (gEmail) map[String(d.dept_id)] = gEmail;
  });

  const out = [];
  (deptIds || []).forEach(did => {
    const ge = map[String(did)];
    if (ge && out.indexOf(ge) === -1) out.push(ge);
  });
  return out;
}

/**
 * Phát sự kiện GOOGLE_GROUP_SYNC và (nếu bật công tắc) đồng bộ trực tiếp qua AdminDirectory
 */
function emitAndSyncGoogleGroups_(userEmail, addDeptIds, removeDeptIds, reason) {
  const email = String(userEmail || '').trim().toLowerCase();
  const addGroups = mapDeptsToGoogleGroups_(addDeptIds);
  const removeGroups = mapDeptsToGoogleGroups_(removeDeptIds);

  if (!email || (addGroups.length === 0 && removeGroups.length === 0)) {
    return { skipped: true };
  }

  // 1. Luôn phát sự kiện chuẩn vào Core_Event_Outbox (cho n8n Event Bus)
  const evt = publishCoreEvent('GOOGLE_GROUP_SYNC', 'GOOGLE_GROUPS', {
    email: email,
    add_groups: addGroups,
    remove_groups: removeGroups,
    reason: String(reason || 'MEMBERSHIP_CHANGED'),
  });

  // 2. Chỉ gọi trực tiếp AdminDirectory khi công tắc ENABLE_GOOGLE_GROUP_SYNC = true trên Google Workspace
  const cfg = getCoreConfig();
  if (!cfg.enableGoogleGroupSync) {
    return { mode: 'OUTBOX_ONLY', event_id: evt.event_id, add_groups: addGroups, remove_groups: removeGroups };
  }
  if (email.endsWith('@demo.org')) {
    return { mode: 'SKIPPED_DEMO_EMAIL', event_id: evt.event_id };
  }
  if (typeof AdminDirectory === 'undefined') {
    writeCoreAudit('system', 'GOOGLE_GROUP_SYNC_WARN', email, 'ENABLE_GOOGLE_GROUP_SYNC=true nhưng chưa bật Service AdminDirectory');
    return { mode: 'ADMIN_SDK_NOT_ENABLED', event_id: evt.event_id };
  }

  const results = { added: [], removed: [], errors: [] };

  addGroups.forEach(grpEmail => {
    try {
      AdminDirectory.Members.insert({ email: email, role: 'MEMBER' }, grpEmail);
      results.added.push(grpEmail);
    } catch (e) {
      const msg = e.toString();
      // 409 Member already exists -> coi như thành công
      if (msg.indexOf('Member already exists') !== -1 || msg.indexOf('409') !== -1) {
        results.added.push(grpEmail);
      } else {
        results.errors.push('ADD ' + grpEmail + ': ' + msg);
      }
    }
  });

  removeGroups.forEach(grpEmail => {
    try {
      AdminDirectory.Members.remove(grpEmail, email);
      results.removed.push(grpEmail);
    } catch (e) {
      const msg = e.toString();
      // 404 Resource Not Found -> đã không còn trong group
      if (msg.indexOf('Resource Not Found') !== -1 || msg.indexOf('404') !== -1) {
        results.removed.push(grpEmail);
      } else {
        results.errors.push('REMOVE ' + grpEmail + ': ' + msg);
      }
    }
  });

  writeCoreAudit('system', 'GOOGLE_GROUP_SYNC_DIRECT', email, JSON.stringify(results));
  return { mode: 'DIRECT_ADMIN_SDK', event_id: evt.event_id, results: results };
}
