# 03 — Đặc tả API & Lược đồ Cơ sở dữ liệu (`docs/vi/03-api-and-database.md`)

**Điều hướng**: [README](../../README.md) | [01. Đặc tả Sản phẩm](01-product-specification.md) | [02. Kiến trúc & Backend](02-architecture-and-backend.md) | **03. API & Cơ sở dữ liệu** | [04. Giao diện 3D & Thiết kế](04-frontend-3d-and-design.md) | [05. Hướng dẫn Docker & Demo](05-docker-demo-runbook.md)

---

## 1. Quy ước API Chung, Header & Chuẩn lỗi RFC 9457

- **Đường dẫn gốc**: `/api/v1` (bảo toàn `[EXISTS]` `GET /api/health` và `GET /actuator/health` từ Round 1 cho tương thích ngược và kiểm tra sức khỏe Docker).
- **Định dạng nội dung**: `application/json` cho phản hồi thành công; `application/problem+json` (chuẩn RFC 9457 `ProblemDetail`) cho mọi lỗi.
- **Header chuẩn**:
  - `Accept-Language: vi | en | ja` (gợi ý tùy chọn để bản địa hóa `ProblemDetail.detail`; trường mã máy `code` luôn bất biến).
  - Xác thực Sinh viên & `X-Student-Code`: `/api/v1/student/**` (cùng các alias `/api/v1/desks/**`, `/api/v1/holds/**`, `/api/v1/loans/**`, `/api/v1/students/**`) yêu cầu `ROLE_STUDENT` hoặc `ROLE_ADMIN` đã xác thực qua JWT HS256 RFC 7519 (cookie `HttpOnly` `HUST_POWER_SESSION` hoặc `Authorization: Bearer`); chưa xác thực trả `401 Unauthorized` (`UNAUTHORIZED_STAFF`), `ROLE_STAFF` trả `403 Forbidden`. Tài khoản `STUDENT` dùng `studentCode` đã xác thực, còn `ADMIN` không truyền `X-Student-Code` sẽ dự phòng về `ADMIN_PROXY`; truyền sai định dạng `X-Student-Code` (`^(20[1-3][0-9]{5}|[A-Za-z0-9_-]{6,20})$`) trả **HTTP `400 Bad Request`** (`ProblemDetail` với `code: "VALIDATION_ERROR"` và `violations`).
  - Cookie `HUST_POWER_SESSION` / `HUST_POWER_REFRESH` & `Authorization: Bearer`: `/api/v1/staff/**` chấp nhận cookie `HttpOnly` `HUST_POWER_SESSION` hoặc `Authorization: Bearer <jwt>` với `ROLE_STAFF` hoặc `ROLE_ADMIN` (`hasAnyRole("STAFF", "ADMIN")`; chưa xác thực/token không hợp lệ trả `401 Unauthorized`, sai vai trò như `ROLE_STUDENT` trả `403 Forbidden`). Cookie `HUST_POWER_REFRESH` (`Path=/api/v1/auth`) mang refresh JWT 7 ngày cho `/api/v1/auth/refresh`.
  - CORS (`SecurityConfig`): `/api/**` cho phép các origin khai báo trong `HUST_POWER_CORS_ALLOWED_ORIGINS` (`allowCredentials: true`, mở header `ETag`, `Retry-After` và `X-RateLimit-Remaining`).
  - `ETag` / `If-None-Match`: phát trên các route GET `/api/v1/**` thông qua `ShallowEtagHeaderFilter` (trả `304 Not Modified`).
  - `X-RateLimit-Remaining` & `Retry-After`: phát từ bộ giới hạn token-bucket Bucket4j (`429 Too Many Requests`).

### Lược đồ RFC 9457 `ProblemDetail` (`[TARGET]`)

- **Lỗi kiểm tra hợp lệ (`400 Bad Request`, `jakarta.validation`)**: Kích hoạt khi vi phạm ràng buộc `@Valid` trên DTO, tham số truy vấn hoặc header (ví dụ header `X-Student-Code` sai định dạng, thiếu trường bắt buộc, `extendMinutes` không hợp lệ hoặc giá trị số vượt ngưỡng), trả về `code: "VALIDATION_ERROR"` và mảng `violations` tùy chọn:

```json
{
  "type": "https://hustpower.id.vn/problems/validation-error",
  "title": "Request validation failed",
  "status": 400,
  "detail": "One or more request fields or headers failed validation.",
  "instance": "/api/v1/loans/12/extend",
  "code": "VALIDATION_ERROR",
  "timestamp": "2026-12-01T08:15:00Z",
  "violations": [
    { "field": "extendMinutes", "message": "must be 30 or 60" }
  ]
}
```

- **Xung đột nghiệp vụ (`409 Conflict`, kèm `suggestedAlternatives`)**:

```json
{
  "type": "https://hustpower.id.vn/problems/out-of-stock",
  "title": "Counter out of 100W power banks",
  "status": 409,
  "detail": "Counter TQB-T4 currently has 0 available 100W power banks.",
  "instance": "/api/v1/holds",
  "code": "OUT_OF_STOCK",
  "timestamp": "2026-12-01T08:15:00Z",
  "suggestedAlternatives": [
    {
      "counterId": 4,
      "counterCode": "TQB-T3",
      "buildingCode": "TQB",
      "floorNumber": 3,
      "availableBatteries": 7,
      "availableExtensionCords": 4
    }
  ]
}
```

**Bảng ánh xạ Mã trạng thái & Giá trị `code` Bất biến**:

- **`400 Bad Request`**: `VALIDATION_ERROR` (kèm mảng `violations` cho lỗi ràng buộc `@Valid` trên DTO, tham số truy vấn và header `X-Student-Code`), `INVALID_HUST_EMAIL_DOMAIN` (email đăng ký không thuộc tên miền sinh viên HUST được phép), `EMAIL_STUDENT_CODE_MISMATCH` (phần tên email trước dấu `+tag` không chứa `6` chữ số cuối của `studentCode`), `EMAIL_VERIFICATION_INVALID` (liên kết/token xác minh email không hợp lệ, đã sử dụng hoặc hết hạn), `INVALID_RESET_CODE` (mã đặt lại mật khẩu không hợp lệ, hết hạn hoặc quá `5` lần nhập sai), `PASSWORD_REUSE` (mật khẩu mới trùng mật khẩu cũ), `PASSWORD_TOO_WEAK` (vượt `72` byte UTF-8, thuộc danh sách chặn NIST hoặc chứa `username`/`studentCode`).
- **`401 Unauthorized`**: `INVALID_CREDENTIALS` (sai tên đăng nhập/mật khẩu hoặc tài khoản bị vô hiệu hóa), `CURRENT_PASSWORD_INVALID` (sai `currentPassword` tại `/api/v1/auth/change-password`), `UNAUTHORIZED_STAFF` (thiếu/hết hạn/đã thu hồi cookie phiên hoặc Bearer token).
- **`403 Forbidden`**: `EMAIL_NOT_VERIFIED` (tài khoản `ROLE_STUDENT` đúng mật khẩu nhưng chưa xác minh email trường), `FORBIDDEN_STUDENT_SCOPE` (lỗi IDOR lệch phạm vi sinh viên hoặc không đủ quyền vai trò, ví dụ `STUDENT` gọi `/api/v1/staff/**` hoặc `/api/v1/admin/**`, `STAFF` gọi `/api/v1/admin/**`), `FORBIDDEN_COUNTER_SCOPE` (`ROLE_STAFF` thao tác ngoài quầy trực `assignedCounterId` được phân công), `FORBIDDEN_WALK_IN_DISABLED` (từ chối cho mượn trực tiếp đối với sinh viên chưa đăng ký khi `allowWalkInUnregisteredCheckout` là `false`).
- **`404 Not Found`**: `RESOURCE_NOT_FOUND` (không tìm thấy mã bàn, phòng, giữ chỗ, lượt mượn, tài khoản, báo cáo hoặc quầy).
- **`409 Conflict`**: `OUT_OF_STOCK`, `NO_FREE_PORTS`, `ACTIVE_LIMIT_REACHED`, `HOLD_EXPIRED`, `CONFLICT_WRONG_COUNTER` (giao pin cho phiếu giữ chỗ `power_holds` thuộc quầy khác), `EXTENSION_WINDOW_NOT_OPEN` (yêu cầu gia hạn sớm trước cửa sổ `extensionWindowMinutes` cuối), `PASSWORD_SETUP_REQUIRED` (tài khoản chưa có mật khẩu cục bộ khi gọi `/change-password`, cần đặt qua `/forgot-password`), `STUDENT_CODE_CONFLICT` / `UNVERIFIED_CONFLICT`, `DUPLICATE_USER` (trùng tài khoản tại `/api/v1/admin/users`), `INVALID_STATE_TRANSITION` (bao gồm quy tắc bảo vệ admin cuối cùng hoặc chống tự khóa).
- **`413 Payload Too Large`**: `PAYLOAD_TOO_LARGE` (tệp ảnh vượt giới hạn `2 MB` hoặc yêu cầu multipart vượt `4 MB`).
- **`429 Too Many Requests`**: `RATE_LIMIT_EXCEEDED` (kèm header `Retry-After` và `X-RateLimit-Remaining`).
- **`503 Service Unavailable`**: Lỗi kết nối cơ sở dữ liệu hoặc đầu dò sẵn sàng (`GET /api/health`, `GET /actuator/health`), `MAIL_DELIVERY_FAILED` khi gửi SMTP thất bại tại `/api/v1/auth/forgot-password`, `MEDIA_UPLOAD_NOT_CONFIGURED` (chưa cấu hình biến Cloudinary), hoặc `MEDIA_UPLOAD_FAILED` (lỗi kết nối/upstream Cloudinary).

---

## 2. Endpoint Xác thực & Sức khỏe Hệ thống

### 2.1 Kiểm tra Sức khỏe (`[EXISTS]` Round 1)

- **`GET /api/health`** -> `200 OK` | `503 Service Unavailable` (giá trị `"service": "powerlink-backend"` giữ nguyên để bảo toàn tương thích hạ tầng):

  ```json
  {
    "status": "UP",
    "service": "powerlink-backend",
    "database": { "status": "UP", "engine": "PostgreSQL", "version": "18.7" },
    "timestamp": "2026-12-01T08:00:00Z"
  }
  ```

- **`GET /actuator/health`** -> Endpoint kiểm tra sức khỏe của Spring Boot Actuator (`show-details: never`, `show-components: always`).

### 2.2 Xác thực JWT Hợp nhất, Đăng ký Xác minh Email HUST, Quên mật khẩu & Làm mới (`Round 3`–`Round 24`)

