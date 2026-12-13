<!-- cspell:words onnxruntime onnx dfine pyyaml opencv PDPL -->
# 02 — Kiến trúc Hệ thống & Thiết kế Backend (`docs/vi/02-architecture-and-backend.md`)

**Điều hướng**: [README](../../README.md) | [01. Đặc tả Sản phẩm](01-product-specification.md) | **02. Kiến trúc & Backend** | [03. API & Cơ sở dữ liệu](03-api-and-database.md) | [04. Giao diện 3D & Thiết kế](04-frontend-3d-and-design.md) | [05. Hướng dẫn Docker & Demo](05-docker-demo-runbook.md)

---

## 1. Tổng quan Kiến trúc Hệ thống & Tiến hóa Round 1–5 (`[EXISTS]`)

**Hust Power** áp dụng kiến trúc container đa tầng dưới tên dự án Compose `hust-power` (`D:\GitHub\hust-power-mvp`, package Java gốc `vn.edu.hust.powerlink`):

```text
[Trình duyệt Sinh viên / Nhân viên / Quản trị viên]
        |  HTTP cục bộ (3000 -> 80)  HOẶC  HTTPS VPS (443 -> tls-proxy -> frontend/backend)
        v
[Nginx 1.30.8-alpine3.24]  -- Gói tĩnh Vite/React 19.3 + Native History API Router
        |                     2D Blueprint + R3F 3D + 182 tệp tĩnh @fontsource/*.woff2
        |                     try_files SPA fallback + Gzip + Cache bất biến + Header OWASP/HSTS
        |--- proxy /api/v1/ai/* SSE (proxy_buffering off) -> http://ai-service:8000/api/v1/ai/
        |                       [Python 3.12 FastAPI ai-service: Groq/OrcaRouter/OpenRouter + RBAC + RtkCompressor]
        |--- proxy /api/v1/rooms/*/camera*, /events & /api/v1/admin/cameras/* -> http://backend:8080/api/
        |--- proxy ngược /api/* (`backend_pool` keepalive 32) -> http://backend:8080/api/
        v
[Spring Boot 4.2.0 / Java 25 LTS + Build-Time AppCDS (`app.jsa`)]
  |-- Vision Proxy & Fusion (HttpClient + HMAC X-Vision-Secret, fallback an toàn khi vision-service tắt)
  |-- Luồng ảo Java 25 (JEP 491) + HikariCP giới hạn (max 16)
  |-- Spring Security 7.2.0 + CORS (JWT RFC 7519 HS256: HUST_POWER_SESSION + HUST_POWER_REFRESH)
  |-- EmailVerificationService (HUST MSSV & allow-list domain + SHA-256 token + POST /verify-email)
  |-- PasswordResetService + PasswordResetMailService + JdkSmtpMailSender (Socket/TLS JDK 25)
  |-- CloudinaryAvatarService (HTTP ký SHA-1 ngoài @Transactional) + PasswordPolicyValidator
  |-- Giới hạn tần suất Bucket4j 8.23.0 + Caffeine 3.3.1 (429 + Retry-After) + RefreshTokenService
  |-- Bộ nhớ đệm Caffeine + ShallowEtagHeaderFilter (304 cho route đọc công khai) + Gzip
  |-- Bộ dọn dẹp @Scheduled (FOR UPDATE SKIP LOCKED) + Clock (Asia/Ho_Chi_Minh)
        |  JDBC (PostgreSQL 42.7.14, SCRAM-SHA-256, cổng 5432, DB hust_power)
        v
[PostgreSQL 18.7-alpine3.24 - Tinh chỉnh Container]
  |-- Flyway 12.11.0 (schema/V1,V3,V5,V7,V9,V11,V13,V15,V17,V19 + seed/V2,V6,V10,V14,V18 + prod/V8)
  |-- UPDATE ... RETURNING nguyên tử, user_refresh_tokens, password_reset_tokens, email_verification_tokens, các bảng ai_*
```

### 1.1 Sơ đồ Kiến trúc Tổng thể & Cổng Microservice

```mermaid
flowchart TB
  Browser["Trình duyệt - React 19.3 / Vite 8.4"] -->|"HTTP :3000 hoặc HTTPS :443"| Nginx["Nginx 1.30.8 / tls-proxy"]
  Nginx -->|"/ SPA Tĩnh + 182 WOFF2"| Assets["Gói Vite Tĩnh + Header CSP/OWASP"]
  Nginx -->|"/api/v1/ai/* SSE proxy_buffering off"| AiSvc["FastAPI ai-service :8000 - Python 3.12"]
  Nginx -->|"/api/* (keepalive 32) & /actuator/health"| CoreSvc["Spring Boot 4.2.0 :8080 - Java 25 + AppCDS"]
  AiSvc -->|"9Router 6 Tầng Khóa động"| LLM["Groq / OrcaRouter / OpenRouter"]
  AiSvc -->|"Chuyển tiếp Bearer JWT Caller"| CoreSvc
  AiSvc -->|"psycopg3 Pool + /health 5s TTL"| PG[("PostgreSQL 18.7 :5432 - 24 Bảng - V1..V26")]
  CoreSvc -->|"HikariCP max 16 / SCRAM-SHA-256"| PG
  CoreSvc -.->|"Internal HTTP + HMAC (tùy chọn, fallback an toàn)"| VisionSvc["FastAPI vision-service :8002 - ONNX D-FINE-N"]
```

### 1.2 Microservice AI Thị giác (`vision-service`, Round 28)

