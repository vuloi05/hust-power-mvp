<!-- cspell:words onnx -->
# 05 — Ngăn xếp Docker Compose, Triển khai VPS Production & Kịch bản Demo (`docs/vi/05-docker-demo-runbook.md`)

**Điều hướng**: [README](../../README.md) | [01. Đặc tả Sản phẩm](01-product-specification.md) | [02. Kiến trúc & Backend](02-architecture-and-backend.md) | [03. API & Cơ sở dữ liệu](03-api-and-database.md) | [04. Giao diện 3D & Thiết kế](04-frontend-3d-and-design.md) | **05. Hướng dẫn Docker & Demo**

---

## 1. Ngăn xếp Docker Compose đã Ghim (`compose.yaml`, `name: hust-power`)

**Hust Power** sử dụng đặc tả Docker Compose hiện đại tại `D:\GitHub\hust-power-mvp` với tên dự án cố định `hust-power` (loại bỏ khóa `version:` đã lỗi thời) để toàn bộ container, mạng bridge (`hust-power-net`) và volume (`hust_power_pgdata`, `hust_power_m2_cache`) tách biệt hoàn toàn khỏi các dự án khác trên máy chủ. Các định danh nội bộ ở tầng mã nguồn (`vn.edu.hust.powerlink`, `powerlink-backend`, `powerLinkEnabled`, `--pl-*`) giữ nguyên để bảo toàn tương thích, trong khi toàn bộ Docker, cơ sở dữ liệu (`hust_power`), cookie (`HUST_POWER_SESSION`, `HUST_POWER_REFRESH`) và biến môi trường (`HUST_POWER_*`) được chuẩn hóa thống nhất theo `hust-power`.

### Image Nền tảng đã Ghim & Mã băm SHA256 Xác thực (`[EXISTS]`)

| Dịch vụ / Giai đoạn | Image & Tag Nền | Mã băm Docker Hub Index SHA256 | Người dùng Runtime |
| --- | --- | --- | --- |
| `db` | `postgres:18.7-alpine3.24` | `sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71` | `postgres` (SCRAM-SHA-256) |
| `backend` (build) | `maven:3.10.2-eclipse-temurin-25-alpine` | `sha256:6b11edc062a0d1e745276f1dc1b62074f9216d3bf26d9588671cd04771c2a41b` | giai đoạn biên dịch |
| `backend` (run) | `eclipse-temurin:25.0.5.1_2-jre-alpine-3.24` | `sha256:69c2a26e9894016e274c880fa542956d005b3755f84db765145185e87405bd89` | `appuser:appgroup` (non-root) |
| `ai-service` (run) | `python:3.12.16-slim-bookworm` | `sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64` | `appuser:appgroup` (non-root) |
| `frontend` (build) | `node:26.13.1-alpine3.24` | `sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5` | giai đoạn đóng gói |
| `frontend` (run) | `nginx:1.30.8-alpine3.24` | `sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3` | `nginx` (non-root, `cap_net_bind_service=+ep`) |
| `tls-proxy` (`prod`) | `nginx:1.30.8-alpine3.24` | `sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3` | `nginx` (`compose.prod.yaml`) |
| `frontend-dev` (`dev`) | `node:26.13.1-alpine3.24` | `sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5` | container phát triển |
| `backend-dev` (`dev`) | `maven:3.10.2-eclipse-temurin-25-alpine` | `sha256:6b11edc062a0d1e745276f1dc1b62074f9216d3bf26d9588671cd04771c2a41b` | container phát triển |
| `ai-service-dev` (`dev`) | `python:3.12.16-slim-bookworm` | `sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64` | container phát triển |

### 1.1 Sơ đồ Topology Docker Compose Local so với VPS Production

```mermaid
flowchart TB
  subgraph Local["Môi trường Local - compose.yaml (chỉ 127.0.0.1)"]
    LH["Cổng Loopback - 127.0.0.1:3000 / :8080 / :8000 / :5432"]
    LDev["Profile Dev - 127.0.0.1:5173 / :8081 / :8001"]
  end

  subgraph Prod["VPS Production - compose.prod.yaml"]
    Internet["HTTPS :443 / HTTP :80 Công khai - hustpower.id.vn"] --> TLS["tls-proxy nginx 1.30.8 + Certbot ACME"]
  end

  subgraph Net["Mạng Bridge hust-power-net - ports !reset trên Prod"]
    FE["frontend nginx :80 - Tĩnh + /api & /api/v1/ai"]
    BE["backend Spring Boot :8080"]
    AI["ai-service FastAPI :8000 - x-ai-environment tối thiểu"]
    DB[("db PostgreSQL 18.7 :5432 - chỉ expose nội bộ trên Prod")]
    Vol[("hust_power_pgdata + backup-db.sh / restore-db.sh")]
  end

  LH --> FE
  LH --> BE
  LH --> AI
  LH --> DB
  TLS -->|"/"| FE
  TLS -->|"/api/ & /actuator/health"| BE
  TLS -->|"/api/v1/ai/* SSE"| AI
  FE --> BE
  FE --> AI
  BE --> DB
  AI --> DB
  DB --- Vol
```

---

## 2. Cấu hình Môi trường & Hệ thống Cổng Tiêu chuẩn (`.env.example`)

### Bảng Ánh xạ Cổng Tiêu chuẩn & Cô lập DB

Cổng host và container dùng giá trị tiêu chuẩn (`5432`, `3000`, `8080`, `8000`, `5173`) trên local trong `compose.yaml`, trong khi `compose.prod.yaml` áp dụng `ports: !reset []` + `expose: ["5432"]` trên `db` khi chạy VPS:

| Biến môi trường | Giá trị mặc định (`.env.example`) | Cổng đích trong Container | Mục đích |
| --- | --- | --- | --- |
| `POSTGRES_PORT` | `5432` | `5432` | PostgreSQL `18.7` (`hust_power`, `ports: !reset []` trong `compose.prod.yaml`) |
| `BACKEND_PORT` | `8080` | `8080` | Spring Boot runtime (`ports: !reset []` trong `compose.prod.yaml`) |
| `BACKEND_DEV_PORT` | `8081` | `8080` | Maven `spring-boot:run` (`--profile dev`) |
| `AI_SERVICE_PORT` | `8000` | `8000` | Python FastAPI `ai-service` (`ports: !reset []` trong `compose.prod.yaml`) |
| `AI_SERVICE_DEV_PORT` | `8001` | `8000` | Uvicorn `--reload` AI dev loop (`--profile dev`) |
| `FRONTEND_PORT` | `3000` | `80` | Nginx SPA tĩnh + proxy `/api` & `/api/v1/ai` (`ports: !reset []` trong `prod`) |
| `FRONTEND_DEV_PORT` | `5173` | `5173` | Máy chủ Vite HMR (`--profile dev`) |

> **Vệ sinh Bí mật**: `.env` bị loại trừ hoàn toàn khỏi git; tuyệt đối không mở đọc, in ra màn hình hay commit `.env`, `*.pem`, `*.key`. Sao chép `.env.example` sang `.env` (`cp .env.example .env`) và sinh giá trị bí mật CSPRNG cục bộ trước khi khởi chạy Docker.

### Bảng Tham chiếu Đầy đủ `.env.example` (`65` Biến nền tảng + Tự động nhận Khóa AI động)