Mọi phản hồi cấp phiên đều trả về `AuthResponse` (`{ token, expiresAt, user }` với `AuthUserView` 11 trường gồm `avatarUrl`), gắn `Cache-Control: no-store` và phát cặp cookie `HttpOnly` `HUST_POWER_SESSION` (`Path=/`, TTL mặc định `15m`) + `HUST_POWER_REFRESH` (`Path=/api/v1/auth`, TTL mặc định `7d`, `SameSite` và `Secure` cấu hình qua `HUST_POWER_COOKIE_*`):

- **`POST /api/v1/auth/login`**:
  - Yêu cầu: `{ "username": "20235768", "password": "<mật-khẩu-demo-hoặc-người-dùng>" }` (`@NotBlank`)
  - Phản hồi (`200 OK`):

    ```json
    {
      "token": "<rfc7519_hs256_jwt>",
      "expiresAt": "2026-12-02T16:15:00Z",
      "user": {
        "id": 2,
        "username": "20235768",
        "role": "ROLE_STUDENT",
        "displayName": "Nguyen Minh Anh",
        "studentCode": "20235768",
        "email": "anh.nm235768@sis.hust.edu.vn",
        "counterId": null,
        "counterCode": null,
        "authProvider": "LOCAL",
        "mustSetPassword": false,
        "avatarUrl": null
      }
    }
    ```

  - Lỗi: `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS` (kiểm tra mật khẩu trước để không lộ trạng thái xác minh), `403 EMAIL_NOT_VERIFIED` (tài khoản `ROLE_STUDENT` đúng mật khẩu nhưng chưa xác minh email), `429 RATE_LIMIT_EXCEEDED`.
- **`POST /api/v1/auth/register`**:
  - Yêu cầu: `{ "username?": "<phải khớp studentCode>", "studentCode": "<^20[1-3][0-9]{5}$>", "displayName": "<2..120>", "email": "<@Email thuộc HUST_POWER_ALLOWED_EMAIL_DOMAINS>", "password": "<8..72>" }`.
  - Kiểm tra `PasswordPolicyValidator` (`400 PASSWORD_TOO_WEAK` nếu yếu hoặc quá `72` byte UTF-8), tên miền HUST hợp lệ (`400 INVALID_HUST_EMAIL_DOMAIN`) và đối chiếu `StudentCodeEmailMatcher` (phần local trước dấu `+tag` phải chứa `6` chữ số cuối của `studentCode` -> `400 EMAIL_STUDENT_CODE_MISMATCH`).
  - **Hợp đồng `201` Đồng nhất Chống Liệt kê**: Cân bằng thời gian BCrypt và luôn trả **`201 Created` (`Cache-Control: no-store`, KHÔNG kèm JWT/cookie)** với thông điệp đồng nhất cho cả đăng ký mới, tài khoản đang chờ xác minh và tài khoản đã xác minh: `{ "pendingVerification": true, "studentCode": "20235768", "emailMasked": "an***@sis.hust.edu.vn", "deliveryMode": "sandbox | smtp | disabled", "sandboxPreviewToken": "<chỉ non-prod khi tạo mới, ngược lại null>", "expiresInHours": 24, "message": "..." }`. Tài khoản mới được tạo với `email_verified = FALSE` (hoặc ghi đè bản ghi hết hạn dưới khóa `FOR UPDATE ORDER BY id ASC`) kèm token `SHA-256` 32-byte (`24h` TTL) gửi tới `{publicUrl}/verify-email?token={rawToken}`; khi trùng tài khoản đang hoạt động/đã xác minh sẽ đặt `sandboxPreviewToken: null` và gửi thông báo bất đồng bộ tới đúng email vừa gửi (tuyệt đối không trả `409 DUPLICATE_USER`).
- **`POST /api/v1/auth/verify-email`** (chỉ POST, không hỗ trợ GET để chống trình quét email prefetch làm hỏng token):
  - Yêu cầu: `{ "token": "<raw_token>" }`. Khóa token với `PESSIMISTIC_WRITE`, bật `email_verified = TRUE` và vô hiệu hóa mọi token chưa dùng còn lại -> `200 OK` `{ "verified": true, "message": "..." }` | `400 EMAIL_VERIFICATION_INVALID`.
- **`POST /api/v1/auth/resend-verification`** (Công khai, `Cache-Control: no-store`, giới hạn tần suất theo IP + định danh):
  - Yêu cầu: `{ "identifier": "<studentCode | email>" }`. Luôn trả `200 OK` đồng nhất chống liệt kê tài khoản: `{ "accepted": true, "expiresInHours": 24, "deliveryMode": "sandbox | smtp | disabled", "sandboxPreviewToken": "<non-prod sandbox hoặc null>", "message": "..." }`.
- **`GET /api/v1/auth/providers`**:
  - Trả về `200 OK` `{ "registrationEnabled": true, "demoQuickLoginEnabled": true, "avatarUploadEnabled": false, "allowedEmailDomains": ["sis.hust.edu.vn"] }` (`Cache-Control: no-store`).
- **`POST /api/v1/auth/setup-password`** (Yêu cầu xác thực, endpoint tương thích cũ):
  - Trả về `403 FORBIDDEN_STUDENT_SCOPE` khi `mustSetPassword` là `false` (mọi tài khoản `LOCAL` đã có mật khẩu và `mustSetPassword = false`). Các endpoint OAuth/OIDC bên ngoài trước đây không còn được hỗ trợ và trả về `404 RESOURCE_NOT_FOUND` (`application/problem+json`).
- **`POST /api/v1/auth/forgot-password`** (Công khai, `Cache-Control: no-store`, `BucketGroup.PASSWORD_RESET` `15`/60s mỗi IP):
  - Yêu cầu: `{ "identifier": "<username | studentCode | email>" }` (`@NotBlank @Size(max = 254)`, từ chối NUL-byte). Tài khoản chưa xác minh email bị bỏ qua âm thầm với phản hồi đồng nhất.
  - Trả về `200 OK` đồng nhất chống liệt kê tài khoản: `{ "accepted": true, "expiresInMinutes": 15, "deliveryMode": "sandbox | smtp | disabled", "sandboxPreviewCode": "<mã 8 ký tự hoặc null>", "message": "..." }`. `sandboxPreviewCode` luôn là `null` ở `prod`, `smtp`/`disabled`, với `ROLE_STAFF`/`ROLE_ADMIN`, hoặc tài khoản không tồn tại/bị khóa/chưa xác minh. Lỗi: `400 VALIDATION_ERROR`, `429 RATE_LIMIT_EXCEEDED`, `503 MAIL_DELIVERY_FAILED` (thu hồi mã vừa phát nếu gửi SMTP lỗi).
- **`POST /api/v1/auth/reset-password`** (Công khai, `Cache-Control: no-store`, `BucketGroup.PASSWORD_RESET` `15`/60s mỗi IP):
  - Yêu cầu: `{ "identifier": "<tối đa 254>", "code": "<6..128>", "newPassword": "<8..72, không trim>" }`.
  - So sánh SHA-256 hằng thời gian trong `REQUIRES_NEW` (khóa sau `5` lần sai -> `400 INVALID_RESET_CODE`). Khi thành công: cập nhật `BCrypt`, tắt `mustSetPassword`, tăng `token_version`, thu hồi toàn bộ `user_refresh_tokens` và access token trong bộ nhớ đệm, rồi trả `200 OK` `{ "reset": true, "message": "..." }`.
- **`POST /api/v1/auth/refresh`**:
  - Đọc cookie `HUST_POWER_REFRESH` (hoặc `{ "refreshToken": "..." }`), xoay vòng refresh token trong `user_refresh_tokens`, thu hồi toàn bộ `family_id` nếu phát hiện tái sử dụng (`401`), và trả `200 AuthResponse` kèm cookie mới.
- **`POST /api/v1/auth/logout`**:
  - Thu hồi họ refresh token, tăng `app_users.token_version`, thu hồi `jti` truy cập trong Caffeine, xóa cả hai cookie `HUST_POWER_SESSION` & `HUST_POWER_REFRESH` (`Max-Age=0`) và trả `204 No Content` (`Cache-Control: no-store`).
- **`GET /api/v1/auth/session`** (`permitAll`, `Cache-Control: no-store`, nhóm bucket `READ`):
  - Trả về `200 OK` `{ "authenticated": true | false, "canRefresh": true | false, "user": AuthUserView | null }` sau khi kiểm tra chỉ đọc JWT phiên và cookie `HUST_POWER_REFRESH` (không phát `401` khi khách vãng lai chưa đăng nhập hoặc cookie phiên đã hết hạn).
- **`GET /api/v1/auth/me`** & **`PATCH /api/v1/auth/me`**:
  - `GET`: Kiểm tra cookie JWT hoặc `Authorization: Bearer <jwt>` đối chiếu trực tiếp với `app_users` (`enabled`, `role` và `token_version`), trả về `200 OK` `{ "user": AuthUserView }` (gồm `avatarUrl` có thể `null`, không bao giờ lộ `avatarPublicId`, `Cache-Control: no-store`) hoặc `401`.
  - `PATCH`: Cập nhật `displayName` (`2..120` ký tự đã trim, chặn ký tự điều khiển ISO) với khóa bi quan `findByUsernameForUpdate` và ghi log `AUDIT`; `email`, `username`, `studentCode`, `role`, `counterCode` và `authProvider` chỉ đọc (`400 VALIDATION_ERROR` nếu sửa).
- **`POST /api/v1/auth/me/avatar`** & **`DELETE /api/v1/auth/me/avatar`** (`multipart/form-data`, trường `file <= 2MB`):
  - `POST`: Kiểm tra magic-bytes (`JPEG`, `PNG`, `WebP` tĩnh) và kích thước ảnh qua `ImageIO` (`1..4096`), gọi Cloudinary HTTP ký SHA-1 (`RestClient`) **ngoài** `@Transactional`, lưu `avatar_url`/`avatar_public_id` trong giao dịch ngắn rồi trả `{ "user": AuthUserView }` (`413 PAYLOAD_TOO_LARGE`, `503 MEDIA_UPLOAD_NOT_CONFIGURED`, `503 MEDIA_UPLOAD_FAILED`). `DELETE` xóa tài sản Cloudinary (nếu có `avatar_public_id`) ngoài giao dịch và xóa sạch cột ảnh.
