# BlueCore — Core Identity, Organization & Multi-App Access Platform (GAS)

**BlueCore** là Hệ thống Lõi (Single Source of Truth — SSOT) quản lý **Phòng ban/Dự án**, **Nhân viên**, **Phân quyền đa ứng dụng** (`BLUEDOC`, `BLUECARE`, `BLUECONNECT`...) và **Event Outbox** cho toàn bộ hệ sinh thái tổ chức (~200 nhân sự).

## Tính năng cốt lõi
- **Quản lý Phòng ban / Dự án (`Core_Departments`):** Tạo mới (chống trùng mã `dept_id`), tự động phát sự kiện `DEPT_SYNC`.
- **Quản lý Nhân sự chống trùng 2 lớp (`Core_Employees` + `Core_Memberships`):**
  - Chặn cứng trùng Email (bất kể `ACTIVE` hay `INACTIVE`).
  - Cảnh báo xác nhận khi trùng Họ tên không dấu.
  - Hỗ trợ 1 nhân viên tham gia nhiều phòng ban/dự án cùng lúc.
- **Phân quyền đa Ứng dụng (`Core_App_Registry` + `Core_App_Permissions`):** Cấp quyền độc lập cho từng ứng dụng (`BLUEDOC`, `BLUECARE`, `BLUECONNECT`) với vai trò riêng (`STAFF` / `LEAD` / `EDITOR` / `ADMIN`).
- **1-Click Offboarding:** 1 nút bấm chuyển `INACTIVE`, thu hồi toàn bộ quyền trên mọi ứng dụng và đẩy sự kiện `USER_OFFBOARDED` vào `Core_Event_Outbox`.
- **Sẵn sàng tích hợp n8n (`Core_Event_Outbox` + `doPost` API):** Hỗ trợ `HEALTH_CHECK`, `EXPORT_DEPARTMENTS`, `EXPORT_APP_USERS`, `GET_PENDING_EVENTS`, `MARK_EVENT_DELIVERED`.

## Cài đặt nhanh (3 phút)
1. Tạo 1 file Google Sheets mới đặt tên `DB_BlueCore_SSOT` (chỉ giữ riêng tư cho Admin/Service Account).
2. Mở **Extensions → Apps Script**, đẩy mã nguồn trong `src/` lên (bằng `clasp push -f` hoặc copy-paste).
3. Chạy 1 lần hàm **`setupBlueCoreDatabase()`** trong `Setup.gs` → tự tạo đủ 7 tab + khóa Dropdown/Checkbox + dữ liệu mẫu.
4. **Deploy → New deployment → Web app** (`Execute as: Me`).
5. Để bật CI/CD tự động khi merge vào `main`, thêm 3 Secrets (`CLASPRC_JSON`, `GAS_SCRIPT_ID`, `GAS_DEPLOYMENT_ID`) trong GitHub Repository Settings.