- **Kiến trúc Sidecar Độc lập Lỗi (`vision-service` :8002 / dev :8003)**: Container `python:3.12.16-slim-bookworm` sử dụng `onnxruntime==1.24.4` (intra/inter-op thread cap cho VPS 2 vCPU) và mô hình `D-FINE-N` (`dfine-nano-coco` FP32 `15.26 MiB`, `model.onnx`) cùng `opencv-python-headless==5.1.0.95` (wheel động LGPL-2.1 FFmpeg) và `PyYAML==6.0.3` để đọc đa giác định chuẩn `calibration/d4_201.yaml`.
- **Fail-Closed & Quyền Riêng tư (PDPL `91/2025/QH15`)**: Mặc định chỉ stream video demo có gắn nhãn `"Video minh họa"` (`source_kind='DEMO'`). Mọi nguồn không phải `DEMO` tự động ép làm mờ khuôn mặt/người hoặc từ chối stream với `503 Service Unavailable`; tuyệt đối không truyền camera thật trong repo hoặc CI.
- **Bảo mật & Dung hợp Trạng thái**: `vision-service` không nối trực tiếp cơ sở dữ liệu PostgreSQL mà giao tiếp nội bộ với `backend` bằng chữ ký HMAC-SHA256 `X-Vision-Secret`. `backend` sở hữu bảng `room_cameras`, `vision_desk_states`, `vision_audit_events` (`V25`/`V26`), phân phát `GET /api/v1/rooms/{code}/camera` + `camera/stream` (`Range`/`206`) + SSE `/events` chỉ qua HttpOnly cookie `HUST_POWER_SESSION` (không đặt token trên URL), và ưu tiên check-in thủ công / bảo trì của sinh viên và quản trị viên cao hơn trạng thái AI (`STUDENT` / `ADMIN` > `CAMERA`). `backend` **không** phụ thuộc khởi động vào `vision-service` nên ứng dụng cốt lõi luôn chạy ổn định dù `vision-service` tắt hoặc lỗi.

### Ranh giới Mã nguồn (`Round 1` -> `Round 2` -> `Round 3` -> `Round 4` -> `Round 5` -> `Hợp nhất Flyway 2 Thư mục`)

| Thành phần | Nền tảng `[EXISTS]` Round 1–2 | Triển khai `[EXISTS]` Round 3–5 & Hợp nhất Tiền Triển khai (`M1` + `F2`–`F8` + `R5`) |
| --- | --- | --- |
| `backend/pom.xml` | `spring-boot-starter-parent:4.2.0`, Java `25`, `flyway-database-postgresql:12.11.0`, `validation`, `security`, `cache` + `caffeine:3.3.1`, `bucket4j_jdk17-*:8.23.0`, `springdoc-openapi:3.2.1`, `testcontainers-postgresql:2.0.5`, `-Xlint:all,-processing -Werror`, Checkstyle `14.5.0`, SpotBugs `4.10.5`, PMD `7.30.0`. | Không thêm thư viện ngoài (JWT RFC 7519 và gửi mail SMTP/TLS đều dùng JDK `Mac`/`Signature`/`Socket`/`SSLSocketFactory`, Spring `RestClient` và Jackson 3); giữ `0 errors, 0 warnings` trên toàn bộ cổng trình biên dịch và phân tích tĩnh. |
| `backend/src/...` | Các package theo lát cắt chức năng dưới `vn.edu.hust.powerlink`: `config/`, `security/`, `common/`, `topology/`, `outlet/`, `lending/`, `scheduler/`. | Bổ sung `admin/`, `AppUserEntity`/`AppUserRepository`, `AuthController`, `BearerAuthFilter`, `StaffBootstrapInitializer`, `StudentIdentityResolver`, `BuildingArchitecturalCueRegistry`, `ProblemLocalization`, `HustStudentCode`/`HustStudentCodeValidator`, `TokenService`, `RefreshTokenService`, `EmailVerificationService`, `EmailVerificationTokenEntity`/`Repository`, `TokenCleanupSweeper`, `AuthService`, CORS trong `SecurityConfig`, `PowerlinkSecurityProperties`, `application-prod.yml`, package `mail/` (`PowerlinkMailProperties`, `MailMessage`, `MailDeliveryException`, `MailSender`, `JdkSmtpMailSender`, `PasswordResetMailService`), `PasswordResetTokenEntity`/`Repository`, `PasswordResetService`, `PasswordResetController` (`/forgot-password`, `/reset-password`), `PasswordResetInvalidException`, `BucketGroup.PASSWORD_RESET`, `LendingService.normalizeCheckoutLookup` (`HOLD_URI`, `LEGACY_HOLD_URI`, `PICKUP_CODE` chỉ khớp phiếu giữ chỗ, `STUDENT_CODE` khách lẻ) + `LendingRepository.findStudentCodeByQrOrPickup`, và `SecurityHeaders` `Permissions-Policy: camera=(self)`. Trước triển khai, toàn bộ Flyway được hợp nhất theo quy ước 2 thư mục Chẵn/Lẻ `db/migration/schema/` (DDL lẻ `V1..V19`) và `db/migration/seed/` (DML chẵn `V2..V18`). |

### Quy tắc Clean Code & Phân tầng (`[TARGET]`)

- **Controller mỏng**: Chỉ đảm nhận ánh xạ HTTP, xác thực `@Valid` và ủy quyền cho lớp Service. Tuyệt đối không viết SQL hay logic nghiệp vụ trong Controller.
- **Chỉ dùng Constructor Injection**: Các bean Spring một constructor bỏ `@Autowired` dư thừa; cấm dùng field injection.
- **Thời gian xác định (Deterministic Time)**: Mọi ranh giới ca học, hạn giữ chỗ, đếm ngược lượt mượn và tự động giải phóng chỗ đều tiêm `java.time.Clock` chuẩn hóa theo `ZoneId.of("Asia/Ho_Chi_Minh")`.
- **Mã nguồn sạch**: Không magic number, không `System.out.println`, không dead code hay `TODO` stub; chỉ viết chú thích giải thích *lý do* bằng tiếng Anh.