| Biến môi trường | Mặc định Local (`.env.example`) | Khuyến nghị VPS Production (`compose.prod.yaml`) | Mục đích |
| --- | --- | --- | --- |
| `POSTGRES_DB` | `hust_power` | `hust_power` | Tên cơ sở dữ liệu PostgreSQL |
| `POSTGRES_USER` | `hust_power` | `hust_power` | Tài khoản PostgreSQL SCRAM-SHA-256 |
| `POSTGRES_PASSWORD` | `change_me_local_dev_only` | Chuỗi CSPRNG mạnh (`openssl rand -hex 32`) | Mật khẩu DB bắt buộc |
| `POSTGRES_PORT` | `5432` | Chỉ mở nội bộ (`ports: !reset []`) | Cổng PostgreSQL trên host (`5432:5432` local) |
| `BACKEND_PORT` | `8080` | Chỉ mở nội bộ (`ports: !reset []`) | Cổng HTTP backend trên host |
| `BACKEND_DEV_PORT` | `8081` | Không dùng ở `prod` | Cổng `backend-dev` trên host |
| `SPRING_PROFILES_ACTIVE` | `docker` | `prod` (cưỡng chế bởi `compose.prod.yaml`) | Profile Spring Boot đang chạy |
| `FRONTEND_PORT` | `3000` | Chỉ mở nội bộ (`ports: !reset []`) | Cổng HTTP Nginx trên host |
| `FRONTEND_DEV_PORT` | `5173` | Không dùng ở `prod` | Cổng Vite HMR trên host |
| `HUST_POWER_PUBLIC_URL` | `http://localhost:3000` | `https://<tên-miền>` | URL công khai chuẩn của hệ thống |
| `HUST_POWER_CORS_ALLOWED_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173,https://hustpower.id.vn` | `https://<tên-miền>` | Danh sách origin CORS phân tách dấu phẩy |
| `HUST_POWER_FORWARDED_STRATEGY` | `web-server` | `web-server` | Chiến lược đọc header proxy chuyển tiếp |
| `HUST_POWER_INTERNAL_PROXIES` | Regex RFC 1918 + `127.0.0.1` | Regex dải mạng bridge Docker / proxy tin cậy | Proxy nội bộ cho Tomcat `RemoteIpValve` |
| `HUST_POWER_AUTH_SECRET` | *(rỗng -> backend tự sinh `SecureRandom`, `/admin/ai` & AI chat không khả dụng)* | Bắt buộc CSPRNG `>= 32` ký tự (bắt buộc cho `/admin/ai` & AI chat) | Khóa ký HS256 JWT & state HMAC dùng chung (`backend` + `ai-service`) |
| `HUST_POWER_JWT_ISSUER` | `hust-power` | `hust-power` | Trường `iss` trong JWT RFC 7519 |
| `HUST_POWER_JWT_ACCESS_TTL_MINUTES` | `15` | `15` | Thời hạn Access JWT & `HUST_POWER_SESSION` |
| `HUST_POWER_JWT_REFRESH_TTL_DAYS` | `7` | `7` | Thời hạn Refresh JWT & `HUST_POWER_REFRESH` |
| `HUST_POWER_COOKIE_SECURE` | `auto` | `true` (cưỡng chế trong `compose.prod.yaml`) | Cờ `Secure` của cookie phiên |
| `HUST_POWER_COOKIE_SAME_SITE` | `Lax` | `Lax` | Chính sách `SameSite` của cookie |
| `HUST_POWER_ALLOWED_EMAIL_DOMAINS` | `sis.hust.edu.vn` | `sis.hust.edu.vn` (hoặc `sis.hust.edu.vn,hust.edu.vn`) | Danh sách tên miền email HUST hợp lệ |
| `HUST_POWER_EMAIL_VERIFICATION_TTL_HOURS` | `24` | `24` | Thời hạn hiệu lực mã/liên kết xác minh email (giờ) |
| `HUST_POWER_STUDENT_PASSWORD` | *(rỗng -> khóa `!BOOTSTRAP_PENDING!`)* | Bỏ qua khi `demoSeedAuthEnabled=false` | Nạp mật khẩu các tài khoản sinh viên seed khi chưa khởi tạo và bật `demoSeedAuthEnabled=true` |
| `HUST_POWER_STAFF_PASSWORD` | *(rỗng -> khóa `!BOOTSTRAP_PENDING!`)* | Mật khẩu mạnh nếu tài khoản staff còn pending | Nạp mật khẩu các tài khoản nhân viên quầy seed lần đầu |
| `HUST_POWER_ADMIN_PASSWORD` | *(rỗng -> khóa `!BOOTSTRAP_PENDING!`)* | **Bắt buộc** mật khẩu mạnh ở `prod` nếu đang pending | Nạp mật khẩu `admin_hust` lần đầu |
| `HUST_POWER_DEMO_SEED_AUTH_ENABLED` | `false` | `false` (cưỡng chế trong `compose.prod.yaml`) | Bật/tắt đăng nhập tài khoản sinh viên seed mặc định |
| `HUST_POWER_SCHEDULER_ENABLED` | `true` | `true` | Bật bộ quét giữ chỗ/hết ca/quá hạn |
| `HUST_POWER_RATE_LIMIT_ENABLED` | `true` | `true` | Bật giới hạn tần suất Bucket4j `429` |
| `HUST_POWER_MAX_RESTOCK_DELTA` | `50` | `50` (trong khoảng `1..500`) | Giới hạn tối đa số pin/dây thêm mỗi lần nhập kho |
| `HUST_POWER_MAX_LOAN_DURATION_MINUTES` | `120` | `120` (trong khoảng `60..480`) | Trần thời lượng mượn tối đa mặc định trước khi cấu hình qua `/admin` |
| `HUST_POWER_LOAN_EXTENSION_WINDOW_MINUTES` | `5` | `5` | Cửa sổ phút cuối trước `dueAt` cho phép gia hạn `+30m`/`+60m` |
| `HUST_POWER_LOAN_REMINDER_MINUTES` | `5` | `5` | Số phút trước `dueAt` hiển thị nhắc nhở sắp hết hạn |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | *(rỗng trong `.env.example`)* | Thông tin Cloudinary (`backend` dùng riêng) | Kích hoạt tải ảnh đại diện `/profile` lên Cloudinary (tự dự phòng khi rỗng) |
| `HUST_POWER_CLOUDINARY_FOLDER` | *(rỗng -> `powerlink/<envTag>/avatars`)* | Tùy chọn ghi đè (ví dụ `powerlink/prod/avatars`) | Thư mục đích trên Cloudinary cho ảnh đại diện đã nén WebP/JPEG |
| `HUST_POWER_MAIL_MODE` | `disabled` | `smtp` (qua `HUST_POWER_PROD_MAIL_MODE`; cấm `sandbox` ở `prod`) | Chế độ gửi mã đặt lại mật khẩu (`disabled \| sandbox \| smtp`) |
| `HUST_POWER_SMTP_HOST` | *(rỗng)* | Máy chủ SMTP relay | Host SMTP cho `JdkSmtpMailSender` thuần JDK 25 |
| `HUST_POWER_SMTP_PORT` | `587` | `587` (`STARTTLS`) hoặc `465` (TLS ngầm định) | Cổng SMTP kết nối (`1..65535`) |
| `HUST_POWER_SMTP_USERNAME` | *(rỗng)* | Tên đăng nhập tài khoản SMTP | Tài khoản xác thực SMTP `AUTH PLAIN` / `AUTH LOGIN` |
| `HUST_POWER_SMTP_PASSWORD` | *(rỗng)* | Mật khẩu ứng dụng / secret SMTP | Mật khẩu xác thực SMTP |
| `HUST_POWER_SMTP_FROM` | `no-reply@hustpower.id.vn` | Địa chỉ người gửi đã xác minh | Địa chỉ header `From` của email khôi phục mật khẩu |
| `HUST_POWER_SMTP_STARTTLS` | `true` | `true` (cổng `587`) | Bắt buộc nâng cấp kết nối bằng `STARTTLS` |
| `HUST_POWER_SMTP_TLS` | `false` | `false` (`true` nếu dùng TLS ngầm định `465`) | Bật kết nối TLS trực tiếp từ đầu (`SSLSocketFactory`) |
| `HUST_POWER_DOMAIN` | `hustpower.id.vn` | `hustpower.id.vn` | Tên miền VPS chuẩn cho `compose.prod.yaml` & `vps-tls.conf` |
| `HUST_POWER_PROD_PUBLIC_URL` | `https://hustpower.id.vn` | `https://hustpower.id.vn` | Ghi đè URL công khai production trong `compose.prod.yaml` |
| `HUST_POWER_PROD_CORS_ALLOWED_ORIGINS` | `https://hustpower.id.vn,https://www.hustpower.id.vn` | `https://hustpower.id.vn,https://www.hustpower.id.vn` | Ghi đè danh sách CORS origin cho production |
| `AI_SERVICE_PORT` / `AI_SERVICE_DEV_PORT` | `8000` / `8001` | Chỉ mở nội bộ (`ports: !reset []`) | Cổng host của `ai-service` và `ai-service-dev` |
| `GROQ_MODEL` / `GROQ_MODEL_FALLBACK` | `openai/gpt-oss-120b` / `qwen/qwen3.8-27b` | Giữ nguyên hoặc chỉnh trong `/admin/ai` | Model Groq chính và dự phòng |
| `ORCAROUTER_MODEL` / `OPENROUTER_MODEL` (+ `_FALLBACK`) | `deepseek/deepseek-v4-flash-free` (`tencent/hy4-preview-free`) / `nvidia/nemotron-3-ultra-550b-a55b:free` | Giữ nguyên hoặc chỉnh trong `/admin/ai` | Model OrcaRouter / OpenRouter chính và dự phòng |
| `ORCAROUTER_API_URL` / `OPENROUTER_API_URL` | `https://api.orcarouter.ai/v1/chat/completions` / `https://openrouter.ai/api/v1/chat/completions` | Giữ nguyên | Endpoint chat completions của OrcaRouter & OpenRouter |
| `GROQ_REASONING_EFFORT_DEFAULT` | `medium` | `low \| medium \| high` | Mức độ reasoning mặc định của Groq |
| `GROQ_API_KEY`, `GROQ_API_KEYS`, `OPENROUTER_API_KEY`, `OPENROUTER_API_KEYS`, `ORCAROUTER_API_KEY`, `ORCAROUTER_API_KEYS` | *(rỗng trong `.env.example`)* | Khóa bí mật thật trong `.env` (khóa đơn hoặc danh sách phân tách dấu phẩy trong `*_API_KEYS`) | Tập khóa API đa nhà cung cấp được truyền tường minh vào `ai-service` qua `compose.yaml` (không dùng `env_file` để tránh lộ `SMTP_*`/`*_PASSWORD`) |

