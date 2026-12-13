<!-- cspell:words onnx PDPL BVDLCN -->
# 01 — Đặc tả Sản phẩm (`docs/vi/01-product-specification.md`)

**Điều hướng**: [README](../../README.md) | **01. Đặc tả Sản phẩm** | [02. Kiến trúc & Backend](02-architecture-and-backend.md) | [03. API & Cơ sở dữ liệu](03-api-and-database.md) | [04. Giao diện 3D & Thiết kế](04-frontend-3d-and-design.md) | [05. Hướng dẫn Docker & Demo](05-docker-demo-runbook.md)

---

## 1. Tầm nhìn Sản phẩm & Phạm vi (`[EXISTS]` so với `[TARGET]`)

**Hust Power** (kho mã nguồn: `D:\GitHub\hust-power-mvp`, tên dự án Compose: `hust-power`) là ứng dụng web tiện ích khuôn viên trường học được thiết kế chuyên biệt cho sinh viên, nhân viên quầy và quản trị viên Trường Đại học Bách khoa Hà Nội (HUST). Hệ thống giải quyết hai điểm nghẽn liên kết chặt chẽ đã được kiểm chứng qua khảo sát thực địa với 18 sinh viên HUST và đánh giá giải pháp MVP Phase 2:

1. **Tình trạng khan hiếm ổ cắm điện theo ca học**: Sinh viên bước vào giảng đường hoặc các tầng thư viện vẫn còn ghế trống, nhưng toàn bộ vị trí ngồi gần ổ cắm sát tường hoặc sát cửa sổ đã có người chiếm dụng.
2. **Ma sát khi mượn pin dự phòng laptop 100W và dây nối dài**: Sinh viên chạy các phần mềm nặng (IDE, Docker, mô phỏng) thường cạn pin giữa ca học và gặp khó khăn khi tìm kiếm hoặc giữ chỗ trước bộ sạc `100W PD`, đầu chuyển cổng tròn hay dây nối dài tại các quầy trực trong khuôn viên trường.

### Ranh giới Triển khai