---

## 2. Xử lý Đồng thời Thông lượng cao & Tối ưu Tài nguyên

### 2.1 Luồng ảo Java 25 (Virtual Threads — JEP 491)

- Kích hoạt qua `spring.threads.virtual.enabled=true`.
- **Lý do chọn Java 25 LTS**: **JEP 491** ("Synchronize Virtual Threads without Pinning") của OpenJDK cho phép các virtual thread nhả carrier thread ngay cả bên trong khối `synchronized` của thư viện JDBC/connection pool truyền thống, triệt tiêu tình trạng nghẽn carrier thread khi lưu lượng check-in và mượn pin tăng đột biến.
- **Không bóp hiệu năng giả tạo**: Hust Power tuyệt đối không dùng `Thread.sleep` hay giới hạn CPU/RAM nhân tạo; hiệu năng cao đạt được nhờ handler ngắn gọn, SQL tối ưu và bộ nhớ đệm nhiều tầng.

### 2.2 Giới hạn HikariCP Pool & Vệ sinh Giao dịch

Tăng kích thước HikariCP bằng với số lượng Virtual Thread sẽ làm suy giảm nghiêm trọng hiệu năng PostgreSQL do chuyển đổi ngữ cảnh và tranh chấp khóa. Hust Power tính kích thước pool chặt chẽ theo năng lực PostgreSQL `(DB_CPU_Cores * 2) + Effective_Spindle_Count`:

```yaml
spring:
  threads:
    virtual:
      enabled: true
  datasource:
    hikari:
      maximum-pool-size: 16
      minimum-idle: 4 # mặc định application.yml; compose.yaml đặt HIKARI_MINIMUM_IDLE=16
      connection-timeout: 3000
      leak-detection-threshold: 5000 # ngưỡng phát hiện rò rỉ cho dev/test
  jpa:
    open-in-view: false
    hibernate:
      ddl-auto: validate
```

- **`open-in-view: false`** (`[EXISTS]`): Ngăn giữ kết nối JDBC khan hiếm xuyên suốt quá trình render/serialize JSON.
- **Phạm vi `@Transactional` cực ngắn**: Giao dịch chỉ bọc các thao tác SQL cục bộ (tuyệt đối không gọi HTTP ra ngoài bên trong transaction).
- **Hàng rào phiên PostgreSQL**: Áp dụng `idle_in_transaction_session_timeout = 15s` và `lock_timeout = 3s` để các client treo không làm kẹt hàng dữ liệu tồn kho.

---

## 3. Di trú Flyway trên PostgreSQL 18.7, SQL Chống Race Condition & Chỉ mục (`[TARGET]`)

### 3.1 Kỷ luật Flyway Chẵn/Lẻ Hai Thư mục & Bất biến (`12.11.0`, `schema/V1` + `seed/V2`)

- Spring Boot 4.x tách Flyway sang `spring-boot-starter-flyway`, kết hợp `org.flywaydb:flyway-database-postgresql:12.11.0` để hỗ trợ đầy đủ cú pháp PostgreSQL 18 và cấu hình `spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed`.
- **Quy ước Hai Thư mục Chẵn/Lẻ**:
  - `db/migration/schema/` (phiên bản lẻ `V1, V3, V5...`, chỉ chứa DDL): `schema/V1__init_schema.sql` hợp nhất toàn bộ `20` bảng, ràng buộc `CHECK`, khóa ngoại, `27` chỉ mục từng phần/duy nhất/bao phủ `INCLUDE` tường minh, và `ai_config.guest_chat_enabled BOOLEAN NOT NULL DEFAULT FALSE`; `schema/V3__hardening_constraints.sql` bổ sung chỉ mục duy nhất từng phần `ux_power_loans_active_battery` (nâng tổng lên `28` chỉ mục) và `5` ràng buộc `CHECK` thứ tự thời gian (`chk_class_shifts_time_order`, `chk_desk_sessions_time_order`, `chk_power_holds_time_order`, `chk_power_loans_time_order`, `chk_user_refresh_tokens_time_order`).
  - `db/migration/seed/` (phiên bản chẵn `V2, V4, V6...`, chỉ chứa DML): `seed/V2__seed_initial_data.sql` nạp `14` tòa nhà (`4` kích hoạt `D9`/`TQB`/`D4`/`TC` + `10` ngữ cảnh), `5` ca học `class_shifts`, `17` phòng `rooms`, `287` bàn `desks` (toàn bộ `CENTER_NO_OUTLET` gắn `extension_cord_recommended = TRUE`), `288` cổng `outlet_ports`, `1` `desk_session`, `5` quầy `lending_counters` (`TQB-T4 = 0/10`), `46` viên pin `battery_units` (dùng pin `-07` `CHARGING` để giữ nguyên số lượng `AVAILABLE`), `1` `staff_users` + `13` `app_users` mang sentinel `!BOOTSTRAP_PENDING!`, `3` `power_holds`, `4` `power_loans`, `4` `desk_reports`, `ai_config(id=1, guest_chat_enabled=FALSE)`, và `rtk_stats(id=1)`.