- **`POST /api/v1/auth/change-password`**:
  - Yêu cầu `{ "currentPassword": "...", "newPassword": "<8..72, giữ nguyên khoảng trắng>" }` (tài khoản chưa có mật khẩu nội bộ nhận `409 PASSWORD_SETUP_REQUIRED`). Kiểm tra `currentPassword` hằng thời gian (`401 CURRENT_PASSWORD_INVALID`), chống tái sử dụng (`400 PASSWORD_REUSE`) & mật khẩu yếu (`400 PASSWORD_TOO_WEAK`), tăng `token_version`, thu hồi `user_refresh_tokens` và trả `200 AuthResponse` kèm cookie mới.
- **Chính sách Mượn Pin & Sơ đồ Tầng Công khai**:
  - `GET /api/v1/lending/policy` -> `200 { allowedDurationsMinutes: [30, 60, 90, 120], defaultDurationMinutes: 120, maxLoanDurationMinutes: 120, extensionWindowMinutes: 5, loanReminderMinutes: 5 }` (`Cache-Control: no-cache, private` + `ETag`).
  - `GET /api/v1/rooms/floor-map?buildingCode=&floorNumber=&shiftCode=` -> `200 FloorMapResponse` (`rooms: RoomMapDetailResponse[]` cho toàn bộ phòng trên cùng tầng, phục vụ trạng thái Tập trung Tầng ở Cấp 2 ngay trong `SpatialStage` qua `FloorPlanWorld3D` / `FloorBlueprint2D`, `Cache-Control: no-cache, private` + `ETag`).
- **Endpoint Tương thích ngược**:
  - `POST /api/v1/auth/staff-login` (`{ "username": "staff_d9", "password": "<mật-khẩu-env-hoặc-demo>" }` -> `200 { token, role: "ROLE_STAFF", counterCode: "D9-T1", expiresAt }`). (Endpoint không mật khẩu `POST /api/v1/auth/student-session` đã được gỡ bỏ.)

### 2.3 Tuần tự Xác thực, Xác minh Email HUST & Quên mật khẩu

```mermaid
sequenceDiagram
  autonumber
  actor User as "Người dùng Trình duyệt"
  participant Auth as "AuthController / PasswordResetController"
  participant Sec as "EmailVerificationService / MailSender"
  participant DB as "PostgreSQL 18.7"
  User->>Auth: "POST /api/v1/auth/register (MSSV + @sis.hust.edu.vn)"
  Auth->>Sec: "Lưu email_verified=FALSE & SHA-256 token (TTL 24h)"
  Sec->>DB: "Ghi app_users + email_verification_tokens"
  Auth-->>User: "201 pendingVerification (0 JWT/cookie) + mail /verify-email"
  User->>Auth: "POST /api/v1/auth/verify-email (token)"
  Auth->>DB: "PESSIMISTIC_WRITE đánh dấu used_at & email_verified=TRUE"
  Auth-->>User: "200 verified=true -> cho phép đăng nhập"
  User->>Auth: "POST /api/v1/auth/login (username + password)"
  Auth->>DB: "Kiểm tra BCrypt & email_verified=TRUE"
  Auth-->>User: "200 AuthResponse + Cookie HttpOnly SESSION & REFRESH"
  User->>Auth: "POST /api/v1/auth/refresh (HUST_POWER_REFRESH)"
  Auth->>DB: "SELECT FOR UPDATE user_refresh_tokens (REQUIRES_NEW)"
  alt "Phát hiện dùng lại (revoked_at != null)"
    Auth->>DB: "Thu hồi toàn bộ family_id & trả 401"
  else "Token hợp lệ"
    Auth-->>User: "200 Cặp Access 15m + Refresh 7d mới"
  end
  User->>Auth: "POST /api/v1/auth/forgot-password -> /reset-password"
  Auth->>DB: "Lưu mã 8 ký tự SHA-256 (TTL 15m, max_attempts=5)"
  Auth->>Sec: "Gửi SMTP STARTTLS/TLS hoặc sandboxPreviewCode"
  Auth->>DB: "Tăng token_version & thu hồi mọi refresh token"
```

---

## 3. Endpoint Xác định Ca học (`[TARGET]` `M2`)

### `GET /api/v1/shifts/current`

Xác định ca học hiện tại từ `Clock` (`Asia/Ho_Chi_Minh`) và trả về đầy đủ 5 ca học có thể lựa chọn (`CA_1`, `CA_2`, `CA_3`, `CA_4`, `SELF_STUDY`), kèm `checkInOpen` (`boolean`) và `activeCheckInShiftCode` (`string | null`, tính theo khung check-in hợp lệ cộng `earlyCheckInGraceMinutes`). Phản hồi luôn gắn `Cache-Control: no-store`.

- **Khi đang trong ca học hoạt động (ví dụ `08:00` ICT)**:

  ```json
  {
    "currentShift": {
      "id": 1,
      "code": "CA_1",
      "nameVi": "Ca 1 (Tiết 1–3)",
      "nameEn": "Shift 1 (Periods 1–3)",
      "nameJa": "1限シフト（1〜3時限）",
      "startTime": "06:45",
      "endTime": "09:15",
      "active": true,
      "nextShiftCode": "CA_2"
    },
    "allShifts": [
      { "id": 1, "code": "CA_1", "nameVi": "Ca 1 (Tiết 1–3)", "nameEn": "Shift 1 (Periods 1–3)", "nameJa": "1限シフト（1〜3時限）", "startTime": "06:45", "endTime": "09:15", "active": true },
      { "id": 2, "code": "CA_2", "nameVi": "Ca 2 (Tiết 4–6)", "nameEn": "Shift 2 (Periods 4–6)", "nameJa": "2限シフト（4〜6時限）", "startTime": "09:20", "endTime": "11:50", "active": false },
      { "id": 3, "code": "CA_3", "nameVi": "Ca 3 (Tiết 7–9)", "nameEn": "Shift 3 (Periods 7–9)", "nameJa": "3限シフト（7〜9時限）", "startTime": "12:30", "endTime": "15:00", "active": false },
      { "id": 4, "code": "CA_4", "nameVi": "Ca 4 (Tiết 10–12)", "nameEn": "Shift 4 (Periods 10–12)", "nameJa": "4限シフト（10〜12時限）", "startTime": "15:05", "endTime": "17:35", "active": false },
      { "id": 5, "code": "SELF_STUDY", "nameVi": "Giờ tự học", "nameEn": "Self-Study Window", "nameJa": "自習時間帯", "startTime": "17:45", "endTime": "21:30", "active": false }
    ],
    "checkInOpen": true,
    "activeCheckInShiftCode": "CA_1"
  }
  ```

- **Khi đang ở khung `BETWEEN_SHIFTS` (ví dụ nghỉ giải lao `09:17` hoặc ban đêm `22:00`)**:
  `currentShift.id` trả về ID tổng hợp ổn định (`0`), `startTime`/`endTime` phản ánh khung chuyển tiếp hiện tại, `active` có giá trị `false`, `nextShiftCode` chỉ rõ ca kế tiếp, `checkInOpen` là `false` ngoài thời gian gia hạn (hoặc `true` kèm `activeCheckInShiftCode = nextShiftCode` trong cửa sổ gia hạn trước ca), và `allShifts` vẫn giữ nguyên 5 ca có thể lựa chọn:

  ```json
  {
    "currentShift": {
      "id": 0,
      "code": "BETWEEN_SHIFTS",
      "nameVi": "Chuyển tiếp giữa ca",
      "nameEn": "Transition Between Shifts",
      "nameJa": "シフト切替中",
      "startTime": "21:30",
      "endTime": "06:45",
      "active": false,
      "nextShiftCode": "CA_1"
    },
    "allShifts": [ "...5 selectable shifts (CA_1, CA_2, CA_3, CA_4, SELF_STUDY)..." ],
    "checkInOpen": false,
    "activeCheckInShiftCode": null
  }
  ```

---

## 4. Endpoint Topology Khuôn viên & Bản đồ Ổ cắm (`[TARGET]` `M2`)

### 4.1 `GET /api/v1/topology/buildings` -> `200 BuildingSummary[]`

Trả về đầy đủ **14 tòa nhà HUST** (`D9`, `TC`, `D4`, `TQB` với `powerLinkEnabled: true, viewOnly: false`; `C1`, `C2`, `C7`, `D3`, `D3-5`, `D5`, `D6` (`floors: 4`), `D7`, `D8`, `B1` với `powerLinkEnabled: false, viewOnly: true`), kèm danh sách chức năng từng tầng `floorFunctions: BuildingFloorSummaryDto[]` (`floorNumber`, `functionCode`, `labelVi/En/Ja`, `hasVerifiedRooms`, `verificationNoteVi/En/Ja`):

```json
[
  {
    "code": "D9",
    "nameVi": "Giảng đường D9",
    "nameEn": "Lecture Hall D9",
    "nameJa": "D9講義棟",
    "zone": "SOUTHEAST_LECTURE",
    "powerLinkEnabled": true,
    "floors": 5,
    "mapX": -13.3,
    "mapZ": 15.4,
    "footprintW": 15.1,
    "footprintD": 4.6,
    "height": 3.9,
    "silhouetteType": "LECTURE_SLAB_HIGHLIGHT",
    "architecturalCues": "5-story lecture slab paired behind TQB with D7",
    "architecturalCueKeys": ["building.d9.cue_lecture_slab", "building.d9.cue_large_halls"],
    "totalDesks": 88,
    "availablePortsCount": 34,
    "nearbyCountersCount": 1,
    "viewOnly": false,
    "floorFunctions": [
      {
        "floorNumber": 1,
        "functionCode": "LENDING_COUNTER",
        "labelVi": "Quầy D9-T1 & Giảng đường tầng 1",
        "labelEn": "D9-T1 Counter & Floor 1 Lecture Halls",
        "labelJa": "D9-T1貸出カウンター・1階講義室",
        "hasVerifiedRooms": true,
        "verificationNoteVi": null,
        "verificationNoteEn": null,
        "verificationNoteJa": null
      }
    ]
  }
]
```

### 4.2 `GET /api/v1/rooms` -> `200 RoomsResponse`

Tham số truy vấn: `buildingCode`, `shiftCode`, `onlyAvailable`, `minFreePorts` (`>= 1`), `outletType` (`TWO_PIN` | `THREE_PIN` | `USB_C`), `query` (tìm kiếm mã phòng). Giá trị lọc không hợp lệ (ví dụ `minFreePorts < 1` hoặc `outletType` không thuộc danh sách) trả về `400 Bad Request` (`VALIDATION_ERROR` kèm `violations`). Mỗi `RoomSummaryResponse` bao gồm `capacitySeats` (có thể `null` cho phòng văn phòng/lab không có số chỗ công khai), `totalDesks`, `availableDesks` (`availableDesksCount`), `freePorts`, `totalPorts`, `outletTypes`, `isEstimated`, `viewOnly` và `sourceRef`.