| Mức phạm vi | Trạng thái | Thành phần chi tiết |
| --- | --- | --- |
| **Nền tảng Round 1** | `[EXISTS]` | Docker Compose (`name: hust-power` sau di chuyển R4), PostgreSQL `18.7`, Spring Boot `4.2.0` (`GET /api/health`, `GET /actuator/health`), React `19.3.1` + TypeScript `6.0.3` + Vite `8.4.0`, tệp `tokens.css` ban đầu, 6 biểu tượng giao diện chuẩn Tier 1 (`24x24` SVG) và từ điển `vi.ts` tĩnh. |
| **Round 2 Full MVP Phase 2** | `[EXISTS]` | Hệ thống phân cấp động `Campus -> Building -> Room -> Desk -> Outlet` (`D9`, `TC`, `D4`, `TQB` kích hoạt + 10 tòa nhà ngữ cảnh HUST), máy trạng thái 12 tiết học HUST, cơ chế chống giữ chỗ ảo (check-in / **"Rời chỗ"** / báo cáo trạng thái tại bàn / tự động giải phóng khi hết ca), dịch vụ mượn pin `100W PD` tại 5 quầy (`Giữ chỗ nhanh 5 phút`, quầy quét QR/MSSV 10 giây, đếm ngược 2 giờ, gia hạn `+30m/+60m`), giao diện ba ngôn ngữ (`vi`/`en`/`ja`), bảo mật/giới hạn tần suất và cổng kiểm tra lint 0 cảnh báo. |
| **Round 3 Cải tiến Toàn diện (`M1`–`M5`)** | `[EXISTS]` | Đổi thương hiệu sản phẩm sang **Hust Power**, thiết kế logo vector Tier-2 `HustPowerLogo` + `favicon.svg`, xác thực Cookie/Bearer hợp nhất và phân quyền RBAC 3 vai trò (`STUDENT`, `STAFF`, `ADMIN`), bộ định tuyến History API tường minh (`17` route đường dẫn tường minh + `*` wildcard gồm `/403`/`/404`), giao diện Quản trị (`/admin/*`), bề mặt tối giản sạch (cấm tuyệt đối nền caro/grid/checkerboard trên toàn app và được khóa bởi `antiCaroGuard.test.ts`), sửa lỗi CSP font (`assetsInlineLimit: 0`), chế độ kép **Bản vẽ Kiến trúc 2D** + **3D HUST Thực tế** kèm dự phòng WebGL về `'2d'`, bố cục tối ưu `1920x1080` + di động `375x812`, và chú giải 4 kênh an toàn mù màu. |
| **Round 4 Sẵn sàng VPS, JWT & UX Tối giản (`F2`–`F12`)** | `[EXISTS]` | Di chuyển sang `D:\GitHub\hust-power-mvp` (`hust-power`, `HUST_POWER_*`, cổng chuẩn `3000`/`8080`/`5432` internal `expose`), JWT 3 phần RFC 7519 HS256 (`HUST_POWER_SESSION` + `HUST_POWER_REFRESH`) kèm bảng `user_refresh_tokens` và thu hồi qua `token_version`, Đăng ký nhanh (`/register`), `17` phòng học + `5` nhân viên quầy + `6` sinh viên, Header tối giản (Dropdown ngôn ngữ, Công tắc icon Sáng/Tối, Menu Tài khoản/Tiện ích) + trang `/login` 1 thẻ trung tâm, `compose.prod.yaml` + `infra/nginx/vps-tls.conf` + `scripts/backup-db.sh`/`restore-db.sh`. |
| **Round 5 Hoàn thiện Xác thực & Quên/Đặt lại Mật khẩu (`M1`–`M3`)** | `[EXISTS]` | Lược đồ token đặt lại mật khẩu (`password_reset_tokens`), ngăn xếp mail thuần JDK 25 (`JdkSmtpMailSender`, `HUST_POWER_MAIL_MODE=sandbox\|smtp\|disabled`, chặn tuyệt đối `sandbox` ở `prod`), API `POST /api/v1/auth/forgot-password` & `/reset-password` (chống liệt kê tài khoản, khóa sau `5` lần sai qua `REQUIRES_NEW`, thu hồi toàn bộ phiên qua `token_version` & `user_refresh_tokens`), xóa bỏ hoàn toàn khối tự điền tài khoản mẫu cũ và làm sạch placeholder hướng sinh viên (`vi`/`en`/`ja`), liên kết `"Quên mật khẩu?"` -> luồng `/forgot-password` 2 bước, và `.env.example`. |
| **Microservice, HustPower AI, Splash Động học & Flyway Hai Thư mục** | `[EXISTS]` | Flyway Chẵn/Lẻ 2 thư mục (`spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed`; `schema/V1__init_schema.sql` + `schema/V3__hardening_constraints.sql` với `20` bảng, `28` index tường minh, `5` ràng buộc `CHECK` thứ tự thời gian, `ai_config.guest_chat_enabled=FALSE`; `seed/V2__seed_initial_data.sql` với `14` tòa nhà, `5` ca học, `17` phòng, `287` bàn kèm quy tắc dây nối dài `CENTER_NO_OUTLET`, `288` ổ cắm, `5` quầy với `TQB-T4=0/10`, `46` pin, `1` `staff_users` + `13` `app_users` `!BOOTSTRAP_PENDING!`), microservice Python 3.12 + FastAPI `ai-service` (`8000` / dev `8001`) dùng chuỗi 6 tầng Groq/OrcaRouter/OpenRouter (`GROQ_API_KEY*`, `ORCAROUTER_API_KEY*`, `OPENROUTER_API_KEY*`), `RtkCompressor`, RBAC 3 vai trò bắt buộc xác thực (`401 UNAUTHORIZED_STAFF` khi chưa đăng nhập với `/chat`, `/history`, `/actions/confirm`), `BrandIntroSplash` động học 3 pha (`HustPowerLogo variant="splash"` `128x128`, 0 caro/thanh tiến độ/ngoặc góc/nhãn) + `antiCaroGuard`, `AiRobotTrigger` điêu khắc 3D + popup `AiAssistantDrawer` gọn kiểu Big-Tech (header `52–56px`, khung chat `>=72%`, 3 gợi ý nhanh, `pl-ai-history-popover`, thanh soạn thảo `rows=1` tắt Grammarly; ẩn hoàn toàn trên `/login`, `/forgot-password`, `/`, `/403`, `/404` và khi chưa đăng nhập), `/admin/ai` + biểu đồ SVG thuần, nút đáp ứng Icon+Text/Icon-Only (`43` icon Tier-1), `113` Backend UT + `66` Testcontainers IT, `76` pytest `ai-service` (`5` tệp), `253` Vitest (`35` tệp) và bộ E2E **`288` ca kiểm thử** (`39` tệp). |
| **Round 10 Workspace QR Tự phát triển, Quét Camera/Ảnh & Chọn Quầy Tầng 2** | `[EXISTS]` | Khởi tạo npm workspaces tại gốc (`packages/*`, `frontend`) đóng gói `@hust-power/qr-encoder@1.0.0` và `@hust-power/qr-decoder@1.0.0` chuẩn ISO/IEC 18004 không phụ thuộc runtime (`BarcodeDetector` + giải mã TS thuần GF(256) RS, đối chứng chéo với `qrcode` + `jsqr` trong `devDependencies`), `QrMatrixSvg` (`quietZone >= 4`, cực nền sáng `--pl-qr-bg`/`--pl-qr-fg` trên cả giao diện Sáng & Tối), `Permissions-Policy: camera=(self)`, hộp thoại `QrScannerModal` (camera `getUserMedia` + tải ảnh lên quét + máy quét HID), `LendingService.normalizeCheckoutLookup` (`powerlink://hold/<pickupCode>/<studentCode>`, tương thích `POWERLINK:HOLD:<id>:<pickupCode>`, khóa chặt `^PL-\d+$` không trôi sang khách lẻ, cho mượn khách lẻ MSSV 8 chữ số), tra cứu trả pin chéo quầy và nhấp quầy pin ở bản đồ Cấp 2 để điều hướng thẳng sang `/lending`. |
| **Round 19–20 Hồ sơ Cá nhân, Bản đồ Công khai & Tối ưu Hạ tầng** | `[EXISTS]` | Mở chế độ xem công khai chỉ đọc trên `/map*` & `/lending` kèm nút Đăng nhập cho thao tác ghi, `ProfileModal` + `AvatarCropper` & `ChangePasswordModal` (`GET/PATCH /api/v1/auth/me`, `GET /api/v1/auth/session` thăm dò phiên không lỗi `401`, tải/xóa ảnh đại diện Cloudinary qua `POST/DELETE /api/v1/auth/me/avatar` với kiểm tra magic-bytes + ImageIO, `POST /api/v1/auth/change-password`), `GET /api/v1/rooms/floor-map`, `QuickHoldModal` chọn thời lượng mượn (`30m`/`60m`/`90m`/`120m`, mặc định `120m`, admin chỉnh trần `60..480m`) & cửa sổ gia hạn/nhắc nhở `5 phút` (`V11`), AppCDS build-time (`app.jsa`), tinh chỉnh PostgreSQL 18, Nginx `keepalive` + trần upload `4m` + CSP `res.cloudinary.com`, `Cache-Control: no-cache, private` + `ETag` và bộ nhớ đệm `ping()` `/health` trên `ai-service`. |
| **Round 21–24 Không gian Tập trung Tầng, Select Chuẩn WAI-ARIA, Xác minh Email HUST & Chuẩn hóa Xác thực `LOCAL` (`U1`–`U8`, `M1`–`M2`)** | `[EXISTS]` | Chuẩn hóa điều hướng **3 cấp kèm trạng thái phụ Tập trung Tầng ở Cấp 2** ngay trong sân khấu chính (`Campus -> Building Cutaway -> Floor Focus -> Room`, route `/map/:buildingCode/floor/:floorNumber` với `FloorPlanWorld3D` & `FloorBlueprint2D`, loại bỏ hoàn toàn `RoomFloorSheet`), chiều cao sân khấu theo `dvh` + tự căn khung camera bounding-box `computeBoundingBoxCameraFit`, thanh lọc/tìm kiếm cân đối trên 1 lưới, thành phần `<Select>` dùng chung chuẩn WAI-ARIA APG Select-Only Combobox (thay thế toàn bộ `<select>` gốc), đăng ký yêu cầu MSSV HUST (`^20[1-3][0-9]{5}$`) + email trường thuộc allow-list (`@sis.hust.edu.vn`) + xác minh qua `/verify-email` (`POST /api/v1/auth/verify-email` & `/resend-verification`), chuẩn hóa xác thực nội bộ `LOCAL` với `POST /api/v1/auth/login`, `/register`, `/forgot-password`, `/reset-password` (gỡ bỏ hoàn toàn OAuth/OIDC bên ngoài qua `seed/V18` & `schema/V19`), `BrandIntroSplash` không nút bỏ qua và ẩn hoàn toàn khi `prefers-reduced-motion: reduce`, sửa `corridorSign` trong `FloorPlan3DScene`. |
| **Round 27 Toàn bộ Khuôn viên 14 Tòa nhà, Luồng Ưu tiên Tầng, Cảnh quan 3D Hoàn chỉnh, Chất lượng Trả lời AI & Thẻ Xem trước QR (`T1`–`T6`)** | `[EXISTS]` | Mở rộng khả năng đi sâu tầng/phòng cho toàn bộ **14 tòa nhà HUST** (`4` tòa kích hoạt PowerLink `D9, D4, TC, TQB` với `127` phòng đầy đủ bàn/ổ cắm + `10` tòa ngữ cảnh chỉ xem `C1, C2, C7, D3, D3-5, D5, D6, D7, D8, B1` với `183` phòng có nguồn xác thực = **`310` phòng** trên `86` tầng `building_floors` qua `schema/V23` + `seed/V24`, chỉnh `D6 = 4` tầng, trạng thái trung thực chưa có dữ liệu phòng xác thực ở `26` tầng và loại trừ phòng chỉ xem khỏi bộ lọc ổ cắm kèm `excludedViewOnlyCount`), luồng **Ưu tiên Tầng (`Floor-First`)** tại `/map/:buildingCode/floor/:n` (cô lập mặt bằng tầng chỉ hiện khối phòng không hiện bàn ghế, nhãn chức năng tầng, chú giải 4 kênh, danh sách phòng hai chiều đồng bộ trước khi vào `/map/:buildingCode/:roomCode` hoặc ngăn kéo thông tin chỉ xem), hoàn thiện khuôn viên 3D/2D thủ tục (hàng rào ranh giới 4 đa giác OSM kèm khoảng hở cổng, 3 cổng gồm chòi/thanh chắn/biển chỉ dẫn Parabol, vỉa hè/dốc lề/cọc tiêu, 3 nhà xe, hàng rào/lưới sân thể thao, khung thành sân vận động, bờ kè Hồ Tiền, lát đá Quảng trường C1 không dùng lưới ô vuông, khối đô thị lân cận instanced), làm sạch cảnh báo JDT (`0` `@SuppressWarnings`), sửa chất lượng trả lời AI (bỏ rò rỉ tên hàm/`G_*`, dùng tên hiển thị thật, tóm tắt nguồn đã kiểm tra thu gọn mặc định) và thẻ xem trước **`HOLD_QR` / `LOAN_TIMER`** không chứa bí mật cho `ROLE_STUDENT` mở lại `HoldQrModal` với đếm ngược GPU và đồng bộ SSE/`visibilitychange`. |
| **Round 28 Thị giác Máy tính Phát hiện Bàn trống (`vision-service`, `T0`–`T5`)** | `[TARGET]` | Khôi phục độ rõ nhãn 3D `T0` (`>= 12 / >= 11 CSS px`), bổ sung microservice tùy chọn `vision-service` (Python `3.12` + FastAPI + ONNX Runtime `D-FINE-N` thuần COCO 2017 trên cổng `8002`/dev `8003`, mặc định TẮT ở production qua `profiles: ["vision"]`), luồng video minh họa `D4-201` xác thực **cookie-only** (`HUST_POWER_SESSION`, zero token trong URL), đồng bộ đồng hồ vòng lặp từ server `(loopEpochAt, loopDurationMs)` (`> 0.5s` tái đồng bộ), SSE theo phòng `RoomVisionEventBroker`, hợp nhất trạng thái `EffectiveDeskAvailabilityCalculator` (bảo trì/không ổ > check-in > camera > DB), nút bật/tắt `ADMIN`, từ chối fail-closed nguồn không phải demo (`503` + `UNKNOWN`) và tuân thủ Luật BVDLCN `91/2025/QH15` (thông báo minh bạch, không lưu khung hình, không nhận diện khuôn mặt). |