- **Quy tắc bất biến**: Sau giai đoạn hợp nhất tiền triển khai, mọi tệp `V<N>__*.sql` đã áp dụng đều bất biến tuyệt đối (không sửa hoặc đổi tên): thay đổi DDL tiến theo phiên bản lẻ (`schema/V5`, `V7`, `V9`, `V11`, `V13`, `V15`, `V17`, `V19` với `schema/V19` gỡ bỏ hoàn toàn bảng tạm OAuth/OIDC cũ, các cột đăng nhập ngoài trên `app_users` và ràng buộc chỉ còn `'LOCAL'`), còn dữ liệu seed/backfill tiến theo phiên bản chẵn (`seed/V6`, `V10`, `seed/V14` đặt `email_verified = TRUE` cho tài khoản cũ và `seed/V18` dọn dẹp các bản ghi chỉ dùng đăng nhập ngoài trước khi áp `V19`).

### 3.2 Mẫu Thiết kế Chống Oversell (Triệt tiêu TOCTOU)

Nghiêm cấm mẫu đọc-kiểm-tra-rồi-ghi trên Java (`findById` -> `if (available > 0)` -> `save`) đối với tồn kho pin, dây nối dài và cổng ổ cắm.

1. **Cập nhật có điều kiện nguyên tử một câu lệnh (Giữ chỗ nhanh, Check-in, Xuất kho, Gia hạn)**:
   Dưới mức cô lập `READ COMMITTED` của PostgreSQL, Hust Power thực thi câu lệnh cập nhật nguyên tử duy nhất:

   ```sql
   UPDATE lending_counters
   SET available_batteries = available_batteries - 1
   WHERE id = :counterId
     AND available_batteries > 0
   RETURNING available_batteries;
   ```

   PostgreSQL khóa hàng tương ứng và đánh giá lại điều kiện `WHERE available_batteries > 0` sau khi giao dịch đồng thời trước đó commit, đảm bảo **tồn kho không bao giờ âm** (cộng thêm tầng bảo vệ `CHECK (available_batteries >= 0)`). Cơ chế tương đương bảo vệ `available_extension_cords > 0` và `free_ports >= :portCount`.
2. **Bộ dọn dẹp Định kỳ Không khóa chéo (`FOR UPDATE SKIP LOCKED`)**:
   Tác vụ nền xử lý hết hạn giữ chỗ 5 phút (`status = 'HELD' AND expires_at < :now`) hoặc giải phóng bàn giảng đường khi hết ca gom lô bản ghi mà không làm nghẽn yêu cầu từ sinh viên:

   ```sql
   SELECT id, counter_id, need_extension_cord
   FROM power_holds
   WHERE status = 'HELD' AND expires_at < :now
   ORDER BY id ASC
   LIMIT 100
   FOR UPDATE SKIP LOCKED;
   ```

3. **Thứ tự Khóa Xác định (`ORDER BY id ASC`)**:
   Các nghiệp vụ chạm nhiều hàng (đổi pin `swap`, chuyển từ giữ chỗ sang cho mượn `hold -> loan`, rời bàn `leave` kèm cập nhật phiên) luôn khóa các hàng theo thứ tự `id` tăng dần để triệt tiêu deadlock.

### 3.3 Chỉ mục Từng phần & Chỉ mục Bao phủ (`INCLUDE`)

- **Chỉ mục từng phần (Partial Indexes)**: Các chỉ mục gọn nhẹ nằm trọn trong bộ nhớ đệm cho tập dữ liệu đang hoạt động (`WHERE status IN ('HELD', 'ACTIVE')`, `WHERE status = 'HELD'`, `WHERE status = 'ACTIVE'`), kết hợp chỉ mục duy nhất từng phần giới hạn mỗi `student_code` tối đa `1` giữ chỗ, `1` lượt mượn pin và `1` phiên bàn học đang mở.
- **Chỉ mục bao phủ (`INCLUDE`)**: Gắn các cột đọc thường xuyên vào chỉ mục tra cứu phòng/bàn/quầy/ổ cắm (`schema/V1` + `[TARGET]` `schema/V5__performance_indexes.sql` với `idx_outlet_ports_desk_cover`, `idx_power_loans_active_counter_checkout`, `idx_power_holds_active_qr_lower`) để PostgreSQL 18.7 phục vụ truy vấn nóng bằng **Index-Only Scan** (được kiểm chứng bằng `EXPLAIN (ANALYZE, BUFFERS)`).
- **Tối ưu SQL & Sweeper Round 11 (`[TARGET]`)**: Đẩy điều kiện lọc `buildingId` trước bước tổng hợp trong `TopologyQueryRepository` và `DeskMutationRepository`, thay 16 subquery vô hướng trong `AdminRepository.OVERVIEW_SQL` bằng các CTE `FILTER (WHERE ...)`, gom lô giải phóng cổng theo giới hạn `ROW_NUMBER()` từng bàn trong `DeskAutoResetSweeper`, và hợp nhất truy vấn phân tích trong `ai-service/app/services/usage_service.py`.

---

## 4. Bộ nhớ đệm Đa tầng, ETag & Nén Dữ liệu (`[TARGET]`)