### Biến Ghi đè Bổ sung cho VPS Production & Runtime (`8` Biến)

| Biến môi trường | Mặc định | Mục đích |
| --- | --- | --- |
| `HUST_POWER_PROD_MAIL_MODE` | `smtp` | Thiết lập `HUST_POWER_MAIL_MODE` trong `compose.prod.yaml` (`smtp` hoặc `disabled`; cấm `sandbox` ở `prod`) |
| `HUST_POWER_SMTP_CONNECT_TIMEOUT_MS` | `5000` | Thời gian chờ kết nối socket SMTP theo ms (trần `30000`) |
| `HUST_POWER_SMTP_READ_TIMEOUT_MS` | `10000` | Thời gian chờ đọc phản hồi SMTP theo ms (trần `60000`) |
| `HUST_POWER_TLS_HTTP_PORT` | `80` | Cổng HTTP host mà `tls-proxy` lắng nghe trong `compose.prod.yaml` |
| `HUST_POWER_TLS_HTTPS_PORT` | `443` | Cổng HTTPS host mà `tls-proxy` lắng nghe trong `compose.prod.yaml` |
| `HUST_POWER_TLS_CERT_DIR` | `./infra/nginx/certs` | Thư mục host chứa `fullchain.pem` & `privkey.pem` (ví dụ `/etc/letsencrypt/live/<tên-miền>`) |
| `HUST_POWER_ACME_WEBROOT` | `./infra/nginx/certbot` | Thư mục webroot phục vụ `/.well-known/acme-challenge/` cho gia hạn Certbot |
| `HUST_POWER_REGISTRATION_ENABLED` | `true` | Bật/tắt `POST /api/v1/auth/register` và tab Đăng ký nhanh trên giao diện |

---

## 3. Tăng cường Bảo mật, Tinh chỉnh PostgreSQL 18 & Tối ưu JVM (`[EXISTS]`)