---

## 2. Bằng chứng Nghiên cứu Người dùng Định lượng (Khảo sát Thực địa 18 Sinh viên HUST)

Toàn bộ mức độ ưu tiên chức năng của MVP Phase 2 được truy xuất trực tiếp từ các buổi phỏng vấn có cấu trúc với **18 sinh viên HUST** và phiên kiểm chứng giải pháp MVP Phase 2 tiếp nối.

### 2.1 Nhân khẩu học Mẫu Phỏng vấn

| Thuộc tính | Phân bổ (`n = 18`) | Tỷ lệ |
| --- | --- | --- |
| **Giới tính & Thiết bị chính** | Nam (`18/18`), laptop Windows (`18/18`) | `100%` / `100%` |
| **Ngành — CNTT Việt-Nhật (HEDSPI)** | `15` sinh viên | `83.3%` |
| **Ngành — Kỹ thuật Máy tính** | `1` sinh viên | `5.6%` |
| **Ngành — Kỹ thuật Ô tô** | `1` sinh viên | `5.6%` |
| **Ngành — Kỹ thuật Điều khiển & Tự động hóa** | `1` sinh viên | `5.6%` |
| **Khóa — K67** | `7` sinh viên | `38.9%` |
| **Khóa — K68** | `10` sinh viên | `55.6%` |
| **Khóa — K69** | `1` sinh viên | `5.6%` |

### 2.2 Thực tế Tiêu thụ Điện năng Phần cứng & Độ lệch Thời lượng Học