| Tầng | Công nghệ | Cơ chế & Làm mới dữ liệu |
| --- | --- | --- |
| **Bộ nhớ đệm Trong RAM** | `spring-boot-starter-cache` + `CaffeineCacheManager` đồng bộ (`Caffeine 3.3.1`) | Cấu hình trong `application.yml` và `CacheConfig` cho `buildings`, `shifts`, `rooms`, `counters` (`maximumSize=1000`, `expireAfterWrite=60s`, `setAllowNullValues(false)`, `recordStats()`); tự động `@CacheEvict` ngay khi có check-in/rời chỗ/báo cáo hoặc biến động tồn kho quầy. |
| **Bộ nhớ đệm HTTP có điều kiện** | `ShallowEtagHeaderFilter` | Áp dụng cho các route GET đọc công khai `/api/v1/**` (bỏ qua mọi đường dẫn động/nhạy cảm `/api/v1/auth/**`, `/api/v1/student/**`, `/api/v1/staff/**`, `/api/v1/admin/**` vốn gắn `Cache-Control: no-store`; các endpoint công khai trả `CacheControl.noCache().cachePrivate()` -> `Cache-Control: no-cache, private` để luôn tái xác thực với máy chủ nguồn), phát sinh header `ETag` và trả `304 Not Modified` khi dữ liệu không đổi. |
| **Nén Phản hồi** | `server.compression.enabled=true` + Nginx `gzip on` | Nén JSON (`application/json`, `application/problem+json`) và tài nguyên tĩnh. |
| **Triệt tiêu Truy vấn N+1** | Spring Data JPA DTO projections & `@EntityGraph` | Repository trả về Java `record` projection chuyên biệt; cấm serialize trực tiếp JPA Entity. |

---

## 5. Bảo mật, Phân quyền RBAC Hợp nhất, Chống IDOR & Giới hạn Tần suất (`[EXISTS]`)

### 5.1 Xác thực & Tách bạch 3 Vai trò (`Spring Security 7.2.0`)

- **Đọc công khai & Điểm vào Xác thực**: `GET /api/health`, `GET /actuator/health`, `GET /api/v1/topology/**`, `GET /api/v1/rooms/**`, `GET /api/v1/counters/**`, `GET /api/v1/shifts/current`, `GET /api/v1/lending/policy`, `GET /api/v1/auth/session`, `GET /api/v1/auth/providers`, cùng `POST /api/v1/auth/{login,register,verify-email,resend-verification,forgot-password,reset-password,refresh,logout,staff-login}`. Các route đã xác thực chung gồm `GET/PATCH /api/v1/auth/me`, `POST/DELETE /api/v1/auth/me/avatar` và `POST /api/v1/auth/change-password`.
- **JWT HS256 RFC 7519, Xoay vòng Refresh, Xác minh Email HUST & Kiểm tra DB (`TokenService`, `RefreshTokenService`, `EmailVerificationService`, `AuthController`, `BearerAuthFilter`)**:
  - `POST /api/v1/auth/login` xác thực `app_users` (kèm nhánh dự phòng `staff_users`) bằng `BCryptPasswordEncoder(10)`, kiểm tra mật khẩu trước (`401 INVALID_CREDENTIALS` nếu sai) rồi kiểm tra `email_verified` cho `ROLE_STUDENT` (`403 EMAIL_NOT_VERIFIED` nếu chưa xác minh), cấp JWT truy cập 3 phần HS256 RFC 7519 (`HUST_POWER_SESSION`, `HttpOnly`, `Path=/`, TTL `15m`) + JWT làm mới (`HUST_POWER_REFRESH`, `HttpOnly`, `Path=/api/v1/auth`, TTL `7d`), lưu SHA-256 hash vào `user_refresh_tokens` và trả `{ token, expiresAt, user }` (`Cache-Control: no-store`).
  - `POST /api/v1/auth/register` bắt buộc MSSV HUST (`@HustStudentCode`: `^20[1-3][0-9]{5}$`) và email thuộc `HUST_POWER_ALLOWED_EMAIL_DOMAINS` (mặc định `sis.hust.edu.vn`, trả `400 INVALID_HUST_EMAIL_DOMAIN` nếu sai miền), khóa hàng ứng viên theo `ORDER BY id ASC` để ghi đè an toàn bản ghi chưa xác minh đã hết hạn token (trả `201` đồng nhất chống liệt kê tài khoản nếu đã xác minh/còn token hiệu lực), lưu `email_verified = FALSE`, phát sinh `SHA-256` token 32-byte TTL `24h` trong `email_verification_tokens`, gửi email liên kết `/verify-email?token=...` và trả `201 Created` (`pendingVerification: true`, **không** cấp JWT/cookie).
  - `POST /api/v1/auth/verify-email` (chỉ POST, chống prefetch của trình quét mail) xác thực token một lần qua khóa bi quan `PESSIMISTIC_WRITE`, bật `email_verified = TRUE` và trả `200 { verified: true }` (hoặc `400 EMAIL_VERIFICATION_INVALID`). `POST /api/v1/auth/resend-verification` giới hạn tần suất theo cả IP và định danh (`AuthRateLimiter`) và luôn trả `200 OK` chống liệt kê tài khoản. `TokenCleanupSweeper` dọn token hết hạn và tài khoản sinh viên chưa xác minh quá hạn không còn token hiệu lực.
  - `POST /api/v1/auth/forgot-password` & `POST /api/v1/auth/reset-password` (`PasswordResetController`, `PasswordResetService`, `PasswordResetMailService`, `JdkSmtpMailSender`): `forgot-password` bỏ qua âm thầm tài khoản chưa xác minh email (`200 OK` đồng nhất), tạo mã 8 ký tự TTL `15` phút (lưu SHA-256 trong giao dịch `REQUIRES_NEW` ngắn *trước khi* mở socket SMTP; nếu gửi SMTP lỗi `503 MAIL_DELIVERY_FAILED` sẽ thu hồi mã trong `REQUIRES_NEW` khác), trả về `200 OK` đồng nhất chống liệt kê tài khoản và chặn cứng chế độ `sandbox` / `sandboxPreviewCode` khi profile `prod` bật. `reset-password` so sánh SHA-256 hằng thời gian `MessageDigest.isEqual` trong `REQUIRES_NEW` (tăng `attempts` khi nhập sai và khóa ở lần thứ `5`), giữ nguyên khoảng trắng đầu/cuối của `newPassword`, cập nhật `BCrypt`, tắt `must_set_password`, tăng `token_version`, thu hồi toàn bộ `user_refresh_tokens` và cache token.
  - `POST /api/v1/auth/refresh` xoay vòng refresh token nguyên tử và thu hồi toàn bộ `family_id` nếu phát hiện tái sử dụng (replay).
  - `POST /api/v1/auth/logout` thu hồi họ refresh token, tăng `app_users.token_version`, thu hồi `jti` trong Caffeine và xóa cả hai cookie `HUST_POWER_SESSION` & `HUST_POWER_REFRESH` (`204 No Content`).
  - `GET /api/v1/auth/me` và `BearerAuthFilter` đối chiếu trạng thái `enabled`, `role` và `token_version` trực tiếp từ PostgreSQL qua `appUserRepository.findAccountByUsername(...)` (từ chối mọi token `am="student_session"` với mã `401` và từ chối JWT của tài khoản `app_users` đã bị xóa).
  - `StaffBootstrapInitializer` chỉ nạp mật khẩu lần đầu khi tài khoản chưa có hash BCrypt hợp lệ (`!BOOTSTRAP_PENDING!`) qua `HUST_POWER_STUDENT_PASSWORD` (khi `HUST_POWER_DEMO_SEED_AUTH_ENABLED=true`), `HUST_POWER_STAFF_PASSWORD` và `HUST_POWER_ADMIN_PASSWORD` mà không bao giờ ghi đè mật khẩu đã đổi khi khởi động lại (báo lỗi fail-fast ở `prod` nếu `admin_hust` chưa có hash hợp lệ và biến môi trường trống), đồng thời vô hiệu hóa các tài khoản seed chưa cấu hình khi `HUST_POWER_DEMO_SEED_AUTH_ENABLED=false`. `matchesUsableHash(...)` từ chối sạch `!BOOTSTRAP_PENDING!` (`401`) mà không phát sinh cảnh báo `BCryptPasswordEncoder`.