- **`[EXISTS]` Chạy Non-Root & SCRAM-SHA-256**: `db` chạy với `--auth-host=scram-sha-256 --auth-local=scram-sha-256` kèm cờ tinh chỉnh PostgreSQL 18 cho container (`shared_buffers=256MB`, `effective_cache_size=768MB`, `work_mem=16MB`, `maintenance_work_mem=128MB`, `max_connections=100`, `idle_in_transaction_session_timeout=15000`, `random_page_cost=1.1` cho volume SSD); `backend` chạy bằng `appuser:appgroup`; `frontend` chạy bằng `nginx`; mọi dịch vụ đều bật `security_opt: no-new-privileges:true`, `cap_drop: [ALL]`, `read_only: true` + `tmpfs` giới hạn và xoay vòng log JSON (`10m x 5`).
- **`[EXISTS]` Tối ưu JVM & Build-Time AppCDS**: `compose.yaml` cấu hình `JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75.0 -XX:+UseG1GC"` không bóp giới hạn CPU hay RAM nhân tạo, kết hợp `spring.threads.virtual.enabled=true` và `hikari.minimum-idle: 16` (giá trị dự phòng của `application.yml` là `4`). `backend/Dockerfile` giải nén JAR bằng `-Djarmode=tools extract` và tạo sẵn kho lớp AppCDS chỉ đọc lúc build (`-XX:ArchiveClassesAtExit=/app/app.jsa`, `chmod a+r`) chạy qua `-XX:SharedArchiveFile=/app/app.jsa` trong `ENTRYPOINT`, tương thích hoàn toàn với `read_only: true` và user non-root `uid=100`.
- **`[EXISTS]` Tăng cường Bảo mật Nginx & Ngữ cảnh Build Docker (`frontend/Dockerfile`, `.dockerignore`, `frontend/nginx.conf`, `frontend/nginx.security-headers.conf`, `infra/nginx/vps-tls.conf`)**:
  - `frontend` build từ ngữ cảnh thư mục gốc kho mã nguồn (`context: .`, `dockerfile: frontend/Dockerfile`, được `.dockerignore` gốc giới hạn vào `package.json`, `package-lock.json`, `packages/`, và `frontend/`, loại trừ hoàn toàn `Server/`, `.env*`, `backend/`, `ai-service/`, `e2e/` và `node_modules/`), biên dịch `@hust-power/qr-encoder` và `@hust-power/qr-decoder` trước khi chạy `tsc --noEmit`, `eslint --max-warnings=0` và `vite build`. Với `--profile dev`, `frontend-dev` mount `package.json`, `package-lock.json`, `./packages` và `./frontend` cùng các volume ẩn danh `node_modules` riêng và build hai gói QR trước khi khởi chạy Vite HMR.
  - `server_tokens off;`, đường dẫn đệm `/tmp/*_temp` cho non-root, `http2 on;` trên TLS listener, `upstream backend_pool` (`keepalive 32`) + HTTP/1.1 `Connection ""` (vẫn giữ `resolver 127.0.0.11 valid=10s ipv6=off;` + `$ai_service_upstream` động cho `/api/v1/ai/`) và `gzip on` cho JS, CSS, JSON, `application/problem+json`, SVG.
  - `Cache-Control: public, max-age=31536000, immutable` cho `/assets/*` và `Cache-Control: no-cache` cho `/index.html` cùng các route SPA.
  - `client_max_body_size 4m` (đáp ứng tải ảnh đại diện `<= 2MB`), chặn regex `(%5c|\\\\|%00)` (`400`), chuyển tiếp header (`X-Forwarded-For $remote_addr`, `X-Forwarded-Proto`), `proxy_hide_header` chống trùng lặp, và đầy đủ header OWASP (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy: camera=(self), microphone=(), geolocation=()`, `Content-Security-Policy` `'self'` với `img-src 'self' data: blob: https://res.cloudinary.com`).

---

## 4. Khởi chạy Một câu lệnh & Kiểm tra Smoke Sau khi Boot

```bash
cp .env.example .env
docker compose config
docker compose up -d --build --wait
```

Lệnh `docker compose up -d --build --wait` tự động chạy quy ước Flyway 2 thư mục Chẵn/Lẻ (`schema/V1`..`schema/V19` + `seed/V2`..`seed/V18`, cùng `prod/V8` khi bật profile `prod`: `21` bảng gồm `email_verification_tokens`, `28+` chỉ mục tường minh gồm `idx_desk_reports_open_expires` và `idx_email_verification_tokens_user_active`, `5` ràng buộc `CHECK` thứ tự thời gian, ràng buộc `chk_app_users_auth_provider` được `V19` thu hẹp về `'LOCAL'` cùng cột `email_verified`, `ai_config.guest_chat_enabled = FALSE`; `seed/V2__seed_initial_data.sql` + `seed/V6` + `seed/V10` + `seed/V14` + `seed/V18`: `14` tòa nhà HUST với `4` tòa kích hoạt, **`17` phòng học**, `5` ca học, **`287` bàn học**, **`288` cổng ổ cắm**, `1` phiên bàn đang mở, `5` quầy pin `100W` với `TQB-T4 = 0/10`, **`46` viên pin**, **`5` tài khoản nhân viên quầy + `counter_staff`**, **`6` sinh viên**, `admin_hust` mang sentinel `!BOOTSTRAP_PENDING!`, `3` lượt giữ chỗ, `4` lượt mượn mẫu, `4` phiếu `desk_reports` có `expires_at` 60 phút, giá trị mặc định `120` phút của `V11` cho `lending_settings`, và `V18` dọn sạch bản ghi chỉ dùng đăng nhập ngoài trước khi `V19` gỡ bỏ schema OAuth cũ).

### Các Lệnh Kiểm tra Nhanh Sau Khởi động

```bash
docker compose ps
docker compose exec -T backend id
docker compose exec -T ai-service id
docker compose exec -T frontend id
curl -i http://localhost:8080/api/health
curl -i http://localhost:8080/actuator/health
curl -i http://localhost:8000/api/v1/ai/health
curl -i http://localhost:3000/api/v1/ai/health
curl -i http://localhost:3000/api/v1/topology/buildings
curl -s http://localhost:3000/api/v1/counters
curl -sSI http://localhost:3000/ | grep -i permissions-policy
```

Kết quả kỳ vọng:

- `docker compose ps` hiển thị `healthy` cho cả `db`, `backend`, `ai-service` và `frontend`.
- Cả ba lệnh `id` xác nhận `uid != 0` (không chạy bằng quyền root).
- `/api/v1/ai/health` (trên cả `8000` và `3000`) chỉ trả về `{ "status": "UP", "service": "ai-service", "timestamp": "..." }` (không lộ tên nhà cung cấp, model hay số lượng key).
- `/api/v1/topology/buildings` qua `localhost:3000` trả về `ETag`, `gzip` (khi gửi `Accept-Encoding: gzip`) và các header bảo mật OWASP của Nginx.
- `http://localhost:3000/` và `http://127.0.0.1:3000/` trả về `Permissions-Policy: camera=(self), microphone=(), geolocation=()`.
- `/api/v1/counters` trả về đầy đủ 5 quầy (`D9-T1`, `TC-T1`, `D4-T1`, `TQB-T3`, `TQB-T4`).

### Bật Tài khoản Demo & Tính năng AI Sau Khi Cài đặt Mới

1. Trong `.env`, đặt `HUST_POWER_DEMO_SEED_AUTH_ENABLED=true`, điền `HUST_POWER_STUDENT_PASSWORD`, `HUST_POWER_STAFF_PASSWORD`, `HUST_POWER_ADMIN_PASSWORD`, và đặt chuỗi chung `HUST_POWER_AUTH_SECRET` (`>= 32` ký tự, bắt buộc cho `/admin/ai` và AI chat có xác thực).
2. Nếu trước đó đã khởi chạy stack bằng mặc định `.env.example` (khiến các tài khoản seed bị khóa tự động bởi guardrail), chạy `docker compose up -d --force-recreate` để `backend` và `ai-service` nạp lại `.env`, mở khóa lại các tài khoản `bootstrap_disabled` (giữ nguyên các tài khoản bị admin khóa chủ động) và dùng chung khóa ký JWT.

---

## 5. Kịch bản Demo Trực tiếp & Bộ Kiểm thử E2E (`[EXISTS]` Round 4–6)

### Tài khoản Seed Cục bộ (`seed/V2__seed_initial_data.sql`)

| Vai trò | Tên đăng nhập | Nguồn Mật khẩu (`.env`) | Phạm vi & Đường dẫn Trang chủ |
| --- | --- | --- | --- |
| **Sinh viên** (`STUDENT`) | `20235768`, `20225678`, `20219999`, `20235769`, `20215432`, `20245123` | `HUST_POWER_STUDENT_PASSWORD` (yêu cầu `HUST_POWER_DEMO_SEED_AUTH_ENABLED=true`) | `/map`, `/lending` (hoặc tự tạo mới qua Đăng ký nhanh xác minh email `@sis.hust.edu.vn`) |
| **Nhân viên quầy** (`STAFF`) | `staff_d9` (`D9-T1`), `staff_tc` (`TC-T1`), `staff_d4` (`D4-T1`), `staff_tqb3` (`TQB-T3`), `staff_tqb4` (`TQB-T4`), `counter_staff` (`D9-T1`) | `HUST_POWER_STAFF_PASSWORD` | `/staff`, `/staff/terminal` |
| **Quản trị viên** (`ADMIN`) | `admin_hust` | `HUST_POWER_ADMIN_PASSWORD` (bắt buộc ở `prod`) | `/admin/overview`, `/admin/buildings`, `/admin/users`, `/admin/reports`, `/admin/ai` + toàn quyền truy cập |

Mở `http://localhost:3000` hoặc `http://127.0.0.1:3000` (mặc định mở `/map` ở chế độ xem công khai chỉ đọc, trong khi `AiRobotTrigger` và `AiAssistantDrawer` chỉ xuất hiện sau khi đăng nhập thành công trên `/map`, `/lending`, `/staff` hoặc `/admin`) trên trình duyệt và trình diễn luồng Hust Power khép kín:

### Phần A — Đăng nhập Chuẩn Production (`/login`), Xác minh Email (`/verify-email`), Quên mật khẩu (`/forgot-password`) & Không gian Kép 2D/3D 3 Cấp (kèm Tập trung Tầng)

1. **Đăng nhập Trung tâm, Đăng ký nhanh xác minh email & Quên mật khẩu (`/login`, `/verify-email`, `/forgot-password`)**: Trình bày thẻ đơn trung tâm (`HustPowerLogo`, placeholder sạch chỉ hướng dẫn sinh viên), chuyển qua lại giữa 2 tab `[Đăng nhập | Đăng ký nhanh]` (kiểm tra MSSV `8` chữ số bắt đầu `201..203`, email `@sis.hust.edu.vn` và đối chiếu phần tên email trước dấu `+tag` chứa `6` chữ số cuối của MSSV), gửi đăng ký để nhận trạng thái `201` đồng nhất `pendingVerification` rồi xác nhận qua `/verify-email`, hoặc bấm **Quên mật khẩu?** -> `/forgot-password` (gửi yêu cầu cho tài khoản sinh viên đã xác minh -> nhận `sandboxPreviewCode` ở chế độ cục bộ -> đặt mật khẩu mới -> xác nhận phiên cũ bị thu hồi và đăng nhập lại thành công).
2. **Header Tối giản & Sân khấu Kép `'3d'` / `'2d'`**: Giới thiệu **Dropdown chọn ngôn ngữ** (`VI`/`EN`/`JA`), **Công tắc icon Sáng/Tối** (`role="switch"`) và **Menu Tài khoản/Tiện ích** hợp nhất (`HealthBadge` chỉ nổi trên thanh Header khi hệ thống `down`). Trình diễn `Cổng Parabol`, `Quảng trường C1`, `Hồ Tiền`, `Sân vận động Bách Khoa`, 4 tòa nhà kích hoạt (`D9`, `TC`, `D4`, `TQB` với **17 phòng**) và 10 tòa nhà ngữ cảnh (`C1`–`B1`), chuyển đổi trực tiếp giữa **3D Campus** và **2D Blueprint**.
3. **Xử lý Tòa nhà Ngữ cảnh**: Nhấn vào `C7` hoặc `C1` để hiển thị thẻ thông tin kiến trúc đã bản địa hóa và bấm nút **chuyển nhanh 1 chạm** tới `D9` (xác nhận `searchQuery` được đặt lại sạch sẽ).
4. **Đa ngôn ngữ, Giao diện Sáng/Tối & Chú giải 4 Kênh An toàn Mù màu**: Đổi trực tiếp `vi` -> `en` -> `ja` từ Dropdown ngôn ngữ, chuyển Sáng <-> Tối bằng Công tắc icon, rồi mở **Chú giải 4 kênh** và **Hướng dẫn 3 bước** trong Menu Tài khoản/Tiện ích.
5. **Drill-down 3 Cấp kèm Tập trung Tầng (`Khuôn viên -> Tòa nhà -> Tập trung Tầng -> Phòng học`), Quầy Pin Tương tác & Mặt bằng Phòng 2D/3D**: Đi sâu theo tuyến `/map` -> `/map/D9` (Cấp 2: mặt cắt chọn tầng) -> `/map/D9/floor/4` (Cấp 2 — Tập trung Tầng: `FloorBlueprint2D` / `FloorPlanWorld3D` đặt thẻ quầy pin & cửa phòng đúng phía hành lang) -> `/map/D9/D9-401` hoặc `/map/TQB/TQB-501` (Cấp 3: bản vẽ phòng, hoặc nhấn trực tiếp thẻ/mô hình quầy mượn pin ở Cấp 2 / Tập trung Tầng để nhảy sang `/lending` với quầy đó được chọn sẵn), lọc theo `onlyAvailable` và `minFreePorts >= 2`, bấm **Check-In**, mở form báo cáo thu gọn trong `DeskInspectorDrawer`, rồi bấm 1 chạm **"Rời chỗ"**.

### Phần B — Luồng Sinh viên: Giữ chỗ nhanh 100W & Gợi ý Quầy lân cận (`/lending`)

1. **Dự phòng khi Hết pin (`0/10`)**: Chọn quầy `TQB-T4` (`0/10`) để hiển thị cảnh báo `409 Conflict` kèm **gợi ý quầy lân cận còn pin** tự động (`TQB-T4` -> `TQB-T3`).
2. **Giữ chỗ nhanh 5 phút**: Chọn `D9-T1`, nhập phần trăm pin laptop (ô nhập để trống `''` mặc định), bật **Dây nối dài** và nhấn **Giữ chỗ nhanh** để nhận `pickupCode`, QR payload và đồng hồ đếm ngược `05:00`.

### Phần C — Quầy trực Nhân viên (`/staff/terminal`) & Vòng đời Mượn pin 2 giờ

1. Đăng nhập bằng bất kỳ nhân viên quầy nào (`staff_d9`..`staff_tqb4`) -> vào `/staff` với 1 bộ chọn quầy duy nhất.
2. Mở **Quét mã QR** (`QrScannerModal` hỗ trợ camera `getUserMedia`, tải ảnh lên `"Tải ảnh lên để quét"` và máy quét HID) hoặc nhập `powerlink://hold/<pickupCode>/<studentCode>` / MSSV 8 chữ số (gồm khách lẻ như `20235776`) để hoàn tất **Xuất kho (Checkout)** trong `< 10 giây`, quay lại phiên sinh viên kiểm tra **đếm ngược `dueAt`** (`30m`–`120m` mặc định, tối đa `480m`, mặc định `120m`) và **nhắc nhở trước 5 phút**, bấm **`+30 phút`** khi còn trong cửa sổ `5 phút` cuối (`extensionWindowMinutes`), rồi quét QR/MSSV ở khung Trả/Đổi pin (hỗ trợ tra cứu chéo quầy) để thực hiện **Đổi pin (Swap)** và **Hoàn trả (Return)** sạch sẽ.

### Phần D — Bảng điều khiển Quản trị (`/admin/*`) & Bảo vệ Phân quyền RBAC

1. Đăng nhập `admin_hust` -> vào `/admin/overview` (KPI trực tiếp và bảng 5 quầy).
2. Kiểm tra `/admin/buildings` (bật/tắt `powerLinkEnabled` và tên đa ngôn ngữ), `/admin/users` (mở modal **Tạo tài khoản mới**, bật/tắt tài khoản với bảo vệ admin cuối cùng) và `/admin/reports` (xử lý phiếu `'OPEN'` với `SET_AVAILABLE`/`SET_MAINTENANCE`/`KEEP`).
3. Kiểm chứng bảo vệ RBAC: đăng nhập bằng `STUDENT` rồi truy cập `/staff` hoặc `/admin` sẽ bị chuyển về `/403`, và URL không tồn tại chuyển về `/404`.

### Bộ Kiểm thử E2E Hộp đen (`39` Tệp, `288` Ca kiểm thử) — `76` Ca pytest `ai-service` (`5` Tệp)

> **Chính sách Vĩnh viễn Chống Spam API AI Miễn phí**: TUYỆT ĐỐI KHÔNG gửi yêu cầu spam thử nghiệm tới các API key LLM thật (`GROQ_API_KEY*`, `OPENROUTER_API_KEY*`, `ORCAROUTER_API_KEY*` hoặc 9Router) từ kiểm thử đơn vị, kiểm thử tích hợp, E2E, kiểm thử chịu tải hay script `/browser` tự động. Toàn bộ kiểm thử AI tự động phải chạy qua mock/fake (`e2e npm run test:mock`, `ai-service pytest` dùng client giả lập/fixture DB) và phải loại trừ `/api/v1/ai/chat` khỏi mọi kịch bản load test trên stack thật (tối đa `1` câu hỏi smoke thủ công mỗi vòng và chỉ khi có yêu cầu đổi nhà cung cấp AI).

```bash
# Kiểm thử AI & E2E ngoại tuyến / dùng mock (không gọi LLM thật):
cd ai-service && ruff check . && mypy app && pytest -q
cd ../e2e && npm run typecheck && npm run lint && npm run test:mock

# Chế độ stack Docker thực tế không spam AI tại http://localhost:3000 & http://localhost:8080:
# npm test
```

---

## 6. Triển khai VPS Production, TLS & Sao lưu / Khôi phục PostgreSQL

### 6.1 Chuẩn bị `.env` trên VPS & Ràng buộc Bảo mật Production

1. Sao chép `.env.example` sang `.env` trên VPS (`cp .env.example .env`) và đặt quyền `chmod 600 .env`.
2. Sinh giá trị CSPRNG mạnh (`openssl rand -hex 32`) cho `POSTGRES_PASSWORD` và `HUST_POWER_AUTH_SECRET` (bắt buộc `>= 32` ký tự trong `prod`; `TokenService` sẽ từ chối khởi động nếu thiếu/yếu).
3. Đặt mật khẩu mạnh cho `HUST_POWER_ADMIN_PASSWORD` (bắt buộc ở `prod` bởi `StaffBootstrapInitializer` khi `admin_hust` còn ở `!BOOTSTRAP_PENDING!`) và `HUST_POWER_STAFF_PASSWORD`, đồng thời cấu hình `HUST_POWER_DOMAIN=hustpower.id.vn` / `HUST_POWER_PROD_*`.
4. Cấu hình HTTPS công khai & xác thực email HUST trong `.env`:
   - `SPRING_PROFILES_ACTIVE=prod`
   - `HUST_POWER_PUBLIC_URL=https://<tên-miền>`
   - `HUST_POWER_CORS_ALLOWED_ORIGINS=https://<tên-miền>`
   - `HUST_POWER_COOKIE_SECURE=true`
   - `HUST_POWER_ALLOWED_EMAIL_DOMAINS=sis.hust.edu.vn` (mặc định), `HUST_POWER_EMAIL_VERIFICATION_TTL_HOURS=24`
   - `HUST_POWER_DEMO_SEED_AUTH_ENABLED=false` (tự động ép trong `compose.prod.yaml` và `application-prod.yml`).
   - Cấu hình SMTP gửi mã khôi phục mật khẩu (`HUST_POWER_PROD_MAIL_MODE=smtp` hoặc `disabled`; chế độ `sandbox` bị chặn tuyệt đối ở `prod`): `HUST_POWER_SMTP_HOST`, `HUST_POWER_SMTP_PORT` (`587` kèm `HUST_POWER_SMTP_STARTTLS=true`, hoặc `465` kèm `HUST_POWER_SMTP_TLS=true`), `HUST_POWER_SMTP_USERNAME`, `HUST_POWER_SMTP_PASSWORD`, `HUST_POWER_SMTP_FROM`.
   - *(Tùy chọn cho ảnh đại diện trong `ProfileModal`)* Thiết lập thông tin Cloudinary (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, cùng tùy chọn `HUST_POWER_CLOUDINARY_FOLDER`) trong `.env` (chỉ cấp cho `backend`, không truyền sang `frontend` / `VITE_*`) và tùy chỉnh thêm `HUST_POWER_MAX_LOAN_DURATION_MINUTES=120`, `HUST_POWER_LOAN_EXTENSION_WINDOW_MINUTES=5`, `HUST_POWER_LOAN_REMINDER_MINUTES=5`.

### 6.2 Chứng chỉ TLS, `compose.prod.yaml` & `infra/nginx/vps-tls.conf`

1. Đặt `fullchain.pem` và `privkey.pem` vào `./infra/nginx/certs/` (hoặc trỏ `HUST_POWER_TLS_CERT_DIR=/etc/letsencrypt/live/<tên-miền>` và `HUST_POWER_ACME_WEBROOT=/var/www/certbot`).
2. `compose.prod.yaml` áp dụng `ports: !reset []` trên `db`, `backend`, `ai-service`, `vision-service` và `frontend` (giữ `db` nội bộ qua `expose: ["5432"]`) để PostgreSQL, Spring Boot, FastAPI `ai-service`, `vision-service` và Nginx nội bộ không mở cổng ra `0.0.0.0`. Mặc định `vision-service` nằm dưới `profiles: ["vision"]` (TẮT trên VPS `2 vCPU / 2-4 GiB RAM` trừ khi quản trị viên chủ động bật `--profile vision` và đặt `HUST_POWER_VISION_ENABLED=true`). Chỉ `tls-proxy` (`nginx:1.30.8-alpine3.24`) mở `80` và `443`, thực hiện chuyển hướng `301` HTTP->HTTPS, phục vụ `/healthz` và `/.well-known/acme-challenge/`, TLS `1.2`/`1.3`, HSTS, header OWASP `security-headers.conf`, định tuyến SSE `/api/v1/ai/` và proxy thẳng `/api/` + `/actuator/health` tới `backend:8080`.
3. Khởi chạy hoặc nâng cấp stack production trên VPS:

   ```bash
   docker compose -f compose.yaml -f compose.prod.yaml up -d --build --wait
   docker compose -f compose.yaml -f compose.prod.yaml ps
   ```

### 6.3 Sao lưu, Lưu giữ, Đồng bộ Ngoài máy chủ & Khôi phục PostgreSQL (`scripts/backup-db.sh`, `scripts/restore-db.sh`)

- **Tạo Bản sao lưu Nén kèm Checksum SHA-256 (Quyền `0600` & Tự động Dọn theo Hạn lưu giữ)**:

  ```bash
  ./scripts/backup-db.sh
  ```

  Thực thi `pg_dump -Fc --no-owner --no-privileges` từ container `db` (`hust-power`) dưới `umask 077`, ghi ra `./backups/hust_power_<UTC_TIMESTAMP>.dump` và `.dump.sha256` với quyền `0600`, đồng thời tự động xóa các bản cũ hơn `BACKUP_RETENTION_DAYS` (mặc định `14` ngày) nhưng luôn giữ tối thiểu `BACKUP_MIN_KEEP` (mặc định `7`) bản mới nhất.

- **Lịch Sao lưu Tự động Hàng ngày trên VPS (`hust-power-backup.service`, `hust-power-backup.timer`)**:
  `scripts/deploy/vps-setup.sh` cài đặt `scripts/deploy/hust-power-backup.service` (đã cấu hình `UMask=0077` dưới `[Service]` để bản dump mới sinh có ngay quyền `0600`) và `hust-power-backup.timer` vào `/etc/systemd/system/` để chạy `/opt/hust-power/scripts/backup-db.sh` mỗi ngày lúc `02:15:00` (`Persistent=true`, `User=deploy`). Cơ chế tự động xóa theo hạn lưu giữ (`BACKUP_RETENTION_DAYS`, `BACKUP_MIN_KEEP`) trong script sẽ có hiệu lực sau khi deploy phiên bản `scripts/backup-db.sh` mới lên VPS. Kiểm tra bằng `systemctl list-timers hust-power-backup.timer` và `journalctl -u hust-power-backup.service -n 20`.

- **Sao chép Ngoài máy chủ (Off-Server Replication) & Diễn tập Kiểm tra Khôi phục**:
  Đồng bộ `/opt/hust-power/backups/*.dump*` sang vùng lưu trữ mã hóa tách biệt ngoài VPS ngay sau mỗi lần sao lưu hàng ngày (ví dụ đẩy lên S3/R2 mã hóa phía máy chủ qua `aws s3 sync` / `rclone sync`, hoặc kéo tự động qua `rsync` / `scp` từ máy chủ sao lưu độc lập) để tránh mất dữ liệu khi hỏng đĩa đơn lẻ. Định kỳ hàng tháng diễn tập khôi phục trên một container PostgreSQL thử nghiệm cô lập (`sha256sum -c` + `pg_restore` + truy vấn kiểm tra `SELECT COUNT(*)`), tuyệt đối không ghi đè lên production khi chưa sao lưu dự phòng.

- **Khôi phục Bản sao lưu Đã xác thực (Local Dev hoặc Production Compose)**:

  ```bash
  # Stack dev/demo cục bộ:
  ./scripts/restore-db.sh backups/hust_power_<UTC_TIMESTAMP>.dump --yes

  # Stack production trên VPS (hoặc tự phát hiện khi tls-proxy đang chạy):
  ./scripts/restore-db.sh backups/hust_power_<UTC_TIMESTAMP>.dump --prod --yes
  ```

  Tự động kiểm tra `.sha256`, tạm dừng `backend` và `ai-service` (dùng `-f compose.yaml -f compose.prod.yaml` ở chế độ `--prod`, không gắn `--profile dev`), chạy `pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction`, rồi khởi động lại các dịch vụ đã dừng.

### 6.4 Cổng CI Docker Cục bộ & Hook Pre-Push (`compose.ci.yaml`, `scripts/ci/run-ci-docker.*`, `.githooks/pre-push`)

1. **Ngăn xếp CI Cô lập (`compose.ci.yaml`, `name: hust-power-ci`)**: Chạy toàn bộ bộ kiểm thử xác minh trong các container ghim phiên bản (`ci-node` `node:26.13.1-alpine3.24` với volume `node_modules` ẩn danh tách riêng cho cả 5 workspace JS, `ci-python` `python:3.12.16-slim-bookworm` cho `ai-service`, `ci-vision` `python:3.12.16-slim-bookworm` cho `vision-service` chạy `ruff + mypy + pytest` không tải mô hình/video, `ci-maven` `maven:3.10.2-eclipse-temurin-25-alpine` gắn `/var/run/docker.sock` và `hust_power_ci_m2_cache`, cùng `ci-docs` `node:26.13.1-alpine3.24`) mà không làm ảnh hưởng tới stack `hust-power` hay `hust_power_pgdata` cục bộ.
2. **Chạy CI Docker Cục bộ Bằng Một Lệnh**:

   ```bash
   # Linux / macOS / Git Bash:
   ./scripts/ci/run-ci-docker.sh
   ```

   ```powershell
   # Windows PowerShell:
   ./scripts/ci/run-ci-docker.ps1
   ```

   Thực thi tuần tự theo cơ chế fail-fast: kiểm tra tương đồng `.gemini` == `.claude` (`18/18` SHA-256) và quét lộ bí mật/tệp cấm trên git -> `packages` + `frontend` (`tsc`, `eslint --max-warnings=0`, `svgo:check`, `test`, `build`) -> `e2e` (`typecheck`, `lint`, `test:mock`) -> `ai-service` (`ruff check .`, `mypy app`, `pytest -q`) -> `vision-service` (`ruff check .`, `mypy app`, `pytest -q` với unit test tổng hợp) -> `backend` (`mvn -B clean verify` cùng Testcontainers `postgres:18.7-alpine3.24`) -> kiểm lỗi tài liệu (`markdownlint-cli2` >= `0.18.1` + `cspell` `8.17.5`) -> build thử image production (`docker compose -f compose.yaml -f compose.prod.yaml build`) -> dọn dẹp `hust-power-ci`.
3. **Không Gọi LLM Thật & Không Video/Camera Thật**: Cả `compose.ci.yaml`, `scripts/ci/run-ci-docker.*` lẫn `.githooks/pre-push` đều không truyền `GROQ_API_KEY*`, `OPENROUTER_API_KEY*`, `ORCAROUTER_API_KEY*`, trọng số `.onnx` hay video `.mp4`; toàn bộ kiểm thử AI/Vision và E2E chạy hoàn toàn qua mock/fixture tổng hợp.
4. **Hook Pre-Push Quản lý Phiên bản**: Kích hoạt một lần cho mỗi bản clone để `git push` luôn kiểm tra bí mật, đối chiếu `.gemini`/`.claude` và chạy CI Docker cục bộ trước khi đẩy mã:

   ```bash
   git config core.hooksPath .githooks
   ```

5. **Lệnh Kiểm tra Từng Workspace Độc lập (Chạy Ngoài Container khi Cần)**:

   ```bash
   npm ci && npm run build:packages && npm run typecheck:packages && npm run lint:packages && npm run test:packages
   npm --workspace=frontend exec -- tsc --noEmit && npm run lint --workspace=frontend && npm run svgo:check --workspace=frontend && npm test --workspace=frontend && npm run build --workspace=frontend
   cd backend && mvn -B clean verify
   cd ai-service && ruff check . && mypy app && pytest -q
   cd e2e && npm run typecheck && npm run lint && npm run test:mock
   ```

### 6.5 Quy trình GitHub Actions CI & CD (`.github/workflows/ci.yml`, `.github/workflows/cd.yml`)

1. **Pipeline CI (`.github/workflows/ci.yml`, `CI`)**: Chạy trên `pull_request` (`main`), `push` (`main`) và `workflow_dispatch` với quyền tối thiểu `contents: read` trên `ubuntu-24.04`. Chạy `node-packages-frontend`, `e2e-mock`, `ai-service`, `backend` (`mvn -B clean verify` + cache `~/.m2`), `hygiene-and-docs` (kiểm tra tương đồng, quét bí mật, `markdownlint-cli2`, `cspell`) và `docker-build` (`compose.yaml` + `compose.prod.yaml`) bằng image ghim cố định và tuyệt đối không dùng LLM thật.
2. **Pipeline CD — Chỉ Triển khai Duy nhất từ `main` (`.github/workflows/cd.yml`, `CD`)**: Chỉ triển khai **duy nhất từ nhánh `main`** (tuyệt đối không chạy từ PR hoặc nhánh tính năng). Kích hoạt qua `workflow_run` (`workflows: ["CI"]`, `types: [completed]`) chỉ khi `event == 'push'`, `head_branch == 'main'`, `conclusion == 'success'` và `head_repository.full_name == github.repository`, hoặc qua `workflow_dispatch` thủ công bị khóa bởi điều kiện `github.ref == 'refs/heads/main'`. Thiết kế này tách biệt hoàn toàn job `CI` của PR khỏi thông tin SSH production, xác thực `TARGET_SHA` 40 ký tự và truyền `--sha "${TARGET_SHA}"` cho script deploy trên VPS (nơi tiếp tục kiểm tra quan hệ kế thừa `origin/main`).
3. **Bí mật Repo Mã hóa & Tuần tự hóa Concurrency**: Các thông số (`VPS_HOST`, `VPS_USER`, `VPS_SSH_KEY`, `VPS_SSH_KNOWN_HOSTS`) được lưu dưới dạng encrypted repository secrets (không khai báo `environment:` để cộng tác viên quyền ghi không gặp lỗi `403` từ `PUT /environments/production`). Quá trình deploy được khóa tuần tự qua `concurrency: group: deploy-production` (`cancel-in-progress: false`) và kết nối với `StrictHostKeyChecking=yes` (`~/.ssh/deploy_key` quyền `0600` luôn được xóa trong `if: always()`).

```mermaid
flowchart LR
  Trigger["PR / Push lên main / Thủ công"] --> CI["Workflow CI trên ubuntu-24.04"]
  subgraph CIGates["Các Cổng CI Trong Container - Không Gọi LLM Thật"]
    Node["node-packages-frontend - node:26.13.1"]
    E2E["e2e-mock - test:mock"]
    AI["ai-service - ruff + mypy + pytest"]
    BE["backend - mvn clean verify + Testcontainers"]
    Docs["hygiene-and-docs - parity + secrets + md + cspell"]
    Build["docker-build - compose + compose.prod"]
  end
  CI --> CIGates
  CIGates -->|"Chỉ nhánh main: push + success hoặc dispatch refs/heads/main"| Gate["Cổng workflow_run chỉ main + Kiểm tra SHA"]
  Gate --> CD["Workflow CD - concurrency: deploy-production"]
  Secrets["Repo Secrets: VPS_HOST, VPS_USER, VPS_SSH_KEY, VPS_SSH_KNOWN_HOSTS"] --> CD
  CD -->|"SSH StrictHostKeyChecking=yes"| VPS["VPS /opt/hust-power deploy.sh --sha SHA"]
```

### 6.6 Khởi tạo VPS, Tự động Gia hạn TLS, Deploy/Rollback Tự động & Chính sách Flyway Forward-Only

1. **Khởi tạo VPS Lũy đẳng (`scripts/deploy/vps-setup.sh`)**: Cấu hình Ubuntu 24.04 (`x86_64`) với `unattended-upgrades`, UFW (`default deny incoming`, mở `22/tcp`, `80/tcp`, `443/tcp`), `fail2ban`, `/swapfile` dung lượng `4G` (`vm.swappiness=10`), Docker Engine + Compose v2 chính thức (xoay vòng log `json-file` `10m x 5`), tài khoản non-root `deploy` thuộc nhóm `docker`, bản clone HTTPS chỉ đọc tại `/opt/hust-power` cấu hình chỉ theo dõi nhánh `main` (`remote.origin.fetch` giới hạn vào `main`), các thư mục `/etc/hust-power/certs/`, `/var/www/certbot`, tệp `/opt/hust-power/.env` quyền `chmod 600` và bộ định thời sao lưu hàng ngày `hust-power-backup.timer`.
2. **Chứng chỉ Let's Encrypt & Hook Gia hạn**: Xác minh bản ghi DNS `A` (`hustpower.id.vn`, `www.hustpower.id.vn`) trỏ đúng IPv4 của máy chủ, cấp chứng chỉ qua `certbot certonly` (`--webroot -w /var/www/certbot` hoặc `--standalone`), sao chép bản thực (dereference symlink) `fullchain.pem` (`0644`) và `privkey.pem` (`deploy:deploy` `0640`) vào `/etc/hust-power/certs/`, đồng thời cài đặt `/etc/letsencrypt/renewal-hooks/deploy/hust-power-reload.sh` (`cd /opt/hust-power` rồi `docker compose -p hust-power -f compose.yaml -f compose.prod.yaml exec -T tls-proxy nginx -s reload || true`) chạy tự động qua `certbot.timer`.
3. **Triển khai Nguyên tử, Rào chắn `origin/main`, Đồng bộ SHA-256 `tls-proxy`, Kiểm tra Smoke, Dọn dẹp Image & Rollback Tự động (`scripts/deploy/deploy.sh`)**: Dùng `DEPLOY_DIR="${DEPLOY_DIR:-/opt/hust-power}"` và `cd "${DEPLOY_DIR}"` (an toàn khi truyền qua `ssh ... bash -s`) dưới khóa độc quyền `flock` (`/var/lock/hust-power-deploy.lock`). Kiểm tra trước `.env` và tệp TLS, nạp `main` từ `origin`, **từ chối mọi commit SHA không thuộc lịch sử `origin/main` qua `git merge-base --is-ancestor <sha> origin/main`**, lưu `PREV_SHA`, gắn nhãn `:rollback` theo từng dịch vụ, chạy `./scripts/backup-db.sh` nếu `db` đang hoạt động, chuyển sang `TARGET_SHA`, build và khởi chạy `compose.yaml` + `compose.prod.yaml --wait`. Ngay sau đó, hàm `sync_tls_proxy` đối chiếu SHA-256 của 2 tệp cấu hình mount đơn lẻ (`infra/nginx/vps-tls.conf` <-> `/etc/nginx/conf.d/default.conf` và `frontend/nginx.security-headers.conf` <-> `/etc/nginx/snippets/security-headers.conf`): nếu thiếu container hoặc lệch hash (tránh stale inode sau `git checkout --force`), script tự động chạy `up -d --no-deps --force-recreate --wait tls-proxy`; nếu khớp hoàn toàn, script chạy `exec -T tls-proxy nginx -s reload` (không dùng `|| true`, báo lỗi rõ khi thất bại). Tiếp theo kiểm tra 5 container `healthy` cùng smoke test HTTPS (`301` HTTP->HTTPS, header OWASP gồm `Content-Security-Policy` phải chứa `img-src 'self' data: blob: https://res.cloudinary.com`, khối `location = /api/v1/me/lending/events` trong `tls-proxy` phải bật `proxy_buffering off;`, `/actuator/health`, `/api/v1/ai/health`, `/api/v1/topology/buildings`; hỗ trợ `--simulate-failure`), dọn image dư thừa nhưng giữ nguyên `:rollback` khi XANH, hoặc tự động khôi phục `PREV_SHA` + tag `:rollback` (`up -d --no-build --wait` + `sync_tls_proxy`), kiểm tra lại sức khỏe hệ thống và thoát mã khác `0` khi ĐỎ.
4. **Chính sách Flyway Forward-Only khi Rollback**: Các migration Flyway (`V1`..`V19` và `prod/V8`) tuyệt đối chỉ tiến (forward-only) và không bao giờ hạ cấp ngược. Rollback ứng dụng thông thường giữ nguyên trạng thái CSDL tương thích tiến; chỉ khi một bản phát hành sau tạo thay đổi cấu trúc phá vỡ tương thích ngược, quản trị viên mới khôi phục bản sao lưu trước deploy rồi mới chạy lại mã nguồn cũ:

   ```bash
   ./scripts/restore-db.sh backups/hust_power_<UTC_TIMESTAMP>.dump --prod --yes
   ```

5. **Ghi chú Triển khai theo PR (PR-Level Deploy Notes)**:
   - Mỗi PR chạm tới `infra/nginx/vps-tls.conf`, `frontend/nginx.security-headers.conf` hoặc `scripts/deploy/deploy.sh` phải chạy qua `scripts/ci/test-backup-restore.sh` (xác minh 4 kịch bản mock deploy: thay đổi cấu hình -> recreate `tls-proxy`, không đổi -> `nginx -s reload`, recreate lỗi -> rollback, thiếu CSP `https://res.cloudinary.com` -> fail + rollback).
   - Pipeline CD vẫn chỉ triển khai từ `main` sau khi CI xanh; khi hợp nhất lên `main`, `deploy.sh` tự động xử lý recreate `tls-proxy` nếu các tệp mount đơn lẻ thay đổi mà không cần thao tác thủ công trên VPS.

```mermaid
flowchart TB
  Start["deploy.sh --sha TARGET_SHA"] --> Lock["Chiếm khóa flock + cd /opt/hust-power"]
  Lock --> Preflight["Kiểm tra .env, TLS, TARGET_SHA & merge-base --is-ancestor origin/main"]
  Preflight --> Tag["Lưu PREV_SHA + gắn tag :rollback cho image"]
  Tag --> DbUp{"Container db đang chạy?"}
  DbUp -->|"Có"| Backup["Chạy ./scripts/backup-db.sh"]
  DbUp -->|"Không - deploy lần đầu"| BuildUp
  Backup --> BuildUp["git checkout TARGET_SHA + compose build + up -d --wait"]
  BuildUp --> SyncTLS["sync_tls_proxy: khớp SHA-256 -> reload / lệch -> --force-recreate tls-proxy"]
  SyncTLS --> Smoke["Kiểm tra 5 container healthy + smoke HTTPS + CSP Cloudinary + SSE proxy_buffering off"]
  Smoke --> Green{"Mọi kiểm tra XANH?"}
  Green -->|"Có"| Prune["Dọn image treo & cũ - giữ nguyên :rollback"]
  Prune --> Done(["Hoàn tất Deploy - exit 0"])
  Green -->|"Không"| HasPrev{"Có PREV_SHA / :rollback?"}
  HasPrev -->|"Không - lỗi lần đầu"| FailInit(["In chẩn đoán - exit 1"])
  HasPrev -->|"Có"| Rollback["Checkout PREV_SHA + gắn lại :rollback sang :latest + up -d --no-build --wait + sync_tls_proxy"]
  Rollback --> SchemaNote["Lưu ý: Flyway forward-only - chỉ dùng restore-db.sh khi DDL phá vỡ tương thích"]
  SchemaNote --> VerifyRB["Kiểm tra lại health + smoke HTTPS"]
  VerifyRB --> FailRB(["Rollback Đạt - exit 1 để báo ĐỎ CD"])
```

---

## 7. Kiểm tra Bền vững Dữ liệu, Dọn dẹp Sạch & Quy tắc An toàn

- **Kiểm tra Bền vững Dữ liệu qua Khởi động lại**:

  ```bash
  docker compose down
  docker compose up -d --wait
  ```

  Xác nhận dữ liệu lưu trong `hust_power_pgdata` vẫn được bảo toàn nguyên vẹn.

- **Dọn dẹp Sạch (Chỉ trong phạm vi `hust-power`)**:

  ```bash
  docker compose --profile dev down -v
  docker ps -a --filter "name=hust-power"
  docker volume ls --filter "name=hust_power"
  ```

  Cả hai lệnh lọc đều phải trả về kết quả rỗng. **Tuyệt đối không** chạy `docker system prune` hay tác động vào container/volume nằm ngoài dự án `hust-power`.

- **Xung đột Cổng `:5432` trên Windows & Theo dõi Log Trực tiếp**:
  - Nếu dịch vụ PostgreSQL trên Windows hoặc dải cổng bị loại trừ chiếm `:5432`, hãy dừng dịch vụ host hoặc đổi `POSTGRES_PORT` trong `.env`, đồng thời kiểm tra bằng `netsh interface ipv4 show excludedportrange protocol=tcp`.
  - Theo dõi log trực tiếp của các dịch vụ qua `docker compose logs -f db backend ai-service frontend`.

---

**Tài liệu liên quan**: [Quyết định Công nghệ](../TECH_STACK_DECISIONS.md) | [Định hướng Thiết kế](../DESIGN_DIRECTION.md) | [Nguồn Nghiên cứu Round 3](../research/ROUND3_SOURCES.md)