- **Thời lượng pin thực tế so với khung giờ học**: Khi chạy tác vụ kỹ thuật nặng (IDE, Docker, VMware, MATLAB/công cụ mô phỏng), laptop Windows của sinh viên chỉ trụ được **`1.5–2 giờ`**, trong khi một ca học tiêu chuẩn kéo dài **`3–4 giờ`** và các buổi tự học tại Thư viện Tạ Quang Bửu kéo dài **`3–8 giờ`**.
- **Pin `100W PD` và Laptop Gaming `180W`**: Các dòng laptop gaming hiệu năng cao thường dùng bộ nguồn AC `180W`. Pin dự phòng USB-C PD `100W` giúp làm chậm tốc độ tụt pin khi biên dịch hoặc mô phỏng nặng thay vì sạc đầy `100%` ở mức tải tối đa — chi tiết kỹ thuật này được Hust Power hiển thị minh bạch trên từng thẻ thông tin quầy mượn.
- **Đa dạng cổng kết nối & dây cáp**: Một số laptop mỏng hoặc đời cũ vẫn sử dụng cổng nguồn DC chân tròn bên cạnh cổng USB-C PD, đòi hỏi quầy cho mượn phải chuẩn bị sẵn đầu chuyển laptop cổng tròn và pin tích hợp cáp Type-C liền.

### 2.3 Tần suất Sự cố, Địa điểm & Hạn chế của Cách đối phó Hiện tại

| Chỉ số | Kết quả Định lượng | Chi tiết Vận hành |
| --- | --- | --- |
| **Tỷ lệ gặp sự cố** | **`100%` (`18/18`)** | `55.6%` (`10/18`) thiếu ổ cắm `4–6` buổi/tuần; `44.4%` (`8/18`) gặp `1–3` lần/tuần. |
| **Giảng đường cũ (`D9`, `TC`, `D4`)** | **`61.1%` (`11/18`)** | Các phòng như `D9-306`, `D9-401`, `D9-501` có sức chứa `50–60+` sinh viên mỗi lớp nhưng chỉ bố trí `1–2` ổ cắm gần bục giảng hoặc sát tường; dãy bàn giữa hoàn toàn không có điện. |
| **Thư viện Tạ Quang Bửu (`TQB` T4–T5)** | **`38.9%` (`7/18`)** | Vẫn còn nhiều ghế trống nhưng toàn bộ chỗ ngồi cạnh ổ cắm đang hoạt động đều đã kín. |
| **Thời điểm xảy ra nghiêm trọng** | **`> 55%`** | Cạn pin đúng lúc làm bài thực hành Lab, nộp bài tập lớn gấp (ví dụ môn Công nghệ Web) hoặc điểm danh trực tiếp trên lớp. |
| **Tác động tâm lý tiêu cực** | **`94.4%` (`17/18`)** | `44.4%` ức chế vì gián đoạn mạch học; `22.2%` ngại ngùng/áy náy khi phải xin cắm nhờ hoặc mượn máy người lạ; `11.1%` thất vọng về cơ sở vật chất. |
| **Cách đối phó kém hiệu quả** | **`88.9%` (`16/18`)** | Phải quay về phòng trọ/ký túc xá (`20–30 phút` đi lại), ra quán cà phê (`30,000–50,000 VND`/lần), gập máy nghỉ học hoặc xoay sang dùng điện thoại. |

### 2.4 Hai Thách thức Cốt lõi & Kiểm chứng MVP Phase 1

- **Thách thức 1**: Xóa bỏ nỗi lo bị trừ điểm, trễ hạn nộp bài và mất dữ liệu bài làm do sập nguồn đột ngột.
- **Thách thức 2**: Giải tỏa tâm lý ngại ngùng, áy náy khi phải nhờ vả người lạ chia sẻ ổ cắm hoặc mượn máy, giúp sinh viên chủ động hoàn toàn nhịp học tập.

**Kết quả kiểm thử MVP Phase 1 không giải thích trước (`18/18` sinh viên):**

- **`100%` (`18/18`)** nắm bắt được ý tưởng cốt lõi ngay lập tức.
- **`83.3%` (`15/18`)** tự hiểu độc lập cả hai nhánh tính năng (Bản đồ ổ cắm và Dịch vụ mượn pin `100W`).
- **`83.3%` (`15/18`)** chấm mức độ hấp dẫn đạt `>= 65%` (**`61.1%`** chấm `80%–95%`).
- **Mức độ ưu tiên tính năng**: **`61.1%` (`11/18`)** chọn Giải pháp 2 làm tính năng ưu tiên (`44.4%` Bản đồ & Bộ lọc ổ cắm + `16.7%` Nút báo rời chỗ), trong khi **`38.9%` (`7/18`)** ưu tiên Giải pháp 1 (Xem tồn kho pin `100W`, giữ chỗ nhanh 5 phút, quét QR/MSSV 10 giây).
- **Kịch bản kích hoạt chính**: `55.6%` kiểm tra trước khi vào ca học, `27.8%` dùng cho buổi học nhóm / ôn thi nhiều giờ, và `16.7%` cần mượn pin khẩn cấp khi máy tụt dưới `15%`.

---

## 3. Phạm vi Không gian HUST, Quy ước Mã phòng & Lịch 12 Tiết học

### 3.1 Phân cấp Dữ liệu Động & Luồng Đi sâu Ưu tiên Tầng (`Floor-First`)

Hust Power mô hình hóa hạ tầng khuôn viên theo cây phân cấp điều khiển từ cơ sở dữ liệu thay vì màn hình tĩnh (`Campus -> Building Cutaway -> Floor Focus -> Room Blueprint / View-Only Drawer -> Desk -> Outlet`), trong đó Cấp 2 bổ sung trạng thái phụ **Tập trung Tầng (`/map/:buildingCode/floor/:n`)**:

1. **Cấp 1 — Khuôn viên (`/map`)**: Hiển thị toàn cảnh `14` tòa nhà HUST, `5` trục đường, `3` cổng, hàng rào ranh giới, `3` nhà xe, sân thể thao, `Quảng trường C1`, `Hồ Tiền`, `Sân vận động Bách Khoa` và khối đô thị lân cận (không hiện chi tiết phòng hay bàn).
2. **Cấp 2 — Mặt cắt Tòa nhà (`/map/:buildingCode`)**: Hiển thị chồng tầng `1..N` cho cả `14` tòa nhà kèm nhãn chức năng từng tầng (`building_floors`) và số lượng phòng/quầy; không hiện bàn học.
3. **Cấp 2 (Trạng thái Tập trung Tầng) — Mặt bằng Tầng cô lập (`/map/:buildingCode/floor/:n`)**: Khi chọn tầng (nút tầng, tấm sàn 3D hoặc bàn phím), các tầng khác mờ và nâng/thu gọn mượt (`transform`/`opacity`, tức thời khi `prefers-reduced-motion: reduce`), cô lập mặt bằng tầng được chọn với **chỉ khối phòng (`footprints`), hoàn toàn không hiện bàn ghế**, hiển thị nhãn chức năng tầng, lõi thang/hành lang, chú giải 4 kênh, số cổng trống (hoặc nhãn chỉ xem), và **danh sách phòng đồng bộ hai chiều** ở thanh bên. Tầng chưa xác minh phòng hiển thị bản sàn kiến trúc kèm thông báo trung thực *"Chưa có dữ liệu phòng xác thực"* và nút nhảy 1 chạm tới tòa nhà PowerLink gần nhất.
4. **Cấp 3 — Bản vẽ Phòng (`/map/:buildingCode/:roomCode`)**: Với `4` tòa PowerLink, hiển thị đầy đủ bàn, ổ cắm, màu 4 kênh và `DeskInspectorDrawer`; với `10` tòa ngữ cảnh chỉ xem (`view_only = TRUE`, `0` bàn, `0` ổ cắm), mở thẻ/ngăn kéo thông tin chỉ xem kèm tên, sức chứa (nếu có nguồn), mã nguồn tham chiếu (`sourceRef`), thông báo *"Tòa nhà này chưa có ổ cắm PowerLink"* và nút điều hướng tới phòng PowerLink gần nhất còn ổ trống.

### 3.2 Tòa nhà Kích hoạt PowerLink (`4`) so với Tòa nhà Ngữ cảnh Chỉ xem (`10`)

| Nhóm tòa nhà | Mã tòa nhà | Cờ API (`powerLinkEnabled` / `viewOnly`) | Chi tiết & Dữ liệu Seed Hợp nhất (`seed/V2` + `V22` + `V24`) |
| --- | --- | --- | --- |
| **Tòa nhà kích hoạt PowerLink (`4`)** | `D9` (`5F`), `D4` (`5F`), `TC` (`5F`), `TQB` (`10F`) | `powerLinkEnabled: true` / `viewOnly: false` (Bàn học, ổ cắm & quầy pin trực tiếp) | **`127` phòng có bàn/ổ cắm** tại `4` tòa nhà kích hoạt (`D9`: `37`, `D4`: `28`, `TC`: `43`, `TQB`: `19`, trong đó `17` phòng đo đạc thực địa + `110` phòng ước lượng theo nguồn R25) + **`5` quầy trực 100W** (`D9-T1`, `D4-T1`, `TC-T1`, `TQB-T3`, `TQB-T4`). Có thể bật/tắt động bởi `ADMIN`. |
| **Tòa nhà ngữ cảnh chỉ xem (`10`)** | `C1` (`4F`), `C2` (`3F`), `C7` (`9F`), `D3` (`5F`), `D3-5` (`5F`), `D5` (`5F`), `D6` (`4F`), `D7` (`5F`), `D8` (`11F`), `B1` (`10F`) | `powerLinkEnabled: false` / `viewOnly: true` (Tầng & phòng xác thực chỉ xem, `0` bàn, `0` ổ cắm) | **`183` phòng có nguồn xác thực** (`C1`: `32`, `C2`: `5`, `C7`: `6`, `D3`: `14`, `D3-5`: `8`, `D5`: `18`, `D6`: `20`, `D7`: `26`, `D8`: `32`, `B1`: `22`; nâng tổng toàn trường lên **`310` phòng** trên `86` tầng, `D6` chỉnh chuẩn `4` tầng). Tuyệt đối không tạo bàn hay ổ cắm giả; các tầng thiếu dữ liệu công khai (`26/86` tầng) hiển thị trạng thái trung thực chưa có dữ liệu phòng xác thực. Bộ lọc ổ cắm (`onlyAvailable`, `minFreePorts`, `outletType`) tự động loại trừ phòng chỉ xem và trả về `excludedViewOnlyCount` kèm giải thích rõ ràng (không gán nhầm là "hết ổ"). |

> **Làm rõ Quy ước & Liêm chính Mã phòng HUST (`D3,5-201`, `B1-301a`, ví dụ định dạng `C7-E301`)**: Tuyệt đối không tự bịa mã phòng; toàn bộ `183` phòng ngữ cảnh đều có nguồn kiểm chứng ghi nhận trong `docs/research/ROUND27_BUILDINGS_SOURCES.md`. `D3,5-201` (chuẩn hóa `D3-5-201`, `192` chỗ) và `B1-301a` (`48` chỗ) đã được xác thực và đưa vào `seed/V24`, hỗ trợ tra cứu không phân biệt hoa thường cho cả `D3-5-xxx`, `C7-614M` và `B1-HOI-TRUONG` (`350` chỗ). Riêng `C7-E301` chưa tìm thấy bằng chứng công khai trực tiếp nên chỉ giữ làm ví dụ quy ước đặt tên trong tài liệu, không seed vào CSDL (tổng thực tế của `C7` là `6` phòng đã xác thực như `C7-223`, `C7-M312`, `C7-E605`, `C7-614M`). Khi tìm kiếm các phòng chỉ xem, giao diện hiển thị phòng đó kèm thẻ hướng dẫn ngữ cảnh và nút nhảy 1 chạm tới tòa nhà PowerLink gần nhất.

### 3.3 Ánh xạ Ca học 12 Tiết theo Thời gian thực (`Clock`, `Asia/Ho_Chi_Minh`)

HUST vận hành theo 12 tiết học mỗi ngày (`06:45–17:35`) cùng các khung giờ tự học buổi trưa và buổi tối. Hust Power xác định ca hiện tại thông qua bean `java.time.Clock` có thể tiêm (`UTC+7`):