- **Loại trừ Phòng Chỉ xem khỏi Bộ lọc Ổ cắm (`excludedViewOnlyCount`)**: Khi duyệt thông thường không bật bộ lọc khả dụng (`onlyAvailable=false`, không truyền `minFreePorts`/`outletType`), API trả về đầy đủ cả `127` phòng PowerLink lẫn `183` phòng chỉ xem có nguồn xác thực (`viewOnly: true`, `0` bàn, `0` cổng). Khi bật bất kỳ bộ lọc ổ cắm nào, truy vấn SQL cưỡng chế `b.powerlink_enabled = TRUE AND r.view_only = FALSE` và trả về số phòng chỉ xem bị loại trừ trong `excludedViewOnlyCount` để giao diện giải thích trung thực thay vì gán nhầm là "hết ổ".
- **Tự động dự phòng khi `BETWEEN_SHIFTS`**: Khi tham số `shiftCode` bị bỏ trống trong khung giờ `BETWEEN_SHIFTS`, backend tự động phân giải tình trạng phòng theo `nextShiftCode` (`CA_1` vào ban đêm, `CA_2` lúc `09:15–09:20`, v.v.) và trả về `resolvedShiftCode` + `previewNextShift: true`.
- **Chuẩn hóa & Tra cứu Không phân biệt Hoa Thường (`RoomCodeNormalizer` + `idx_rooms_upper_code`)**: Tự động chuẩn hóa các biến thể (`D3,5-201` -> `D3-5-201`, `TQB-P301` -> `TQB-301`, `C7-614m` -> `C7-614M`, `B1-301a`, `B1-HOI-TRUONG`) và đối chiếu qua `UPPER(r.code) = UPPER(:roomCode)` trên chỉ mục hàm `idx_rooms_upper_code`. Truy vấn tòa nhà hoặc phòng ngữ cảnh (`C1`..`B1`) trả về chính các phòng `viewOnly: true` đã xác thực của tòa đó kèm `contextualGuidance` (`requestedQuery`, `normalizedCode`, `landmarkBuildingCode`, `landmarkNameVi/En/Ja`, `nearestActiveBuildingCode`, `guidanceVi/En/Ja`, `distanceMeters`, `walkMinutes`). (Lưu ý `C7-E301` không có nguồn công khai nên không seed.)

### 4.3 `GET /api/v1/rooms/{roomCode}/map?shiftCode=` -> `200 RoomMapDetailResponse` | `400 Bad Request` | `404 Not Found`

Áp dụng cho cả `310` phòng thuộc toàn bộ `14` tòa nhà (tra cứu không phân biệt hoa thường):

- `room`: `{ code, nameVi, nameEn, nameJa, buildingCode, floorNumber, roomProfile, capacitySeats, layoutWidth, layoutHeight, noiseLevel, hasNearWindow, isEstimated, viewOnly, sourceRef }`
  (`roomProfile`: `LECTURE_TIERED` | `CLASSROOM_COMPACT` | `LIBRARY_STUDY` | `LIBRARY_GROUP` | `OFFICE_LAB` | `AUDITORIUM`; `capacitySeats` có thể `null`).
- `desks`: `DeskNode[]` (`id`, `deskCode`, `gridX`, `gridY`, `elevationLevel`, `zone`: `WALL_OUTLET` | `WINDOW_OUTLET` | `CENTER_NO_OUTLET`, `hasOutlet`, `status`: `AVAILABLE` | `IN_USE` | `NO_OUTLET` | `MAINTENANCE`, `totalPorts`, `freePorts`, `outletTypes`, `extensionCordRecommended`, `activeHolderMasked`, `lastVerifiedAt`, `ports`: `OutletPort[]`). Luôn là `[]` đối với phòng `viewOnly: true`.
- `nearbyAvailableRooms`: `RoomSummaryResponse[]` (các phòng gần nhất còn ổ trống cùng tầng/tòa đối với tòa PowerLink, hoặc từ tòa PowerLink gần nhất đối với phòng chỉ xem).
- `viewOnly`: `boolean` và `contextualGuidance`: `ContextualRoomGuidanceResponse | null` (được điền khi `viewOnly: true`).

### 4.3a `GET /api/v1/rooms/floor-map?buildingCode=&floorNumber=&shiftCode=` -> `200 FloorMapResponse`

Mở cho toàn bộ **14 tòa nhà** (`400 VALIDATION_ERROR` nếu `floorNumber < 1`; `404 RESOURCE_NOT_FOUND` nếu mã tòa không tồn tại hoặc `floorNumber > floorCount`), bảo toàn `Cache-Control: no-cache, private` + `ETag` (`304`) và bộ nhớ đệm Caffeine:

- Trả về `{ buildingCode, floorNumber, resolvedShiftCode, previewNextShift, rooms: RoomMapDetailResponse[], viewOnly, floorMeta: BuildingFloorSummaryDto, contextualGuidance }` phục vụ luồng Tập trung Tầng (`/map/:buildingCode/floor/:n`). Đối với tầng chưa có phòng xác thực (`floorMeta.hasVerifiedRooms === false`), `rooms` là `[]` và `floorMeta.verificationNoteVi/En/Ja` cung cấp thông điệp trung thực để UI hiển thị trạng thái chưa có dữ liệu phòng xác thực.

### 4.4 Thao tác Bàn học & Phiên đang Ngồi của Sinh viên (`STUDENT` hoặc `ADMIN`, Bảo vệ IDOR)

Cả nhóm đường dẫn chuẩn `/api/v1/student/**` lẫn các alias `/api/v1/desks/**` & `/api/v1/students/**` đều yêu cầu `ROLE_STUDENT` hoặc `ROLE_ADMIN` (`401` khi chưa xác thực, `403` đối với `ROLE_STAFF` hoặc sai phạm vi IDOR), kiểm tra `@Valid` (`400 VALIDATION_ERROR`) và áp dụng giới hạn tần suất (`429 RATE_LIMIT_EXCEEDED`):

- **`POST /api/v1/student/desks/{deskId}/check-in`** (alias `/api/v1/desks/{deskId}/check-in`) -> `201 DeskSessionResponse` (`sessionId`, `deskId`, `deskCode`, `roomCode`, `status: "ACTIVE"`, `checkedInAt`, `autoResetAt`, `endedAt: null`) | `409 Conflict` (`NO_FREE_PORTS` hoặc `ACTIVE_LIMIT_REACHED`).
- **`POST /api/v1/student/desks/{deskId}/leave`** (alias `/api/v1/desks/{deskId}/leave`) -> `200 DeskSessionResponse` (`status: "LEFT"`, kèm mốc `endedAt`, thao tác 1 chạm **"Rời chỗ"** giải phóng cổng cắm nguyên tử).
- **`POST /api/v1/student/desks/{deskId}/report`** (alias `/api/v1/desks/{deskId}/report`) -> `200 DeskNode` (xác minh cộng đồng cập nhật `lastVerifiedAt` và tạo phiếu `'OPEN'` trong `desk_reports`; bàn không có ổ cắm vẫn giữ nguyên `status: "NO_OUTLET"`, `freePorts: 0` và `hasOutlet: false`).
- **`GET /api/v1/student/active-desk`** (và `GET /api/v1/students/{studentCode}/active-desk`) -> `200 DeskSessionResponse` | `204 No Content`.
  **Kiểm tra IDOR**: Trả về `403 Forbidden` (`FORBIDDEN_STUDENT_SCOPE`) nếu `{studentCode}` không khớp danh tính người gọi.

---

## 5. Endpoint Mượn Pin Dự phòng 100W & Dây nối dài (`[TARGET]` `M2`)

### 5.1 Tồn kho Quầy Công khai

- **`GET /api/v1/counters?buildingCode=`** -> `200 CounterSummary[]`:
  Bao gồm `id`, `code` (`D9-T1`, `TC-T1`, `D4-T1`, `TQB-T3`, `TQB-T4`), `buildingCode`, `floorNumber`, `locationNoteVi`, `locationNoteEn`, `locationNoteJa`, `availableBatteries`, `totalBatteries`, `availableExtensionCords`, `totalExtensionCords`, `spec` (`{ wattage: 100, ports: "2x USB-C PD + 1x USB-A", cablesIncluded, roundPinAdapterAvailable, gaming180wAdvisory }`), và `nearestAvailableCounter` được điền tự động khi `availableBatteries == 0`.

### 5.2 Giữ chỗ Sinh viên, Gia hạn & Trạng thái Mượn (`STUDENT` hoặc `ADMIN`)

Mọi route `/api/v1/student/**` và alias tương thích ngược đều yêu cầu `ROLE_STUDENT` hoặc `ROLE_ADMIN`:

- **`POST /api/v1/student/holds`** (alias `/api/v1/holds`) (`{ counterId, studentCode?, needExtensionCord, laptopBatteryPercent?, requestedLoanMinutes? }`)
  -> `201 HoldResponse` (`holdId`, `pickupCode`, `qrPayload` theo chuẩn `powerlink://hold/<pickupCode>/<studentCode>` hiển thị bằng mã QR SVG chuẩn ISO/IEC 18004 với `quietZone >= 4`, `counterCode`, `status: "HELD"`, `needExtensionCord`, `requestedLoanMinutes`, `heldAt`, `expiresAt` = `+5m`) | `400 VALIDATION_ERROR` (`requestedLoanMinutes` ngoài khoảng `30..maxLoanDurationMinutes`) | `409 Conflict` (`OUT_OF_STOCK` kèm `suggestedAlternatives`, hoặc `ACTIVE_LIMIT_REACHED`).
- **`DELETE /api/v1/student/holds/{holdId}`** (alias `/api/v1/holds/{holdId}?studentCode=`) -> `200 HoldResponse` (`status: "CANCELLED"`, hoàn trả tồn kho quầy nguyên tử).
- **`POST /api/v1/student/loans/{loanId}/extend`** (alias `/api/v1/loans/{loanId}/extend`) (`{ studentCode?, extendMinutes: 30 | 60 }`)
  -> `200 LoanResponse` (`dueAt` được cộng thêm nếu trong cửa sổ `<= 5 phút` trước `dueAt`, quầy còn dư pin khả dụng và `extensionCount < maxExtensions`) | `409 EXTENSION_WINDOW_NOT_OPEN` nếu còn hơn `5 phút` tới `dueAt`.