- **Endpoint Sinh viên** (`/api/v1/student/desks/**`, `/api/v1/student/holds/**`, `/api/v1/student/loans/**`, `/api/v1/student/active-desk`, `/api/v1/student/lending-status`, cùng các alias `/api/v1/desks/**`, `/api/v1/holds/**`, `/api/v1/loans/**`, `/api/v1/students/**`):
  Yêu cầu `hasAnyRole("STUDENT", "ADMIN")` qua cookie/Bearer (hoặc `X-Student-Code` hợp lệ ở luồng tương thích ngược); chưa xác thực trả `401`, vai trò `ROLE_STAFF` trả `403`. `StudentIdentityResolver` cưỡng chế kiểm tra phạm vi IDOR (`403 FORBIDDEN_STUDENT_SCOPE`).
- **Quầy trực Nhân viên (`/api/v1/staff/**`)**:
  Yêu cầu `hasAnyRole("STAFF", "ADMIN")` (`ROLE_STUDENT` nhận `403`). Khóa ký đọc từ `HUST_POWER_AUTH_SECRET` (bắt buộc `>= 32` ký tự ở `prod` kèm fail-fast khi khởi động; tự sinh bằng `SecureRandom` ở dev/demo cục bộ). Mọi phản hồi auth/staff/admin đều gắn `Cache-Control: no-store`.
- **Bảng điều khiển Quản trị (`/api/v1/admin/**`)**:
  Chỉ cho phép `hasRole("ADMIN")` (`ROLE_STUDENT` và `ROLE_STAFF` nhận `403`). Cưỡng chế `409 DUPLICATE_USER` khi trùng username/`studentCode`, chặn tự khóa hoặc tự hạ quyền, và bảo vệ tài khoản admin hoạt động cuối cùng (`409 INVALID_STATE_TRANSITION`). `SecurityConfig` cấu hình CORS từ `HUST_POWER_CORS_ALLOWED_ORIGINS`.

### 5.2 Giới hạn Tần suất Token-Bucket (`Bucket4j 8.23.0` + `Caffeine`)

- Sử dụng `com.bucket4j:bucket4j_jdk17-core:8.23.0` và `com.bucket4j:bucket4j_jdk17-caffeine:8.23.0` (CAS lock-free an toàn cho Virtual Threads).
- Giới hạn tần suất trên các endpoint ghi và xác thực theo IP khách hàng và `studentCode`, bao gồm `BucketGroup.PASSWORD_RESET` (`15` yêu cầu / `60s` mỗi IP cho `/forgot-password` và `/reset-password`).
- Khi vượt ngưỡng, trả HTTP `429 Too Many Requests` (`ProblemDetail` với `code: "RATE_LIMIT_EXCEEDED"`), kèm `Retry-After` và `X-RateLimit-Remaining`.

### 5.3 Kiểm tra Đầu vào, Chuẩn Lỗi RFC 9457 `ProblemDetail` & Header OWASP