| Khung tiết học HUST | Khung giờ địa phương `[start, end)` | Mã ca (`code`) | `active` | Hành vi hệ thống |
| --- | --- | --- | --- | --- |
| Tiết 1–3 | `06:45 – 09:15` | `CA_1` | `true` | Ca 1 (Sáng sớm); ca kế tiếp `CA_2`. |
| Chuyển ca | `09:15 – 09:20` | `BETWEEN_SHIFTS` | `false` | Giải phóng bàn giảng đường của `CA_1` (`SKIP LOCKED`); giao diện xem trước `CA_2`. |
| Tiết 4–6 | `09:20 – 11:50` | `CA_2` | `true` | Ca 2 (Sáng muộn); ca kế tiếp `SELF_STUDY`. |
| Tự học buổi trưa | `11:50 – 12:30` | `SELF_STUDY` | `true` | Giải phóng bàn giảng đường của `CA_2` nhưng vẫn giữ hoạt động cho phòng tự học/`TQB`; ca kế tiếp `CA_3`. |
| Tiết 7–9 | `12:30 – 15:00` | `CA_3` | `true` | Ca 3 (Chiều sớm); ca kế tiếp `CA_4`. |
| Chuyển ca | `15:00 – 15:05` | `BETWEEN_SHIFTS` | `false` | Giải phóng bàn của `CA_3`; giao diện xem trước `CA_4`. |
| Tiết 10–12 | `15:05 – 17:35` | `CA_4` | `true` | Ca 4 (Chiều muộn); ca kế tiếp `SELF_STUDY`. |
| Chuyển ca | `17:35 – 17:45` | `BETWEEN_SHIFTS` | `false` | Giải phóng bàn giảng đường của `CA_4`; giao diện xem trước `SELF_STUDY` buổi tối. |
| Tự học buổi tối | `17:45 – 21:30` | `SELF_STUDY` | `true` | Giờ tự học buổi tối tại thư viện và giảng đường mở (`TQB` T3–T5); ca kế tiếp `CA_1`. |
| Ban đêm | `21:30 – 06:45` | `BETWEEN_SHIFTS` | `false` | Kích hoạt dọn dẹp cuối ngày lúc `21:30`; khi `GET /api/v1/rooms` bỏ trống `shiftCode`, API tự động chuyển sang `nextShiftCode` (`CA_1`) kèm cờ `previewNextShift: true`. |

### 3.4 Vòng đời 12 Tiết học HUST & Tự động Giải phóng

```mermaid
stateDiagram-v2
  [*] --> CA_1: "06:45 ICT (Tiết 1-3)"
  CA_1 --> Break_0915: "09:15 Sweeper SKIP LOCKED"
  Break_0915 --> CA_2: "09:20 ICT (Tiết 4-6)"
  CA_2 --> Midday_SelfStudy: "11:50 Dọn bàn giảng đường"
  Midday_SelfStudy --> CA_3: "12:30 ICT (Tiết 7-9)"
  CA_3 --> Break_1500: "15:00 Sweeper SKIP LOCKED"
  Break_1500 --> CA_4: "15:05 ICT (Tiết 10-12)"
  CA_4 --> Break_1735: "17:35 Sweeper SKIP LOCKED"
  Break_1735 --> Evening_SelfStudy: "17:45 ICT (TQB & Tự học)"
  Evening_SelfStudy --> Overnight_Between: "21:30 Dọn bàn cuối ngày"
  Overnight_Between --> CA_1: "06:45 Hôm sau (Xem trước CA_1)"
```

---

## 4. Yêu cầu Chức năng MVP Phase 2 — Nhánh 1: Bản đồ Ổ cắm theo Ca học

1. **Bản đồ Kép: Bản vẽ Kiến trúc 2D & Mô hình 3D HUST Thực tế**:
   - Chuyển đổi tức thời giữa **2D Blueprint** (`CampusBlueprint2D`, `BuildingBlueprint2D`, `RoomBlueprint2D` với `wall-top` bục giảng/cửa ra vào, `wall-left` dây điện hành lang, `wall-right` dãy cửa sổ và lưới bàn `.pl-plug-strip`) và **3D Campus** (kiến trúc HUST thực tế không dùng `<gridHelper>`), tự động dự phòng về `'2d'` khi thiếu WebGL hoặc xảy ra `webglcontextlost`.
   - Phân biệt rõ các dãy bàn `WALL_OUTLET` (sát tường có ổ cắm), `WINDOW_OUTLET` (sát cửa sổ có ổ cắm) và `CENTER_NO_OUTLET` (dãy giữa không có ổ cắm) trong 4 cấu hình phòng (`LECTURE_TIERED`, `CLASSROOM_COMPACT`, `LIBRARY_STUDY`, `LIBRARY_GROUP`).
   - Hiển thị đầy đủ loại cổng (`TWO_PIN`, `THREE_PIN`, `USB_C`), `totalPorts`, `freePorts`, `noiseLevel`, `hasNearWindow` và `extensionCordRecommended`.
2. **Bộ lọc Theo Nhóm & Tình trạng Trống**:
   - Lọc phòng học và bàn ngồi theo `buildingCode`, `shiftCode`, `onlyAvailable`, `minFreePorts >= 1 / 2 / 3` (phục vụ nhu cầu học nhóm tại `TQB-501` hoặc các góc lớp) và `outletType`.
3. **An toàn Mù màu 4 Kênh & Hướng dẫn nhanh 3 Bước**:
   - Triệt tiêu nhầm lẫn giữa **"Đang dùng"** và **"Không có ổ"** bằng cách mã hóa mỗi trạng thái qua **4 kênh độc lập**: token màu ngữ nghĩa + hình khối hình học riêng biệt + nét viền/vân gạch chéo + nhãn văn bản đa ngôn ngữ (`vi`/`en`/`ja`).
   - Cung cấp chú giải 4 kênh cố định trên bản đồ cùng hướng dẫn tương tác ngắn gọn 3 bước.