- **`GET /api/v1/student/lending-status`** (và `GET /api/v1/students/{studentCode}/lending-status`) -> `200 { activeHold: HoldResponse|null, activeLoan: LoanResponse|null, history: LoanResponse[] }`.
  **Kiểm tra IDOR**: Trả về `403 Forbidden` (`FORBIDDEN_STUDENT_SCOPE`) nếu `{studentCode}` không khớp danh tính người gọi.

### 5.3 Quầy trực Nhân viên (`STAFF` hoặc `ADMIN`)

Mọi endpoint `/api/v1/staff/**` đều yêu cầu `ROLE_STAFF` (khóa chặt phạm vi vào `assignedCounterId` -> `403 FORBIDDEN_COUNTER_SCOPE` nếu sai quầy, trừ điểm cuối tra cứu hẹp chéo quầy và trả/đổi pin chéo quầy) hoặc `ROLE_ADMIN` (`401` khi chưa xác thực, `403` đối với `ROLE_STUDENT`), trả `400` (`VALIDATION_ERROR`) khi DTO `@Valid` sai, và trả `429` (`RATE_LIMIT_EXCEEDED`) khi vượt giới hạn tần suất:

- **`GET /api/v1/staff/loans?counterId=&status=&studentCode=`** -> `200 LoanResponse[]` (lọc danh sách lượt mượn đang hoạt động/quá hạn/đã trả; `ROLE_STAFF` chỉ thấy dữ liệu của quầy được gán).
- **`GET /api/v1/staff/loans/lookup?studentCode=&loanQr=`** (`Cache-Control: no-store`) -> `200 StaffLoanLookupView[]` (`loanId`, `studentCode`, `counterId`, `counterCode`, `batterySerial`, `status`, `checkedOutAt`, `dueAt`, `hasExtensionCord`; loại bỏ `conditionNote` và lịch sử `RETURNED`). Tra cứu hẹp chéo quầy cho các lượt mượn `ACTIVE` / `OVERDUE`, yêu cầu truyền **đúng một** trong hai tham số `studentCode` chính xác hoặc `loanQr` (`powerlink://hold/<PL-...>/<studentCode>`, định dạng cũ `powerlink:hold:...` hoặc mã `PL-...`; thiếu cả hai hoặc truyền đồng thời cả hai trả `400 VALIDATION_ERROR`) để nhân viên quầy nhận xử lý trả/đổi pin chéo quầy trong khi `GET /api/v1/staff/loans` vẫn khóa phạm vi theo quầy.
- **`GET /api/v1/staff/holds?counterId=&studentCode=&status=HELD`** -> `200 StaffHoldView[]` (danh sách giữ chỗ 5 phút đang chờ theo quầy; `ROLE_STAFF` bị giới hạn theo quầy được gán).
- **`GET /api/v1/staff/counters/{counterId}/units`** & **`PATCH /api/v1/staff/counters/{counterId}/units/{unitId}`** (`{ status: "AVAILABLE" | "CHARGING" | "DAMAGED" | "MAINTENANCE", chargePercent?: 0..100 }`) -> tra cứu và cập nhật trạng thái từng viên pin tại quầy, giữ `lending_counters.available_batteries` khớp chính xác với số viên `AVAILABLE`.
- **`POST /api/v1/staff/loans/checkout`** (`{ studentCodeOrQr, counterId, holdId?, needExtensionCord?, requestedLoanMinutes? }`)
  -> `201 LoanResponse` (`loanId`, `studentCode`, `counterCode`, `batterySerial`, `batteryChargePercent`, `hasExtensionCord`, `status: "ACTIVE"`, `checkedOutAt`, `dueAt` = `+requestedLoanMinutes` (mặc định `120m`), `extensionCount`, `maxExtensions`) | `400 VALIDATION_ERROR` (mã `PL-xxxx` không khớp phiếu giữ chỗ nào, tuyệt đối không chuyển sang xuất pin khách lẻ) | `403 FORBIDDEN_COUNTER_SCOPE` (sai phạm vi quầy) | `403 FORBIDDEN_WALK_IN_DISABLED` (khách lẻ chưa đăng ký khi `allowWalkInUnregisteredCheckout=false`) | `409 Conflict` (`CONFLICT_WRONG_COUNTER` / `OUT_OF_STOCK` / `ACTIVE_LIMIT_REACHED` / `HOLD_EXPIRED` / `INVALID_STATE_TRANSITION`). `LendingService.normalizeCheckoutLookup` hỗ trợ chuẩn `powerlink://hold/<pickupCode>/<studentCode>`, định dạng cũ `POWERLINK:HOLD:<holdId>:<pickupCode>`, mã giữ chỗ `PL-xxxx`, và MSSV 8 chữ số / mã sinh viên hợp lệ.
- **`POST /api/v1/staff/loans/{loanId}/return`** (`{ counterId, conditionNote?, returnedUnitStatus?, returnedChargePercent? }`) -> `200 LoanResponse` (`status: "RETURNED"`). `returnedUnitStatus` mặc định là `CHARGING` (`returnedChargePercent=20`, hỗ trợ `CHARGING` | `DAMAGED` | `AVAILABLE`); chỉ `AVAILABLE` mới tăng tồn kho khả dụng.
- **`POST /api/v1/staff/loans/{loanId}/swap`** (`{ counterId, returnedUnitStatus?, returnedChargePercent? }`) -> `200 LoanResponse` (hoán đổi nguyên tử viên pin cạn lấy viên pin `100W` đầy điện theo `ORDER BY id ASC`, pin trả về mặc định chuyển `CHARGING`).
- **`POST /api/v1/staff/counters/{counterId}/restock`** (`{ addedBatteries?, addedExtensionCords? }`) -> `200 CounterSummary` (giới hạn bởi `HUST_POWER_MAX_RESTOCK_DELTA`, mặc định `50`).

### 5.4 Máy Trạng thái Mượn Pin 100W (`power_holds` & `power_loans`)

```mermaid
stateDiagram-v2
  [*] --> HELD: "POST /api/v1/student/holds (TTL 5p)"
  [*] --> ACTIVE: "Khách lẻ POST /api/v1/staff/loans/checkout"
  HELD --> CANCELLED: "DELETE /api/v1/student/holds/{id} (Hoàn kho)"
  HELD --> EXPIRED: "HoldExpirySweeper 15s SKIP LOCKED (Hoàn kho)"
  HELD --> CONVERTED: "Nhân viên quét pickupCode -> Tạo lượt mượn"
  CONVERTED --> ACTIVE: "Gán battery_unit LOANED (dueAt +120p)"
  ACTIVE --> ACTIVE: "POST /loans/{id}/extend +30/+60p hoặc /swap"
  ACTIVE --> OVERDUE: "OverdueLoanSweeper 30s (due_at <= now)"
  ACTIVE --> RETURNED: "POST /api/v1/staff/loans/{id}/return (Trả chéo quầy)"
  OVERDUE --> RETURNED: "POST /api/v1/staff/loans/{id}/return (Hoàn kho)"
```

---

## 6. Endpoint Bảng điều khiển Quản trị (`/api/v1/admin/**`, Chỉ `ROLE_ADMIN`)

Cả 8 endpoint `/api/v1/admin/**` chỉ cho phép `ROLE_ADMIN` (`401` nếu chưa đăng nhập, `403` đối với `ROLE_STUDENT` hoặc `ROLE_STAFF`) và luôn gắn `Cache-Control: no-store`:

- **`GET /api/v1/admin/overview`** -> `200 AdminOverviewResponse` (`totalBuildings`, `enabledBuildings`, `currentShiftCode`, `totalDesks`, `desksWithOutlets`, `totalOutletPorts`, `freeOutletPorts`, `maintenanceDesksCount`, `activeDeskSessions`, `activeHolds`, `activeLoans`, `overdueLoans`, `openReportsCount`, `totalBatteries`, `availableBatteries`, `totalExtensionCords`, `availableExtensionCords`, `counters[]`).
- **`GET /api/v1/admin/buildings`** -> `200 { buildings: AdminBuildingView[] }`.
- **`PATCH /api/v1/admin/buildings/{buildingCode}`** (`{ powerLinkEnabled?, nameVi?, nameEn?, nameJa?, architecturalCues? }`) -> `200 AdminBuildingView`; tự động xóa cache topology Caffeine (`buildings`, `rooms`) sau khi commit.
- **`GET /api/v1/admin/users`** -> `200 { users: AdminUserView[] }` (`id`, `username`, `role`, `displayName`, `studentCode`, `email`, `counterId`, `counterCode`, `authProvider`, `mustSetPassword`, `enabled`, `createdAt`).
- **`POST /api/v1/admin/users`** (`{ username, password, role, displayName, studentCode?, counterId?, counterCode?, enabled? }`) -> `201 AdminUserView` | `400 VALIDATION_ERROR` | `409 DUPLICATE_USER`.
- **`PATCH /api/v1/admin/users/{id}`** (`{ password?, role?, displayName?, studentCode?, counterId?, counterCode?, enabled? }`) -> `200 AdminUserView` | `409 INVALID_STATE_TRANSITION` (chặn tự vô hiệu hóa, tự hạ quyền và chặn vô hiệu hóa/hạ quyền admin hoạt động cuối cùng).
- **`GET /api/v1/admin/reports?status=OPEN|RESOLVED|DISMISSED`** -> `200 { reports: AdminReportView[] }`.
- **`PATCH /api/v1/admin/reports/{id}`** (`{ status: "RESOLVED"|"DISMISSED", deskStatusAction?: "KEEP"|"SET_AVAILABLE"|"SET_MAINTENANCE", resolutionNote? }`) -> `200 AdminReportView`; tuân thủ thứ tự khóa `desks -> desk_sessions -> outlet_ports -> desk_reports`, bảo toàn bất biến `NO_OUTLET`, và xóa cache topology khi đổi trạng thái bàn.
- **`GET /api/v1/admin/lending-settings`** & **`PATCH /api/v1/admin/lending-settings`** (`{ allowWalkInUnregisteredCheckout?, maxLoanDurationMinutes?, loanReminderMinutes?, extensionWindowMinutes? }`) -> đọc/cập nhật bảng cấu hình đơn `lending_settings` (`id=1`) kèm `maxRestockDelta` và các ngưỡng thời lượng (`60..480` / `1..60` / `1..30`).

### 6.1 Endpoint Microservice AI (`/api/v1/ai/*`, `ai-service` Cổng nội bộ `8000` / Host `8000`)

Được định tuyến qua Nginx (`proxy_buffering off` cho SSE) trước `/api/*`:

- **`GET /api/v1/ai/health`** (Công khai) -> `200 { status, service: "ai-service", timestamp }` (chỉ trả trạng thái; không tiết lộ nhà cung cấp, model hay số lượng key).
- **`POST /api/v1/ai/chat`** (Bắt buộc JWT/cookie đã xác thực -> `ROLE_STUDENT` | `ROLE_STAFF` | `ROLE_ADMIN`; trả `401 UNAUTHORIZED_STAFF` khi chưa xác thực hoặc JWT giả mạo/hết hạn; `[TARGET]` gắn `Cache-Control: no-store` và `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`) -> `{ message, conversationId?, language, stream?, context? }`. Trả JSON (`reply`, `toolsUsed`, `pendingAction`, `stateChanged`, `links`, `cards`, `usage`) hoặc SSE (`event: meta`, `status`, `delta`, `action`, `done`, `error`).
  - **Chất lượng trả lời & Khử rò rỉ (`T5`)**: `prompts.py` truyền `displayName` thật từ phiên xác thực (bỏ qua lời chào nếu rỗng hoặc khớp `G_[0-9a-fA-F]+`), cưỡng chế tra cứu công cụ đọc (`get_my_lending_status`, `get_my_active_desk`, `list_counters`) cho câu hỏi trạng thái, và áp dụng bộ lọc `sanitize_assistant_reply` + `StreamingDeltaSanitizer` (bộ đệm lookahead `64` ký tự) để chặn hoàn toàn tên công cụ nội bộ, cú pháp pseudo-call, câu dẫn gọi hàm và mã `G_*` khỏi luồng `delta` và văn bản `reply` cuối (vẫn giữ `toolsUsed` trong JSON cho telemetry và nhãn thu gọn phía client).
  - **Hợp đồng Thẻ Xem trước Không Bí mật (`T6`, Chỉ `ROLE_STUDENT`)**: Khi trả lời trạng thái giữ/mượn hoặc xác nhận hành động (`create_hold_5m`, `extend_loan`), sự kiện `done` (và JSON phản hồi) phát trường `cards` gồm các thẻ định kiểu `HOLD_QR` (`{ type: "HOLD_QR", holdId, pickupCode, counterCode, counterName, status, needExtensionCord, requestedLoanMinutes, heldAt, expiresAt }`) và `LOAN_TIMER` (`{ type: "LOAN_TIMER", loanId, counterCode, counterName, batterySerial, batteryChargePercent, hasExtensionCord, status, checkedOutAt, dueAt, extensionCount, maxExtensions }`). Tuyệt đối **không bao gồm** `qrPayload`, `hmac`, `token`, `secret` hay mã phiên (`_FORBIDDEN_SECRET_KEYS`); luôn trả `[]` cho `ROLE_STAFF` và `ROLE_ADMIN`.
  - Mọi kiểm thử tự động và `/browser` PHẢI dùng mock/fake (`npm run test:mock`, `pytest` fake) và TUYỆT ĐỐI KHÔNG spam upstream LLM thật.
- **`GET /api/v1/ai/history?conversationId=`** & **`POST /api/v1/ai/actions/confirm`** (`{ actionId, conversationId? }`) -> Chỉ người dùng đã xác thực (`401 UNAUTHORIZED_STAFF` khi chưa đăng nhập, `403` IDOR, `409` xác nhận lặp/hết hạn; `[TARGET]` gắn `Cache-Control: no-store`). Thực thi hành động đã xác nhận qua `backend` bằng cơ chế chuyển tiếp token Zero-Trust; `/actions/confirm` trả kèm `cards` cho `ROLE_STUDENT` và lưu vào `ai_messages.cards` (làm sạch lại qua `sanitize_cards_for_principal` khi đọc `/history`).
- **`GET/PUT /api/v1/ai/admin/config`**, **`GET /api/v1/ai/admin/router-status`**, **`GET /api/v1/ai/admin/usage?range=24h|7d|30d`** -> Chỉ `ROLE_ADMIN` (`403` nếu khác vai trò).

---

## 7. Lược đồ Flyway Chẵn/Lẻ Hai Thư mục (`schema/V1` + `seed/V2`), Tài khoản Demo & Đánh chỉ mục

Lược đồ DDL và dữ liệu mẫu DML được tách bạch theo quy ước 2 thư mục Chẵn/Lẻ (`spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed`), kiểm chứng bởi `spring.jpa.hibernate.ddl-auto=validate`:

- `backend/src/main/resources/db/migration/schema/V1__init_schema.sql` (phiên bản lẻ `V1, V3, V5...`, chỉ chứa DDL): hợp nhất toàn bộ `20` bảng, khóa ngoại, ràng buộc `CHECK`, `27` chỉ mục từng phần/duy nhất/bao phủ `INCLUDE` tường minh, và `ai_config.guest_chat_enabled BOOLEAN NOT NULL DEFAULT FALSE`; `schema/V3__hardening_constraints.sql` bổ sung chỉ mục duy nhất từng phần `ux_power_loans_active_battery` (tổng `28` chỉ mục) và `5` ràng buộc `CHECK` thứ tự thời gian (`chk_class_shifts_time_order`, `chk_desk_sessions_time_order`, `chk_power_holds_time_order`, `chk_power_loans_time_order`, `chk_user_refresh_tokens_time_order`).
- `backend/src/main/resources/db/migration/seed/V2__seed_initial_data.sql` (phiên bản chẵn `V2, V4, V6...`, chỉ chứa DML): hợp nhất dữ liệu mẫu ban đầu (`14` tòa nhà, `5` `class_shifts`, `17` `rooms`, `287` `desks` với quy tắc `CENTER_NO_OUTLET` gắn `extension_cord_recommended = TRUE`, `288` `outlet_ports`, `1` `desk_session`, `5` `lending_counters` với `TQB-T4 = 0/10`, `46` `battery_units` dùng `-07` `CHARGING` để giữ nguyên tồn kho `AVAILABLE`, `1` `staff_users` + `13` `app_users` mang sentinel `!BOOTSTRAP_PENDING!`, `3` `power_holds`, `4` `power_loans`, `4` `desk_reports`, `ai_config(id=1, guest_chat_enabled=FALSE)`, `rtk_stats(id=1)`).
- Quy tắc bất biến sau hợp nhất: mọi migration đã áp dụng (`V1`–`V22` và `prod/V8`) tuyệt đối bất biến. Thay đổi DDL tiến theo phiên bản lẻ (`schema/V5`, `V7`, `V9`, `V11`, `V13`, `V15`, `V17`, `V19` chốt `LOCAL` với `21` bảng, `V21` thêm `rooms.is_estimated`, và Round 27 **`schema/V23__r27_building_floors_and_ai_cards.sql`** nâng lên **`22` bảng**: tạo bảng `building_floors` kèm `idx_building_floors_building_floor`, thêm `rooms.view_only`, `rooms.source_ref`, cho phép `rooms.capacity_seats` NULL kèm `chk_rooms_capacity_seats`, mở rộng `chk_rooms_room_profile` với `OFFICE_LAB` & `AUDITORIUM`, thêm `idx_rooms_upper_code` trên `UPPER(code)`, và thêm `ai_messages.cards JSONB NOT NULL DEFAULT '[]'::jsonb`). Dữ liệu seed/backfill tiến theo phiên bản chẵn (`seed/V6`, `V10`, `V14`, `V18`, `V22` hoàn thiện `127` phòng PowerLink, và Round 27 **`seed/V24__r27_contextual_building_floors.sql`** sửa `D6.floor_count = 4, height = 4.0`, seed `86` dòng `building_floors` (`60` đã xác minh + `26` chưa xác minh) và `183` phòng ngữ cảnh `view_only = TRUE` với `0` bàn/`0` ổ cắm -> **`310` phòng toàn trường**). Dọn dữ liệu demo trong production qua `db/migration/prod/V8__clean_prod_demo_operational_data.sql` (chỉ bật trong `application-prod.yml`).

### 7.1 Các Bảng Chính, Người dùng, Token, Bảng AI & Cột Không gian (`schema/V1`–`V23`)