- Mọi DTO yêu cầu cùng tham số header/truy vấn của sinh viên đều áp dụng `jakarta.validation` (`@Valid`, `@NotBlank`, `@Pattern`, `@Min`, `@Max`). Mọi lỗi ràng buộc hoặc ánh xạ dữ liệu — chẳng hạn header `X-Student-Code` sai định dạng, thiếu trường bắt buộc, `extendMinutes` không hợp lệ (ngoài `30 | 60`) hoặc `portCount` vượt ngưỡng — đều trả về **HTTP `400 Bad Request`** (`application/problem+json` với `code: "VALIDATION_ERROR"` và mảng `violations` tùy chọn).
- Mọi lỗi nghiệp vụ, bảo mật và kiểm tra hợp lệ đều trả về định dạng `application/problem+json` (`ProblemDetail`) với trường `code` bất biến để frontend tự dịch (không lộ stack trace, SQLState hay đường dẫn nội bộ).
- Spring Security phát đủ các header bảo mật: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()` và `Content-Security-Policy` (đồng bộ giữa `SecurityHeaders.java`, `frontend/nginx.security-headers.conf` và `ai-service/app/main.py` với `img-src 'self' data: blob: https://res.cloudinary.com;`, `worker-src 'self'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, kèm `Cache-Control: no-store` trên `/api/v1/ai/chat` và `/api/v1/ai/actions/*` để camera, Web Worker quét QR và ảnh đại diện Cloudinary chạy an toàn; `infra/nginx/vps-tls.conf` bật `http2 on;`, `client_max_body_size 4m;` và chặn `Host` không hợp lệ bằng `default_server`).

### 5.4 Chuỗi Lọc Request, Bảo mật, Rate-Limit & Cache Backend

```mermaid
flowchart LR
  Req["HTTP Request"] --> F1["TraceMethodFilter - Chặn TRACE 405"]
  F1 --> F2["NoStoreHeaderFilter - no-store cho auth/staff/admin/student"]
  F2 --> F3["RateLimitFilter - Bucket4j 7 Nhóm 429"]
  F3 --> F4["BearerAuthFilter - HS256 JWT + DB token_version"]
  F4 --> F5["ShallowEtagHeaderFilter - Weak ETag 304 + Gzip"]
  F5 --> Ctrl["Controller - @Valid & DTOs"]
  Ctrl --> Svc["Service + Caffeine Cache 60s"]
  Svc --> Repo["Repository - HikariCP max 16 + SKIP LOCKED"]
  Repo --> PG[("PostgreSQL 18.7")]
```

### 5.5 Vòng lặp ReAct AI & Chuỗi Xác nhận `pendingAction` Chống IDOR

```mermaid
sequenceDiagram
  autonumber
  actor User as "Người dùng Đã xác thực"
  participant UI as "AiAssistantDrawer"
  participant AI as "FastAPI ai-service"
  participant LLM as "9Router LLM Pool"
  participant DB as "PostgreSQL 18.7"
  participant SB as "Spring Boot Core"
  User->>UI: "Yêu cầu AI giữ pin 100W tại D9-T1"
  UI->>AI: "POST /api/v1/ai/chat (Bearer JWT / Cookie)"
  AI->>DB: "Xác thực token_version & nạp hội thoại"
  AI->>LLM: "Bước ReAct 1 (Tools + Snapshot Ca học)"
  LLM-->>AI: "Gọi tool create_hold_5m"
  AI->>AI: "Ký HMAC-SHA256 pendingAction (TTL 300s)"
  AI->>DB: "Lưu ai_messages (pending_action status=PENDING)"
  AI-->>UI: "SSE event: action (đã ẩn HMAC)"
  User->>UI: "Nhấn Xác nhận Hành động"
  UI->>AI: "POST /api/v1/ai/actions/confirm (actionId)"
  AI->>DB: "Kiểm tra chủ sở hữu + HMAC + PENDING -> EXECUTING"
  AI->>SB: "POST /api/v1/student/holds (Bearer JWT của Caller)"
  SB-->>AI: "201 HoldResponse"
  AI->>DB: "Chốt EXECUTED & ghi message tool"
  AI-->>UI: "200 Kết quả Hành động + stateChanged"
```

---

## 6. Máy Trạng thái Ca học 24 Giờ HUST (`Clock`, `Asia/Ho_Chi_Minh`)

Mọi logic xác định ca học và bộ dọn dẹp chạy theo múi giờ `ZoneId.of("Asia/Ho_Chi_Minh")` (`ICT`, UTC+7) trên 10 khung giờ nửa mở `[start, end)` không chồng lấn:

| Khung giờ `[start, end)` (ICT) | `code` | `active` | `nextShiftCode` | Hành vi Sweeper & `/api/v1/rooms` |
| --- | --- | --- | --- | --- |
| `06:45 – 09:15` | `CA_1` | `true` | `CA_2` | Ca 1 sáng (Tiết 1–3). |
| `09:15 – 09:20` | `BETWEEN_SHIFTS` | `false` | `CA_2` | Kích hoạt giải phóng bàn `CA_1` (`SKIP LOCKED`); giao diện xem trước `CA_2`. |
| `09:20 – 11:50` | `CA_2` | `true` | `SELF_STUDY` | Ca 2 sáng (Tiết 4–6). |
| `11:50 – 12:30` | `SELF_STUDY` | `true` | `CA_3` | Nghỉ trưa / tự học; giải phóng bàn giảng đường `CA_2` nhưng vẫn giữ `TQB` hoạt động. |
| `12:30 – 15:00` | `CA_3` | `true` | `CA_4` | Ca 3 chiều (Tiết 7–9). |
| `15:00 – 15:05` | `BETWEEN_SHIFTS` | `false` | `CA_4` | Kích hoạt giải phóng bàn `CA_3`; giao diện xem trước `CA_4`. |
| `15:05 – 17:35` | `CA_4` | `true` | `SELF_STUDY` | Ca 4 chiều (Tiết 10–12). |
| `17:35 – 17:45` | `BETWEEN_SHIFTS` | `false` | `SELF_STUDY` | Kích hoạt giải phóng bàn giảng đường `CA_4`; giao diện xem trước `SELF_STUDY` tối. |
| `17:45 – 21:30` | `SELF_STUDY` | `true` | `CA_1` | Tự học buổi tối tại thư viện và giảng đường mở (`TQB` T3–T5). |
| `21:30 – 06:45` | `BETWEEN_SHIFTS` | `false` | `CA_1` | Kích hoạt dọn dẹp cuối ngày lúc `21:30`; `GET /api/v1/rooms` bỏ trống `shiftCode` sẽ tự giải mã `nextShiftCode` (`CA_1`) kèm `previewNextShift: true`. |