4. **Cơ chế Chống giữ chỗ ảo (giải quyết lo ngại của `38.9%` sinh viên)**:
   - **Đánh dấu đang ngồi 1 chạm (Check-in)**: Ghi nhận bàn/cổng sang trạng thái `IN_USE` một cách nguyên tử cho tài khoản sinh viên đã xác thực (`STUDENT` hoặc `ADMIN`).
   - **Thanh ghim chỗ đang sử dụng + Nút 1 chạm "Rời chỗ"**: Thanh `PinnedActiveBar` gọn `44px` trên di động và biểu ngữ cố định trên desktop, cho phép trả lại ổ cắm ngay khi rời khỏi bàn.
   - **Báo cáo trạng thái thực tế tại bàn**: Sinh viên có mặt trực tiếp có thể báo cáo `AVAILABLE`, `IN_USE` hoặc `MAINTENANCE` (ổ hỏng) kèm ghi chú tùy chọn, cập nhật `lastVerifiedAt` và tạo phiếu trạng thái `'OPEN'` cho Bảng điều khiển Quản trị xử lý.
   - **Tự động giải phóng khi hết ca**: Tác vụ dọn dẹp định kỳ (`FOR UPDATE SKIP LOCKED`) tự động đóng các phiên ngồi đã hết hạn tại thời điểm chuyển ca.
   - **Gợi ý phòng trống gần nhất cùng tầng**: Mọi bản đồ phòng đều trả về `nearbyAvailableRooms` trong cùng tầng hoặc cùng tòa nhà khi khu vực hiện tại đã kín ổ cắm.

---

## 5. Yêu cầu Chức năng MVP Phase 2 — Nhánh 2: Dịch vụ Mượn Pin 100W & Không gian Theo Vai trò

1. **5 Quầy cho Mượn HUST Theo Thời gian thực**:
   - Theo dõi tồn kho pin `100W PD` và dây nối dài 3 ổ cắm trực tiếp tại `D9-T1`, `TC-T1`, `D4-T1`, `TQB-T3` và `TQB-T4`.
   - Thẻ thông số tương thích phần cứng minh bạch: `100W PD` (`2 cổng USB-C PD + 1 USB-A`), cáp USB-C gắn liền, trạng thái sẵn có đầu chuyển cổng tròn và **lưu ý laptop gaming `180W`**.
2. **Giữ chỗ nhanh 5 phút Nguyên tử & Gợi ý Quầy lân cận**:
   - Sinh viên (đặc biệt khi pin laptop `< 15%`) giữ trước 1 bộ pin kèm tùy chọn dây nối dài trong `5 phút`, nhận mã `pickupCode` và `qrPayload`.
   - Khi quầy được chọn về `0/10`, API trả về lỗi RFC 9457 `409 Conflict` (`OUT_OF_STOCK`) kèm `suggestedAlternatives` trỏ tới quầy gần nhất còn tồn kho (ví dụ `TQB-T4` -> `TQB-T3`), cho phép chuyển quầy chỉ bằng 1 chạm.
3. **Quầy quét QR/MSSV 10 giây & Đếm ngược Thời lượng Tùy chọn**:
   - **Quầy trực Nhân viên (`/staff`, `/staff/terminal`, `STAFF` hoặc `ADMIN`)**: Mở hộp thoại `QrScannerModal` để quét trực tiếp qua camera `getUserMedia` hoặc tải ảnh mã QR (`decodeImageFile` qua `@hust-power/qr-decoder`), đồng thời hỗ trợ máy quét HID keyboard-wedge hoặc nhập mã số sinh viên (`MSSV`) để thực hiện `checkout`, `return`, `swap` (đổi pin mới đầy điện thay cho viên pin đã cạn) hoặc `restock` trong `< 10 giây`. Hỗ trợ chuẩn `powerlink://hold/<pickupCode>/<studentCode>`, định dạng cũ `POWERLINK:HOLD:<id>:<pickupCode>`, khóa chặt `PL-xxxx` chỉ khớp phiếu giữ chỗ, xuất pin khách lẻ bằng MSSV 8 chữ số và tra cứu QR/MSSV trả pin chéo quầy.
   - **Vòng đời lượt mượn Linh hoạt (`30`–`120 phút` mặc định, cấu hình tối đa `480 phút`)**: Sinh viên chọn `requestedLoanMinutes` trong `QuickHoldModal` (các mức mặc định `30`, `60`, `90`, `120` giới hạn bởi `maxLoanDurationMinutes`), bộ đếm ngược tính từ `dueAt` của máy chủ, hiển thị **nhắc nhở trước khi hết hạn 5 phút** (tách biệt với ngưỡng khẩn cấp `< 60 giây` của lượt Giữ chỗ 5 phút), chỉ cho phép **gia hạn 1 chạm `+30 phút` hoặc `+60 phút`** trong **cửa sổ `5 phút` cuối** (`extensionWindowMinutes`) khi quầy còn dư tồn kho và `extensionCount < maxExtensions`, đồng thời tự động chuyển sang trạng thái `OVERDUE` khi quá hạn trả.