| Bảng | Cột khóa & Ràng buộc Miền nghiệp vụ |
| --- | --- |
| `buildings` | `id`, `code` (UNIQUE), `name_vi`, `name_en`, `name_ja`, `zone`, **`powerlink_enabled`**, **`map_x`**, **`map_z`**, **`footprint_w`**, **`footprint_d`**, **`floor_count`** (`D6 = 4`), `height`, **`silhouette_type`**, `architectural_cues`. |
| `building_floors` | `id`, `building_id` (FK `ON DELETE CASCADE`), `floor_number` (`1..30`, `uq_building_floors_building_floor`), `function_code` (`LECTURE` \| `LENDING_COUNTER` \| `LIBRARY_STUDY` \| `LAB_RESEARCH` \| `ADMIN_OFFICE` \| `AUDITORIUM` \| `MIXED_ACADEMIC` \| `UNVERIFIED`), `label_vi/en/ja`, `has_verified_rooms`, `verification_note_vi/en/ja` (`schema/V23`). |
| `rooms` | `id`, `building_id` (FK), `code` (UNIQUE), `name_vi`, `name_en`, `name_ja`, `floor_number`, **`room_profile`** (`LECTURE_TIERED` \| `CLASSROOM_COMPACT` \| `LIBRARY_STUDY` \| `LIBRARY_GROUP` \| `OFFICE_LAB` \| `AUDITORIUM`), `capacity_seats` (nullable, `chk_rooms_capacity_seats`), `layout_width`, `layout_height`, `noise_level`, `has_near_window`, **`is_estimated`** (`V21`), **`view_only`** (`V23`), **`source_ref`** (`V23`). |
| `desks` | `id`, `room_id` (FK), `desk_code`, `grid_x`, `grid_y`, **`elevation_level`**, `zone`, `has_outlet`, `status`, `total_ports`, `free_ports`, `extension_cord_recommended`, `last_verified_at`, `CHECK (free_ports >= 0 AND free_ports <= total_ports)`. |
| `outlet_ports` | `id`, `desk_id` (FK), `port_index`, `outlet_type` (`TWO_PIN` \| `THREE_PIN` \| `USB_C`), `status`. |
| `class_shifts` | `id`, `code` (UNIQUE: `CA_1`..`CA_4`, `SELF_STUDY`), `name_vi`, `name_en`, `name_ja`, `start_time`, `end_time`, `sort_order`. |
| `desk_sessions` | `id`, `desk_id` (FK), `student_code`, `shift_id` (FK), `port_count`, `status` (`ACTIVE` \| `LEFT` \| `AUTO_RESET`), `checked_in_at`, `auto_reset_at`, `ended_at`. |
| `desk_reports` | `id`, `desk_id` (FK), `student_code`, `reported_status`, `note`, `created_at`, cộng thêm các cột xử lý: `status` (`OPEN` \| `RESOLVED` \| `DISMISSED`), `resolved_at`, `resolved_by`, `resolution_note`. |
| `lending_counters` | `id`, `code` (UNIQUE), `building_id` (FK), `floor_number`, `location_note_vi/en/ja`, `available_batteries`, `total_batteries`, `available_extension_cords`, `total_extension_cords`, `wattage`, `ports_spec`, `cables_included`, `round_pin_adapter_available`, `gaming_180w_advisory`, `CHECK (available_batteries >= 0 AND available_batteries <= total_batteries)`, `CHECK (available_extension_cords >= 0 AND available_extension_cords <= total_extension_cords)`. |
| `battery_units` | `id`, `counter_id` (FK), `serial_code` (UNIQUE), `charge_percent`, `status` (`AVAILABLE` \| `LOANED` \| `CHARGING` \| `MAINTENANCE` \| `DAMAGED`). |
| `power_holds` | `id`, `counter_id` (FK), `student_code`, `pickup_code` (UNIQUE), `qr_payload`, `need_extension_cord`, `laptop_battery_percent`, `status` (`HELD` \| `CONVERTED` \| `CANCELLED` \| `EXPIRED`), `held_at`, `expires_at`. |
| `power_loans` | `id`, `counter_id` (FK), `battery_unit_id` (FK), `hold_id` (nullable FK), `student_code`, `has_extension_cord`, `status` (`ACTIVE` \| `RETURNED` \| `OVERDUE`), `checked_out_at`, `due_at`, `returned_at`, `extension_count`, `max_extensions`, `condition_note`. |
| `app_users` | `id`, `username` (UNIQUE), `password_hash` (BCrypt hoặc `!BOOTSTRAP_PENDING!`), `role` (`ROLE_STUDENT` \| `ROLE_STAFF` \| `ROLE_ADMIN`), `display_name`, `student_code` (UNIQUE), `email` (`ux_app_users_email_lower`), `email_verified`, `email_verified_at`, `auth_provider` (`LOCAL`, cố định sau `V19`), `must_set_password` (`FALSE`), `token_version` (`>= 1`), `avatar_url`, `avatar_public_id`, `assigned_counter_id` (FK), `enabled`, `created_at`, `updated_at`, `chk_app_users_role_fields`. (Bảng `staff_users` giữ nguyên để tương thích ngược.) |
| `user_refresh_tokens` | `id`, `user_id` (FK `ON DELETE CASCADE`), `jti` (UNIQUE), `family_id`, `token_hash` (SHA-256 hex, UNIQUE), `issued_at`, `expires_at`, `revoked_at`, `replaced_by_jti`. |
| `password_reset_tokens` | `id`, `user_id` (FK `ON DELETE CASCADE`), `token_hash` (SHA-256 hex, UNIQUE), `created_at`, `expires_at`, `used_at`, `attempts` (`>= 0`), `max_attempts` (`5`, `CHECK (attempts <= max_attempts)`), `chk_password_reset_expiry` (`expires_at > created_at`). |
| `email_verification_tokens` | `id`, `user_id` (FK `ON DELETE CASCADE`), `token_hash` (SHA-256 hex, UNIQUE), `created_at`, `expires_at`, `used_at`, `chk_email_verification_expiry` (`expires_at > created_at`) (`schema/V13`). |
| `ai_config` & `rtk_stats` | Bảng cấu hình đơn (`id = 1`) cho runtime AI (`primary_provider IN ('groq','openrouter','orcarouter')`, `groq_model*`, `orcarouter_model*`, `openrouter_model*`, `reasoning_effort`, `temperature`, `max_tokens`, `max_tool_steps`, `guest_chat_enabled` mặc định `FALSE`, `student_auto_tools_enabled`, `rtk_compression_enabled`, `rate_limit_rpm_*`, `custom_system_notes`) và bộ đếm tích lũy `rtk_stats`. |
| `ai_conversations`, `ai_messages` & `ai_usage_logs` | Chuỗi hội thoại theo người dùng (`username`, `user_role`, `language`), các lượt tin nhắn (`pending_action` JSONB, `cards` JSONB mặc định `'[]'::jsonb` qua `V23`, `tools_used`, `state_changed`, `links`) và nhật ký telemetry 9Router (`provider`, `model`, `key_slot`, `prompt_tokens`, `completion_tokens`, `total_tokens`, `rtk_chars_saved`, `latency_ms`, `status`, `failover_used`). |

> **Kiểm tra Bao phủ Không gian**: Toàn bộ 9 cột không gian 3D HUST bắt buộc (`map_x`, `map_z`, `footprint_w`, `footprint_d`, `floor_count`, `silhouette_type`, `powerlink_enabled`, `room_profile`, `elevation_level`) khớp 1:1 với `DESIGN_DIRECTION.md § 5`.

### 7.2 Dữ liệu Seed & Tài khoản Demo (`seed/V2` + `V22` + `V24` + `StaffBootstrapInitializer`)

- **14 Tòa nhà & `86` Tầng (`building_floors`)**: 4 tòa kích hoạt PowerLink (`D9`, `TQB`, `D4`, `TC`) + 10 tòa ngữ cảnh chỉ xem (`C1`, `C2`, `C7`, `D3`, `D3-5`, `D5`, `D6` `4` tầng, `D7`, `D8`, `B1`) với đúng tọa độ `HUST_CAMPUS_3D`; `60` tầng có phòng xác thực và `26` tầng chưa có dữ liệu phòng công khai.
- **5 Ca học**: `CA_1`, `CA_2`, `CA_3`, `CA_4`, `SELF_STUDY`.
- **`310` Phòng (`127` PowerLink + `183` Chỉ xem), Bàn & Cổng ổ cắm**: `127` phòng tại `D9` (`37`), `D4` (`28`), `TC` (`43`), `TQB` (`19`) (`17` phòng đo thực địa + `110` phòng R25 với bàn/ổ cắm đầy đủ `WALL_OUTLET`, `WINDOW_OUTLET`, `CENTER_NO_OUTLET` và cả 4 `roomProfile`) cùng **`183` phòng chỉ xem có nguồn xác thực** (`C1`: `32`, `C2`: `5`, `C7`: `6`, `D3`: `14`, `D3-5`: `8`, `D5`: `18`, `D6`: `20`, `D7`: `26`, `D8`: `32`, `B1`: `22`, `0` bàn, `0` ổ cắm, bao gồm `OFFICE_LAB` với `capacity_seats = NULL` và `B1-HOI-TRUONG` `AUDITORIUM`).
- **5 Quầy Mượn pin & `46` Viên pin**: `D9-T1`, `TC-T1`, `D4-T1`, `TQB-T3`, `TQB-T4` (`TQB-T4 = 0/10` phục vụ kiểm thử gợi ý quầy thay thế), `3` `power_holds`, `4` `power_loans` (lịch sử `RETURNED` cho `20235768`/`20225678`, `ACTIVE` cho `20215432`, `OVERDUE` cho `20245123` dùng pin `-07` `CHARGING` nên không làm lệch tồn kho `AVAILABLE`), và `4` `desk_reports` (`2` `'OPEN'`, `1` `'RESOLVED'`, `1` `'DISMISSED'`).
- **Tài khoản Demo (vô hiệu hóa ở `prod` khi `HUST_POWER_DEMO_SEED_AUTH_ENABLED=false`)**:
  - `seed/V2` khởi tạo toàn bộ `13` tài khoản `app_users` (`staff_*`, `counter_staff`, sinh viên, `admin_hust`) với `password_hash = '!BOOTSTRAP_PENDING!'` (không bao giờ lưu hash BCrypt yếu trong SQL).
  - Sinh viên (`6`): `20235768`, `20225678`, `20219999`, `20235769`, `20215432`, `20245123` (`ROLE_STUDENT`, nạp từ `HUST_POWER_STUDENT_PASSWORD` khi `HUST_POWER_DEMO_SEED_AUTH_ENABLED=true`; khóa ở trạng thái `!BOOTSTRAP_PENDING!` nếu để trống)
  - Nhân viên quầy (`5` quầy): `staff_d9` (`D9-T1`), `staff_tc` (`TC-T1`), `staff_d4` (`D4-T1`), `staff_tqb3` (`TQB-T3`), `staff_tqb4` (`TQB-T4`) và `counter_staff` (`D9-T1`) (nạp từ `HUST_POWER_STAFF_PASSWORD`; khóa ở trạng thái `!BOOTSTRAP_PENDING!` nếu để trống)
  - Quản trị viên: `admin_hust` (`ROLE_ADMIN`, nạp từ `HUST_POWER_ADMIN_PASSWORD`, bắt buộc ở `prod` khi đang chờ bootstrap)

### 7.3 Đảm bảo Chỉ mục (`28` Chỉ mục Tường minh) & Xử lý Đồng thời

- **Chỉ mục Duy nhất Từng phần (Chống lạm dụng & Danh tính)**:
  - `ux_desk_sessions_active_student` trên `desk_sessions(student_code) WHERE status = 'ACTIVE'`
  - `ux_power_holds_active_student` trên `power_holds(student_code) WHERE status = 'HELD'`
  - `ux_power_loans_active_student` trên `power_loans(student_code) WHERE status IN ('ACTIVE', 'OVERDUE')`
  - `ux_power_loans_active_battery` trên `power_loans(battery_unit_id) WHERE status IN ('ACTIVE', 'OVERDUE')` (`schema/V3`)
  - `ux_app_users_email_lower` trên `app_users(LOWER(email)) WHERE email IS NOT NULL`
- **Chỉ mục Từng phần & Bao phủ (`schema/V1` + `V3` + `V13` + `V19`)**:
  - `idx_app_users_active_login` trên `app_users(username) INCLUDE (password_hash, role, display_name, student_code, assigned_counter_id) WHERE enabled = TRUE`
  - `idx_app_users_role_id` trên `app_users(role, id ASC)` & `idx_app_users_unverified_created` trên `app_users(created_at ASC, id ASC) WHERE email_verified = FALSE` (`V13`)
  - `idx_user_refresh_tokens_user_active` (`user_id, expires_at DESC WHERE revoked_at IS NULL`) & `idx_user_refresh_tokens_family` (`family_id WHERE revoked_at IS NULL`)
  - `idx_password_reset_tokens_user_active` (`user_id, expires_at DESC WHERE used_at IS NULL`) & `idx_password_reset_tokens_expires_active` (`expires_at ASC WHERE used_at IS NULL`)
  - `idx_email_verification_tokens_user_active` (`user_id, expires_at DESC WHERE used_at IS NULL`) & `idx_email_verification_tokens_expires_active` (`expires_at ASC WHERE used_at IS NULL`) (`V13`)
  - `idx_desk_reports_status_created` trên `desk_reports(status, created_at DESC, id DESC)`
  - `idx_power_holds_expiry` (`status = 'HELD'`), `idx_desk_sessions_autoreset` (`status = 'ACTIVE'`), `idx_power_loans_due` (`status = 'ACTIVE'`)
  - `idx_rooms_building_cover`, `idx_desks_room_cover`, `idx_counters_building_cover` (chỉ mục bao phủ `INCLUDE` phục vụ Index-Only Scan)
  - `idx_ai_conversations_user_updated` (`INCLUDE`), `idx_ai_messages_conv_created`, `idx_ai_usage_logs_created_cover` (`INCLUDE`), `idx_ai_usage_logs_role_created`, `idx_ai_usage_logs_provider_model_created`