---

## 7. Lưu ý OpenAPI, Cổng Lint Tĩnh & Chiến lược Kiểm thử (`[TARGET]`)

### 7.1 `springdoc-openapi-starter-webmvc-ui:3.2.1`

- Tương thích với Spring Boot `4.2.0` và Jackson 3 (`tools.jackson`).
- Khi chạy sau proxy ngược Nginx, cấu hình `server.request.header.forwarded.use-prefix=false` và `server.request.header.forwarded.strategy` (thay thế thuộc tính `server.forward-headers-strategy` đã lỗi thời).
- Do Swagger UI sử dụng script/style inline xung đột với `Content-Security-Policy` nghiêm ngặt, hãy tắt Swagger UI ở cấu hình production tăng cường (hoặc cô lập CSP riêng cho `/swagger-ui/**`) và xem `docs/*/03-api-and-database.md` là đặc tả tĩnh chuẩn.

### 7.2 Bộ Ba Công cụ Lint Tĩnh JDK 25 (`0 errors, 0 warnings`)

| Cổng kiểm tra | Plugin Maven & Engine | Phiên bản ghim | Ghi chú (Chỉ chạy lúc Build) |
| --- | --- | --- | --- |
| **Cảnh báo trình biên dịch** | `maven-compiler-plugin` | `3.16.0` | `<release>25</release>`, `-Xlint:all`, `-Xlint:-processing`, `-Werror`. |
| **Phong cách & Clean Code** | `maven-checkstyle-plugin` + `checkstyle` | `3.6.0` + `14.5.0` | Hỗ trợ đầy đủ ngữ pháp Java 25 (biến `_`, records, switch); `config/checkstyle/checkstyle.xml` với `0` vi phạm. |
| **Phân tích lỗi Bytecode** | `spotbugs-maven-plugin` + `spotbugs` | `4.10.5.0` + `4.10.5` | ASM `9.11+` cho **JDK 25 classfile major version 69**. Tránh `EI_EXPOSE_REP` bằng Java `record` DTO, `Instant` và `List.copyOf(...)`. |
| **Phân tích tĩnh Mã nguồn** | `maven-pmd-plugin` + `pmd-java` | `3.28.0` + `7.30.0` | Kiểm tra mã thừa, độ phức tạp, lỗi logic và đồng thời (`0` vi phạm). |

> **Lưu ý bản quyền Build-Time**: Checkstyle (`LGPL-2.1-or-later`) và SpotBugs (`LGPL-2.1`) chỉ chạy trong giai đoạn `mvn verify` và **không bao giờ được đóng gói** vào tệp `app.jar` khi chạy thực tế.

### 7.3 Chiến lược Kiểm thử (PostgreSQL Thực, Unit Test, Integration Test & Tranh chấp 50 Luồng)

- **Unit Tests (Surefire)**: Sử dụng `Clock.fixed` kiểm tra cả 10 khung ca học, các mốc chuyển giao biên (`09:14:59` -> `09:15:00` -> `09:20:00`), chuẩn hóa mã phòng, `TokenServiceTest` (JWT HS256 RFC 7519 + Base64url không padding + bảo vệ secret ở `prod`), `JdkSmtpMailSenderTest`, `PasswordResetMailServiceTest`, `PasswordResetServiceTest`, `SweeperUnitTest`, và `ProdSecurityGuardrailsTest`.
- **API & Security Integration Tests (Failsafe + Testcontainers)**: Sử dụng `@AutoConfigureRestTestClient` / `MockMvc` kết hợp `spring-boot-starter-security-test` xác minh `/login`, `/register`, `/verify-email`, `/resend-verification`, `/providers`, `/setup-password` (`403` cho `LOCAL`), `/forgot-password`, `/reset-password`, `/refresh`, `/logout`, `/me`, xoay vòng và thu hồi họ token `HUST_POWER_SESSION` + `HUST_POWER_REFRESH`, `401`, `403` RBAC/IDOR giữa `STUDENT`/`STAFF`/`ADMIN`, `/api/v1/admin/**`, `429` + `Retry-After` và `ProblemDetail` (`AuthJwtIT`, `EmailVerificationIT`, `PasswordResetIT`, `RateLimitIT`, `FlywaySchemaAndSeedIT`, `ProdFlywayCleanupIT`...).
- **Testcontainers `2.0.5` (`postgres:18.7-alpine3.24`)**: Sử dụng `spring-boot-testcontainers`, `testcontainers-postgresql:2.0.5`, `testcontainers-junit-jupiter:2.0.5` và lớp non-generic `org.testcontainers.postgresql.PostgreSQLContainer` (tuyệt đối không thay thế bằng H2).
- **Kiểm thử Chịu tải Đồng thời**: 50 luồng đồng thời tranh chấp viên pin cuối cùng (`1` HTTP `201`, `49` HTTP `409 Conflict`, tồn kho `== 0 >= 0`), kiểm thử tranh chấp check-in bàn học và đối chiếu kế hoạch truy vấn `EXPLAIN (ANALYZE, BUFFERS)`.

---

**Tài liệu liên quan**: [Quyết định Công nghệ](../TECH_STACK_DECISIONS.md) | [Định hướng Thiết kế](../DESIGN_DIRECTION.md) | [Nguồn Nghiên cứu Round 3](../research/ROUND3_SOURCES.md)