4. **Phân quyền RBAC 3 Vai trò, Bản đồ Công khai, Hồ sơ & UX Tối giản (`Round 3`–`Round 24`)**:
   - **Tự đăng ký Xác minh Email HUST, Quên mật khẩu & Hồ sơ cá nhân (`/login`, `/verify-email`, `/forgot-password`)**: Giao diện `/login` chuẩn production hỗ trợ tab `[Đăng nhập | Đăng ký nhanh]` (bắt buộc MSSV 8 chữ số `^20[1-3][0-9]{5}$` và `"Email trường"` thuộc `HUST_POWER_ALLOWED_EMAIL_DOMAINS` mặc định `@sis.hust.edu.vn`; `POST /api/v1/auth/register` trả `201` trạng thái chờ xác minh không cấp phiên ngay và gửi liên kết tới `/verify-email` xác nhận bằng `POST /api/v1/auth/verify-email` kèm `"Gửi lại email xác minh"`), liên kết `"Quên mật khẩu?"` qua `.pl-auth-label-row` -> `/forgot-password`, cùng `ProfileModal` & `ChangePasswordModal` trong Menu Tài khoản cho phép cập nhật `displayName`, cắt/tải/xóa ảnh đại diện (`<= 2MB`, Cloudinary CDN) và đổi mật khẩu qua `POST /api/v1/auth/change-password`.
   - **`GUEST` (Công khai) & `STUDENT`** (`/map`, `/map/:buildingCode`, `/map/:buildingCode/floor/:floorNumber`, `/map/:buildingCode/:roomCode`, `/lending`, `/verify-email`): Khách vãng lai xem trực tiếp bản đồ 2D/3D trên cả `14` tòa nhà theo luồng ưu tiên tầng (`Campus -> Building Cutaway -> Floor Focus -> Room / View-Only Drawer`) và tồn kho quầy pin trên `/map*` & `/lending` (có nút Đăng nhập khi cần thao tác); tài khoản `STUDENT` đã xác minh email dùng đầy đủ check-in/rời chỗ/báo cáo bàn, giữ chỗ nhanh 100W, thẻ xem trước **`HOLD_QR` / `LOAN_TIMER`** trong trợ lý AI (mở lại `HoldQrModal` đếm ngược kiểu ngân hàng, đồng bộ SSE và `visibilitychange`, ẩn hoàn toàn với `STAFF`/`ADMIN` và câu trả lời sạch không rò rỉ tên công cụ nội bộ) và quản lý hồ sơ/mật khẩu.
   - **`STAFF`** (`/staff`, `/staff/terminal`): Giao diện quầy trực xuất/nhận/đổi/nhập kho 10 giây cho đủ 5 quầy (`staff_d9`, `staff_tc`, `staff_d4`, `staff_tqb3`, `staff_tqb4`); bị chặn (`403`) khi truy cập `/admin/*`.
   - **`ADMIN`** (`/admin`, `/admin/overview`, `/admin/buildings`, `/admin/users`, `/admin/reports`, `/admin/ai` cùng toàn quyền kiểm tra luồng sinh viên và quầy trực): Chỉ số tổng quan hệ thống, bật/tắt `powerLinkEnabled` và tên tòa nhà, quản lý người dùng/vai trò/quầy trực (bảo vệ tài khoản admin cuối cùng), phân loại xử lý báo cáo sự cố bàn học, và cấu hình AI / trạng thái 9Router / biểu đồ token.

### 5.1 Luồng Nghiệp vụ Khép kín Theo Vai trò

```mermaid
flowchart TD
  Unauth["Người dùng Chưa xác thực"] -->|"Không có Widget AI / API 401"| AuthGate["/login /verify-email /forgot-password -> HS256 JWT (LOCAL)"]
  AuthGate -->|"ROLE_STUDENT"| Student["Sinh viên - ROLE_STUDENT"]
  AuthGate -->|"ROLE_STAFF"| Staff["Nhân viên quầy - ROLE_STAFF"]
  AuthGate -->|"ROLE_ADMIN"| Admin["Quản trị viên - ROLE_ADMIN"]
  Student -->|"/map 2D/3D 3 Cấp + Tập trung Tầng"| DeskFlow["Check-in -> Thanh ghim -> Rời chỗ / Báo cáo"]
  Student -->|"/lending 5 Quầy"| HoldFlow["Giữ chỗ 5p -> 409 Gợi ý Quầy gần nhất"]
  Student -->|"AiRobotTrigger Đã xác thực"| StudentAI["ReAct Tools -> Xác nhận pendingAction"]
  Staff -->|"/staff/terminal < 10s"| CounterFlow["Quét QR/MSSV Xuất -> Đổi -> Trả -> Nhập kho"]
  HoldFlow -->|"Quét pickupCode"| CounterFlow
  Admin -->|"/admin/* 8 Endpoints"| AdminFlow["Bật tắt powerLinkEnabled / Xử lý Báo cáo / User"]
  Admin -->|"/admin/ai"| AiOps["Cấu hình 9Router & Thống kê Token"]
```

---

## 6. Yêu cầu Phi chức năng & Quy tắc Chống lạm dụng

- **Chuyển đổi Trực tiếp Ba ngôn ngữ & Header Tối giản**: Dropdown chọn ngôn ngữ (`VI`/`EN`/`JA`), công tắc icon Sáng/Tối (`role="switch"`), Menu Tài khoản/Tiện ích hợp nhất (gồm nút mở `ProfileModal` & `ChangePasswordModal` khi đã đăng nhập, hoặc nút Đăng nhập khi khách xem `/map*` / `/lending`) hoạt động không cần tải lại trang; căn chỉnh `tabular-nums` cho toàn bộ mã phòng, số lượng và bộ đếm thời gian.
- **Giao diện Đáp ứng 4 Nhóm Thiết bị & WCAG 2.2 AA**: Kiểm chứng trên Mobile (`375x812`), Tablet (`768x1024`), Laptop (`1024–1439px`) và External Desktop (`1440–1920px+`, tối ưu `1920x1080`) ở cả chế độ Sáng và Tối.
- **Bất biến Đồng thời & Chống lạm dụng**:
  - Mỗi `studentCode` chỉ được giữ tối đa `1` lượt giữ chỗ/mượn pin đang hoạt động và `1` phiên ngồi bàn học đang hoạt động (được cưỡng chế bằng chỉ mục duy nhất từng phần trong PostgreSQL).
  - Tuyệt đối không xuất hiện tình trạng cho mượn quá tồn kho (`0` oversell) dưới tải tranh chấp cao (`UPDATE ... RETURNING` nguyên tử + ràng buộc `CHECK >= 0`).
  - Giới hạn tần suất theo bucket (`Bucket4j` -> HTTP `429` + `Retry-After`) trên toàn bộ endpoint ghi dữ liệu và xác thực, kết hợp cookie JWT RFC 7519 HS256 (`HUST_POWER_SESSION` + `HUST_POWER_REFRESH`), thu hồi token theo họ `user_refresh_tokens` và `token_version`, cùng Bearer RBAC trên toàn bộ route.

---

**Tài liệu liên quan**: [Quyết định Công nghệ](../TECH_STACK_DECISIONS.md) | [Định hướng Thiết kế](../DESIGN_DIRECTION.md) | [Nguồn Nghiên cứu Round 3](../research/ROUND3_SOURCES.md)