- **Chỉ mục Hiệu năng Round 11 & Round 27 (`schema/V5` + `schema/V23`)**:
  - `idx_outlet_ports_desk_cover` trên `outlet_ports (desk_id, port_index) INCLUDE (outlet_type, status, id)`
  - `idx_power_loans_active_counter_checkout` trên `power_loans (counter_id, checked_out_at DESC, id DESC) WHERE status IN ('ACTIVE', 'OVERDUE')`
  - `idx_power_holds_active_qr_lower` trên `power_holds (LOWER(qr_payload)) WHERE status = 'HELD'`
  - `idx_building_floors_building_floor` trên `building_floors (building_id, floor_number) INCLUDE (function_code, label_vi, label_en, label_ja, has_verified_rooms, verification_note_vi, verification_note_en, verification_note_ja)` (`V23`)
  - `idx_rooms_upper_code` trên `rooms (UPPER(code))` phục vụ tra cứu phòng không phân biệt hoa thường (`V23`)
- **Xác minh**: Các truy vấn nóng trên `310` phòng và `86` `building_floors` (bao gồm `Index Only Scan` trên `idx_building_floors_building_floor`, `idx_rooms_upper_code`, `idx_rooms_building_cover`) vượt qua `EXPLAIN (ANALYZE, BUFFERS)` trên PostgreSQL `18.7` thực tế.

### 7.4 Sơ đồ Quan hệ Thực thể Đầy đủ (`22` Bảng: `schema/V1`–`schema/V23`)

```mermaid
erDiagram
  buildings ||--o{ building_floors : "khai_bao_tang"
  buildings ||--o{ rooms : "chứa"
  buildings ||--o{ lending_counters : "đặt"
  rooms ||--o{ desks : "gồm"
  desks ||--o{ outlet_ports : "cung_cấp"
  desks ||--o{ desk_sessions : "theo_dõi"
  class_shifts ||--o{ desk_sessions : "gắn_ca"
  desks ||--o{ desk_reports : "nhận"
  lending_counters ||--o{ battery_units : "lưu_kho"
  lending_counters ||--o{ power_holds : "giữ_chỗ"
  lending_counters ||--o{ power_loans : "xuất_pin"
  battery_units ||--o{ power_loans : "gán_cho"
  power_holds |o--o| power_loans : "chuyển_đổi"
  lending_counters |o--o{ staff_users : "staff_cũ"
  lending_counters |o--o{ app_users : "quầy_trực"
  app_users ||--o{ user_refresh_tokens : "xoay_vòng"
  app_users ||--o{ password_reset_tokens : "khôi_phục"
  app_users ||--o{ email_verification_tokens : "xác_minh_email"
  app_users |o--o{ ai_conversations : "sở_hữu"
  ai_conversations ||--o{ ai_messages : "lưu_tin"
  ai_conversations |o--o{ ai_usage_logs : "ghi_nhật_ký"
  app_users |o--o{ ai_usage_logs : "gắn_tài_khoản"

  buildings {
    bigint id PK
    varchar code UK
    boolean powerlink_enabled
    integer floor_count
  }
  building_floors {
    bigint id PK
    bigint building_id FK
    integer floor_number
    varchar function_code
    boolean has_verified_rooms
  }
  rooms {
    bigint id PK
    bigint building_id FK
    varchar code UK
    varchar room_profile
    boolean view_only
    varchar source_ref
  }
  desks {
    bigint id PK
    bigint room_id FK
    varchar desk_code
    varchar zone
    varchar status
    integer free_ports
  }
  outlet_ports {
    bigint id PK
    bigint desk_id FK
    integer port_index
    varchar outlet_type
    varchar status
  }
  class_shifts {
    bigint id PK
    varchar code UK
    time start_time
    time end_time
  }
  desk_sessions {
    bigint id PK
    bigint desk_id FK
    bigint shift_id FK
    varchar student_code
    varchar status
  }
  desk_reports {
    bigint id PK
    bigint desk_id FK
    varchar reported_status
    varchar status
  }
  lending_counters {
    bigint id PK
    bigint building_id FK
    varchar code UK
    integer available_batteries
    integer available_extension_cords
  }
  battery_units {
    bigint id PK
    bigint counter_id FK
    varchar serial_code UK
    integer charge_percent
    varchar status
  }
  power_holds {
    bigint id PK
    bigint counter_id FK
    varchar pickup_code UK
    varchar student_code
    varchar status
  }
  power_loans {
    bigint id PK
    bigint counter_id FK
    bigint battery_unit_id FK
    bigint hold_id FK
    varchar student_code
    varchar status
  }
  staff_users {
    bigint id PK
    bigint counter_id FK
    varchar username UK
    varchar role
  }
  app_users {
    bigint id PK
    bigint assigned_counter_id FK
    varchar username UK
    varchar role
    integer token_version
  }
  user_refresh_tokens {
    bigint id PK
    bigint user_id FK
    varchar jti UK
    varchar family_id
  }
  password_reset_tokens {
    bigint id PK
    bigint user_id FK
    varchar token_hash UK
    integer attempts
  }
  email_verification_tokens {
    bigint id PK
    bigint user_id FK
    varchar token_hash UK
    timestamptz expires_at
  }
  ai_config {
    integer id PK
    varchar primary_provider
    boolean guest_chat_enabled
    boolean rtk_compression_enabled
  }
  rtk_stats {
    integer id PK
    bigint total_chars_saved
    bigint total_compressions
  }
  ai_conversations {
    uuid id PK
    bigint user_id FK
    varchar username
    varchar user_role
  }
  ai_messages {
    bigint id PK
    uuid conversation_id FK
    varchar role
    jsonb pending_action
    jsonb cards
  }
  ai_usage_logs {
    bigint id PK
    uuid conversation_id FK
    bigint user_id FK
    varchar provider
    varchar status
  }
  room_cameras {
    bigint id PK
    bigint room_id FK
    varchar camera_code UK
    varchar source_kind
    boolean is_demo
    boolean enabled
  }
  vision_desk_states {
    bigint id PK
    bigint desk_id FK
    bigint camera_id FK
    varchar vision_status
    double confidence
    timestamptz observed_at
  }
  vision_audit_events {
    bigint id PK
    bigint camera_id FK
    varchar actor_username
    varchar action
    timestamptz created_at
  }
```

### 6.2 Endpoint Giám sát Phòng học bằng AI Thị giác (`Round 28`, Cookie-Only)

- **`GET /api/v1/rooms/{roomCode}/camera` -> `200 RoomCameraMetadataResponse` (`401` nếu chưa xác thực)**: Chỉ chấp nhận cookie `HUST_POWER_SESSION` (trình duyệt hoặc phiên đã đăng nhập). Trả về `roomCode`, `cameraCode`, `sourceKind` (`DEMO`), `isDemo`, `blurEnforced`, `enabled`, `healthStatus`, `loopDurationMs`, `loopEpochAt`, `serverNow`, `privacyNotice`, `disclaimerLabel` (`"Video minh họa"`), `streamUrl`, `eventsUrl`, và danh sách `overlays` gồm tọa độ đa giác chuẩn hóa `[0..1]` (`polygonNormalized`) gắn với từng `deskId`, `deskCode`, `visionStatus`, `effectiveStatus`, `provenance` (`CAMERA` | `STUDENT` | `ADMIN` | `NONE`).
- **`GET /api/v1/rooms/{roomCode}/camera/stream` -> `200` / `206 Partial Content` (`video/mp4`)**: Proxy phát video demo theo chuẩn `HTTP Range` (`Accept-Ranges: bytes`, `Cache-Control: private, no-store`), bắt buộc xác thực qua cookie (tuyệt đối từ chối truyền token qua query string `?token=`). Nếu `enabled = false`, tính năng vision tắt hoặc nguồn không phải `DEMO` khi chưa đáp ứng làm mờ bắt buộc, trả về `503 Service Unavailable` (`VISION_UNAVAILABLE` / `VISION_NON_DEMO_REFUSED`).
- **`GET /api/v1/rooms/{roomCode}/events` (`text/event-stream`, Cookie-Only)**: Kênh SSE theo phòng (`vision-desk-update`, `camera-status-update`, heartbeat định kỳ) cập nhật trạng thái từng bàn theo thời gian thực tới `RoomCameraPanel` và `OutletMapWorkspace`.
- **`POST /api/v1/admin/cameras/{roomCode}/toggle` (`ROLE_ADMIN`, `403` cho `STUDENT`/`STAFF`)**: Bật/tắt camera phòng học (`{ "enabled": boolean }`), ghi `vision_audit_events` và phát sự kiện SSE `camera-status-update`.
- **Pipeline nội bộ `POST /api/v1/internal/vision/observations`** (`X-Vision-Secret` HMAC): Tiếp nhận kết quả suy luận `D-FINE-N` (cưỡng chế chống giả mạo thời gian phát `observedAt` & làm sạch `confidence`), cập nhật `vision_desk_states` theo thứ tự ưu tiên dung hợp: `MAINTENANCE` > `STUDENT` check-in > `CAMERA`.
- **Di trú `V25` & `V26`**: `schema/V25__r28_vision_cameras_and_desk_state.sql` tạo 3 bảng `room_cameras`, `vision_desk_states`, `vision_audit_events`; `seed/V26__r28_demo_camera_seed.sql` nạp camera demo `CAM-D4-201` cho phòng `D4-201` kèm trạng thái ban đầu `UNKNOWN` và bản ghi kiểm toán khởi tạo.

---

**Tài liệu liên quan**: [Quyết định Công nghệ](../TECH_STACK_DECISIONS.md) | [Định hướng Thiết kế](../DESIGN_DIRECTION.md) | [Nguồn Nghiên cứu Round 3](../research/ROUND3_SOURCES.md)
