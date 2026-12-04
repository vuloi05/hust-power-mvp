# 01 — Đặc tả Sản phẩm (`docs/vi/01-product-specification.md`)

**Điều hướng**: [README](../../README.md) | **01. Đặc tả Sản phẩm** | [02. Kiến trúc & Backend](02-architecture-and-backend.md) | [03. API & Cơ sở dữ liệu](03-api-and-database.md) | [04. Giao diện 3D & Thiết kế](04-frontend-3d-and-design.md) | [05. Hướng dẫn Docker & Demo](05-docker-demo-runbook.md)

---

## 1. Tầm nhìn Sản phẩm & Phạm vi (`[EXISTS]` so với `[TARGET]`)

**Hust Power** (kho mã nguồn: `D:\GitHub\hust-power-mvp`, tên dự án Compose: `hust-power`) là ứng dụng web tiện ích khuôn viên trường học được thiết kế chuyên biệt cho sinh viên, nhân viên quầy và quản trị viên Trường Đại học Bách khoa Hà Nội (HUST). Hệ thống giải quyết hai điểm nghẽn liên kết chặt chẽ đã được kiểm chứng qua khảo sát thực địa (`docs/MVP資料_水1_名前なし.xlsx` và Google Sheet trực tuyến `17i1B6v_wkf8uPZDlRNv1xcRYb1xsGL-O1SbqUmbElqA` **phiên bản `1273`**, `2026-12-02T06:30:00.703Z`, **`17` trang tính**):

1. **Tình trạng khan hiếm ổ cắm điện theo ca học**: Sinh viên bước vào giảng đường hoặc các tầng thư viện vẫn còn ghế trống, nhưng toàn bộ vị trí ngồi gần ổ cắm sát tường hoặc sát cửa sổ đã có người chiếm dụng.
2. **Ma sát khi mượn pin dự phòng laptop 100W và dây nối dài**: Sinh viên chạy các phần mềm nặng (IDE, Docker, mô phỏng) thường cạn pin giữa ca học và gặp khó khăn khi tìm kiếm hoặc giữ chỗ trước bộ sạc `100W PD`, đầu chuyển cổng tròn hay dây nối dài tại các quầy trực trong khuôn viên trường.

### Ranh giới Triển khai

| Mức phạm vi | Trạng thái | Thành phần chi tiết |
| --- | --- | --- |
| **Nền tảng Round 1** | `[EXISTS]` | Docker Compose (`name: hust-power` sau di chuyển R4), PostgreSQL `18.7`, Spring Boot `4.2.0` (`GET /api/health`, `GET /actuator/health`), React `19.3.1` + TypeScript `6.0.3` + Vite `8.4.0`, tệp `tokens.css` ban đầu, 6 biểu tượng giao diện chuẩn Tier 1 (`24x24` SVG) và từ điển `vi.ts` tĩnh. |
| **Round 2 Full MVP Phase 2** | `[EXISTS]` | Hệ thống phân cấp động `Campus -> Building -> Room -> Desk -> Outlet` (`D9`, `TC`, `D4`, `TQB` kích hoạt + 10 tòa nhà ngữ cảnh HUST), máy trạng thái 12 tiết học HUST, cơ chế chống giữ chỗ ảo (check-in / **"Rời chỗ"** / báo cáo trạng thái tại bàn / tự động giải phóng khi hết ca), dịch vụ mượn pin `100W PD` tại 5 quầy (`Giữ chỗ nhanh 5 phút`, quầy quét QR/MSSV 10 giây, đếm ngược 2 giờ, gia hạn `+30m/+60m`), giao diện ba ngôn ngữ (`vi`/`en`/`ja`), bảo mật/giới hạn tần suất và cổng kiểm tra lint 0 cảnh báo. |
| **Round 3 Cải tiến Toàn diện (`M1`–`M5`)** | `[EXISTS]` | Đổi thương hiệu sản phẩm sang **Hust Power**, thiết kế logo vector Tier-2 `HustPowerLogo` + `favicon.svg`, xác thực Cookie/Bearer hợp nhất và phân quyền RBAC 3 vai trò (`STUDENT`, `STAFF`, `ADMIN`), bộ định tuyến History API tường minh (`17` route đường dẫn tường minh + `*` wildcard gồm `/403`/`/404`), giao diện Quản trị (`/admin/*`), bề mặt tối giản sạch (cấm tuyệt đối nền caro/grid/checkerboard trên toàn app và được khóa bởi `antiCaroGuard.test.ts`), sửa lỗi CSP font (`assetsInlineLimit: 0`), chế độ kép **Bản vẽ Kiến trúc 2D** + **3D HUST Thực tế** kèm dự phòng WebGL về `'2d'`, bố cục tối ưu `1920x1080` + di động `375x812`, và Google Sheet rev `1273` (`17` trang tính, chú giải 4 kênh `FB No.7`). |
| **Round 4 Sẵn sàng VPS, JWT/Google Auth & UX Tối giản (`F2`–`F12`)** | `[EXISTS]` | Di chuyển sang `D:\GitHub\hust-power-mvp` (`hust-power`, `HUST_POWER_*`, cổng chuẩn `3000`/`8080`/`5432` internal `expose`), JWT 3 phần RFC 7519 HS256 (`HUST_POWER_SESSION` + `HUST_POWER_REFRESH`) kèm bảng `user_refresh_tokens` và thu hồi qua `token_version`, Đăng ký nhanh (`/register`), Đăng nhập Google OAuth2 RS256 JWKS / Sandbox nội bộ + Popup bắt buộc đặt mật khẩu lần đầu `PasswordSetupModal` (`mustSetPassword: true`), `17` phòng học + `5` nhân viên quầy + `6` sinh viên, Header tối giản (Dropdown ngôn ngữ, Công tắc icon Sáng/Tối, Menu Tài khoản/Tiện ích) + trang `/login` 1 thẻ trung tâm, `compose.prod.yaml` + `infra/nginx/vps-tls.conf` + `scripts/backup-db.sh`/`restore-db.sh`. |
| **Round 5 Hoàn thiện Xác thực & Quên/Đặt lại Mật khẩu (`M1`–`M3`)** | `[EXISTS]` | Lược đồ token đặt lại mật khẩu (`password_reset_tokens`), ngăn xếp mail thuần JDK 25 (`JdkSmtpMailSender`, `HUST_POWER_MAIL_MODE=sandbox\|smtp\|disabled`, chặn tuyệt đối `sandbox` ở `prod`), API `POST /api/v1/auth/forgot-password` & `/reset-password` (chống liệt kê tài khoản, khóa sau `5` lần sai qua `REQUIRES_NEW`, thu hồi toàn bộ phiên qua `token_version` & `user_refresh_tokens`), biểu tượng Google 4 màu chính thức `GoogleBrandMark` (`--pl-brand-google-*`), xóa bỏ hoàn toàn khối tự điền tài khoản mẫu cũ và làm sạch placeholder hướng sinh viên (`vi`/`en`/`ja`), liên kết `"Quên mật khẩu?"` -> luồng `/forgot-password` 2 bước, và `.env.example`. |
| **Microservice, HustPower AI, Splash Động học & Flyway Hai Thư mục** | `[EXISTS]` | Flyway Chẵn/Lẻ 2 thư mục (`spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed`; `schema/V1__init_schema.sql` + `schema/V3__hardening_constraints.sql` với `20` bảng, `28` index tường minh, `5` ràng buộc `CHECK` thứ tự thời gian, `ai_config.guest_chat_enabled=FALSE`; `seed/V2__seed_initial_data.sql` với `14` tòa nhà, `5` ca học, `17` phòng, `287` bàn kèm quy tắc dây nối dài `CENTER_NO_OUTLET`, `288` ổ cắm, `5` quầy với `TQB-T4=0/10`, `46` pin, `1` `staff_users` + `13` `app_users` `!BOOTSTRAP_PENDING!`), microservice Python 3.12 + FastAPI `ai-service` (`8000` / dev `8001`) dùng chuỗi 6 tầng Groq/OrcaRouter/OpenRouter (`GROQ_API_KEY*`, `ORCAROUTER_API_KEY*`, `OPENROUTER_API_KEY*`), `RtkCompressor`, RBAC 3 vai trò bắt buộc xác thực (`401 UNAUTHORIZED_STAFF` khi chưa đăng nhập với `/chat`, `/history`, `/actions/confirm`), `BrandIntroSplash` động học 3 pha (`HustPowerLogo variant="splash"` `128x128`, 0 caro/thanh tiến độ/ngoặc góc/nhãn) + `antiCaroGuard`, `AiRobotTrigger` điêu khắc 3D + popup `AiAssistantDrawer` gọn kiểu Big-Tech (header `52–56px`, khung chat `>=72%`, 3 gợi ý nhanh, `pl-ai-history-popover`, thanh soạn thảo `rows=1` tắt Grammarly; ẩn hoàn toàn trên `/login`, `/forgot-password`, `/`, `/403`, `/404` và khi chưa đăng nhập), `/admin/ai` + biểu đồ SVG thuần, nút đáp ứng Icon+Text/Icon-Only (`43` icon Tier-1), `113` Backend UT + `66` Testcontainers IT, `76` pytest `ai-service` (`5` tệp), `253` Vitest (`35` tệp) và bộ E2E **`288` ca kiểm thử** (`39` tệp). |
| **Round 10 Workspace QR Tự phát triển, Quét Camera/Ảnh & Chọn Quầy Tầng 2** | `[EXISTS]` | Khởi tạo npm workspaces tại gốc (`packages/*`, `frontend`) đóng gói `@hust-power/qr-encoder@1.0.0` và `@hust-power/qr-decoder@1.0.0` chuẩn ISO/IEC 18004 không phụ thuộc runtime (`BarcodeDetector` + giải mã TS thuần GF(256) RS, đối chứng chéo với `qrcode` + `jsqr` trong `devDependencies`), `QrMatrixSvg` (`quietZone >= 4`, cực nền sáng `--pl-qr-bg`/`--pl-qr-fg` trên cả giao diện Sáng & Tối), `Permissions-Policy: camera=(self)`, hộp thoại `QrScannerModal` (camera `getUserMedia` + tải ảnh lên quét + máy quét HID), `LendingService.normalizeCheckoutLookup` (`powerlink://hold/<pickupCode>/<studentCode>`, tương thích `POWERLINK:HOLD:<id>:<pickupCode>`, khóa chặt `^PL-\d+$` không trôi sang khách lẻ, cho mượn khách lẻ MSSV 8 chữ số), tra cứu trả pin chéo quầy và nhấp quầy pin ở bản đồ Cấp 2 để điều hướng thẳng sang `/lending`. |

---

## 2. Bằng chứng Nghiên cứu Người dùng Định lượng (`docs/MVP資料_水1_名前なし.xlsx` & Google Sheet `rev 1273`)

Toàn bộ mức độ ưu tiên chức năng của MVP Phase 2 được truy xuất trực tiếp từ các buổi phỏng vấn có cấu trúc với **18 sinh viên HUST** (`Sheet 1`, `Sheet 2`, `Sheet 5`, `Sheet 6`, `Sheet 7`), được mở rộng tại phiên bản Google Sheet trực tuyến **`1273`** (`17` trang tính, bổ sung 4 tab quản lý tiến độ MVP Phase 2 `MVP(Phase2)開発進捗管理シート`, `のA`, `のB`, `（例）` và 4 tab `2回目のソリューションインタビュー...` cho mốc phỏng vấn giải pháp lần 2 ngày `16/12`).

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
- **Pin `100W PD` và Laptop Gaming `180W` (`Sheet 6 R8 N8, L8, R9` & `rev 1273`)**: Các dòng laptop gaming hiệu năng cao thường dùng bộ nguồn AC `180W`. Pin dự phòng USB-C PD `100W` giúp làm chậm tốc độ tụt pin khi biên dịch hoặc mô phỏng nặng thay vì sạc đầy `100%` ở mức tải tối đa — chi tiết kỹ thuật này được Hust Power hiển thị minh bạch trên từng thẻ thông tin quầy mượn.
- **Đa dạng cổng kết nối & dây cáp**: Một số laptop mỏng hoặc đời cũ vẫn sử dụng cổng nguồn DC chân tròn bên cạnh cổng USB-C PD, đòi hỏi quầy cho mượn phải chuẩn bị sẵn đầu chuyển laptop cổng tròn và pin tích hợp cáp Type-C liền.

### 2.3 Tần suất Sự cố, Địa điểm & Hạn chế của Cách đối phó Hiện tại (`Sheet 2 R4–R6`)

| Chỉ số | Kết quả Định lượng | Chi tiết Vận hành |
| --- | --- | --- |
| **Tỷ lệ gặp sự cố** | **`100%` (`18/18`)** | `55.6%` (`10/18`) thiếu ổ cắm `4–6` buổi/tuần; `44.4%` (`8/18`) gặp `1–3` lần/tuần. |
| **Giảng đường cũ (`D9`, `TC`, `D4`)** | **`61.1%` (`11/18`)** | Các phòng như `D9-306`, `D9-401`, `D9-501` có sức chứa `50–60+` sinh viên mỗi lớp nhưng chỉ bố trí `1–2` ổ cắm gần bục giảng hoặc sát tường; dãy bàn giữa hoàn toàn không có điện. |
| **Thư viện Tạ Quang Bửu (`TQB` T4–T5)** | **`38.9%` (`7/18`)** | Vẫn còn nhiều ghế trống nhưng toàn bộ chỗ ngồi cạnh ổ cắm đang hoạt động đều đã kín. |
| **Thời điểm xảy ra nghiêm trọng** | **`> 55%`** | Cạn pin đúng lúc làm bài thực hành Lab, nộp bài tập lớn gấp (ví dụ môn Công nghệ Web) hoặc điểm danh trực tiếp trên lớp. |
| **Tác động tâm lý tiêu cực** | **`94.4%` (`17/18`)** | `44.4%` ức chế vì gián đoạn mạch học; `22.2%` ngại ngùng/áy náy khi phải xin cắm nhờ hoặc mượn máy người lạ; `11.1%` thất vọng về cơ sở vật chất. |
| **Cách đối phó kém hiệu quả** | **`88.9%` (`16/18`)** | Phải quay về phòng trọ/ký túc xá (`20–30 phút` đi lại), ra quán cà phê (`30,000–50,000 VND`/lần), gập máy nghỉ học hoặc xoay sang dùng điện thoại. |

### 2.4 Hai Thách thức Cốt lõi & Kiểm chứng MVP Phase 1 (`Sheet 5, 6, 7`)

- **Thách thức 1**: Xóa bỏ nỗi lo bị trừ điểm, trễ hạn nộp bài và mất dữ liệu bài làm do sập nguồn đột ngột.
- **Thách thức 2**: Giải tỏa tâm lý ngại ngùng, áy náy khi phải nhờ vả người lạ chia sẻ ổ cắm hoặc mượn máy, giúp sinh viên chủ động hoàn toàn nhịp học tập.

**Kết quả kiểm thử MVP Phase 1 không giải thích trước (`18/18` sinh viên):**

- **`100%` (`18/18`)** nắm bắt được ý tưởng cốt lõi ngay lập tức.
- **`83.3%` (`15/18`)** tự hiểu độc lập cả hai nhánh tính năng (Bản đồ ổ cắm và Dịch vụ mượn pin `100W`).
- **`83.3%` (`15/18`)** chấm mức độ hấp dẫn đạt `>= 65%` (**`61.1%`** chấm `80%–95%`).
- **Mức độ ưu tiên tính năng (`Sheet 7 R7`)**: **`61.1%` (`11/18`)** chọn Giải pháp 2 làm tính năng ưu tiên (`44.4%` Bản đồ & Bộ lọc ổ cắm + `16.7%` Nút báo rời chỗ), trong khi **`38.9%` (`7/18`)** ưu tiên Giải pháp 1 (Xem tồn kho pin `100W`, giữ chỗ nhanh 5 phút, quét QR/MSSV 10 giây).
- **Kịch bản kích hoạt chính**: `55.6%` kiểm tra trước khi vào ca học, `27.8%` dùng cho buổi học nhóm / ôn thi nhiều giờ, và `16.7%` cần mượn pin khẩn cấp khi máy tụt dưới `15%`.

---

## 3. Phạm vi Không gian HUST, Quy ước Mã phòng & Lịch 12 Tiết học

### 3.1 Phân cấp Dữ liệu Động (`Sheet 7 C32`)

Hust Power mô hình hóa hạ tầng khuôn viên theo cây phân cấp điều khiển từ cơ sở dữ liệu thay vì màn hình tĩnh:

`Campus -> Building -> Floor / Room -> Desk -> Outlet / Power Strip`

### 3.2 Tòa nhà Kích hoạt (`4`) so với Tòa nhà Ngữ cảnh HUST (`10`)

| Nhóm tòa nhà | Mã tòa nhà | Cờ API (`powerLinkEnabled`) | Chi tiết & Dữ liệu Seed Hợp nhất (`seed/V2`) |
| --- | --- | --- | --- |
| **Tòa nhà kích hoạt Hust Power (`4`)** | `D9`, `TC`, `D4`, `TQB` | `true` (Dữ liệu bàn học, ổ cắm & quầy pin trực tiếp) | **17 phòng học mẫu** tại 4 tòa nhà kích hoạt + **5 tài khoản nhân viên quầy**: `D9` (quầy `D9-T1` / `staff_d9`; `D9-201`, `D9-302` 84 chỗ, `D9-306` 144 chỗ, `D9-401`/`D9-501` 224 chỗ), `TC` (quầy `TC-T1` / `staff_tc`; `TC-204` 156 chỗ, `TC-301`, `TC-402`), `D4` (quầy `D4-T1` / `staff_d4`; `D4-201`, `D4-302` 40 chỗ, `D4-402`), `TQB` (quầy `TQB-T3` / `staff_tqb3` & `TQB-T4` / `staff_tqb4`; `TQB-301`, `TQB-302`, `TQB-303`, `TQB-401`, `TQB-402`, `TQB-501`). Có thể bật/tắt động bởi `ADMIN`. |
| **Tòa nhà ngữ cảnh HUST (`10`)** | `C1`, `C2`, `C7`, `D3`, `D3-5`, `D5`, `D6`, `D7`, `D8`, `B1` | `false` (Chỉ phục vụ bối cảnh kiến trúc) | Hiển thị trên cả **Bản vẽ Kiến trúc 2D** và **3D HUST Thực tế** cùng 5 trục đường (`Đại Cồ Việt`, `Giải Phóng`, `Trần Đại Nghĩa`, `Tạ Quang Bửu`, `Lê Thanh Nghị`), 3 cổng (gồm `Cổng Parabol` lùi ~20m), `Quảng trường C1`, `Hồ Tiền` và `Sân vận động Bách Khoa`. Khi nhấn vào tòa nhà ngữ cảnh, thẻ thông tin kiến trúc sẽ thông báo giai đoạn mở rộng cảm biến và cung cấp nút **chuyển nhanh 1 chạm** tới tòa nhà hoạt động gần nhất. |

> **Làm rõ các ví dụ mã phòng HUST (`D3,5-201`, `C7-E301`, `B1-301a`)**: Mặc định chỉ **`D9`, `TC`, `D4` và `TQB`** có dữ liệu bàn học, ổ cắm và quầy pin sống. Các mã như `D3,5-201` (151,98 m², 192 chỗ), `C7-E301` (cánh `E`) và `B1-301a` (phòng tách `a/b`) là quy chuẩn đánh số phòng thực tế của HUST được bộ phân tích và chuẩn hóa tìm kiếm hỗ trợ (`D3,5` <-> `D3-5`, tiền tố cánh, hậu tố tách phòng) và đóng vai trò mục tiêu mở rộng ở Giai đoạn 3. Khi tìm kiếm các mã này, API trả về thông báo hướng dẫn ngữ cảnh và nút điều hướng 1 chạm tới tòa nhà Hust Power gần nhất thay vì lỗi `404` khó hiểu.

### 3.3 Ánh xạ Ca học 12 Tiết theo Thời gian thực (`Clock`, `Asia/Ho_Chi_Minh`)

HUST vận hành theo 12 tiết học mỗi ngày (`06:45–17:35`) cùng các khung giờ tự học buổi trưa và buổi tối (`Sheet 7 C31`). Hust Power xác định ca hiện tại thông qua bean `java.time.Clock` có thể tiêm (`UTC+7`):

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
2. **Bộ lọc Theo Nhóm & Tình trạng Trống (`Sheet 7 C33`)**:
   - Lọc phòng học và bàn ngồi theo `buildingCode`, `shiftCode`, `onlyAvailable`, `minFreePorts >= 1 / 2 / 3` (phục vụ nhu cầu học nhóm tại `TQB-501` hoặc các góc lớp) và `outletType`.
3. **An toàn Mù màu 4 Kênh theo `FB No.7` & Hướng dẫn nhanh 3 Bước (`Sheet 6 K4/I8`, `Sheet 7 E4`, `rev 1273`)**:
   - Triệt tiêu nhầm lẫn giữa **"Đang dùng"** và **"Không có ổ"** bằng cách mã hóa mỗi trạng thái qua **4 kênh độc lập**: token màu ngữ nghĩa + hình khối hình học riêng biệt + nét viền/vân gạch chéo + nhãn văn bản đa ngôn ngữ (`vi`/`en`/`ja`).
   - Cung cấp chú giải 4 kênh cố định trên bản đồ cùng hướng dẫn tương tác ngắn gọn 3 bước.
4. **Cơ chế Chống giữ chỗ ảo (`Sheet 7 C34`, giải quyết lo ngại của `38.9%` sinh viên)**:
   - **Đánh dấu đang ngồi 1 chạm (Check-in)**: Ghi nhận bàn/cổng sang trạng thái `IN_USE` một cách nguyên tử cho tài khoản sinh viên đã xác thực (`STUDENT` hoặc `ADMIN`).
   - **Thanh ghim chỗ đang sử dụng + Nút 1 chạm "Rời chỗ"**: Thanh `PinnedActiveBar` gọn `44px` trên di động và biểu ngữ cố định trên desktop, cho phép trả lại ổ cắm ngay khi rời khỏi bàn.
   - **Báo cáo trạng thái thực tế tại bàn**: Sinh viên có mặt trực tiếp có thể báo cáo `AVAILABLE`, `IN_USE` hoặc `MAINTENANCE` (ổ hỏng) kèm ghi chú tùy chọn, cập nhật `lastVerifiedAt` và tạo phiếu trạng thái `'OPEN'` cho Bảng điều khiển Quản trị xử lý.
   - **Tự động giải phóng khi hết ca**: Tác vụ dọn dẹp định kỳ (`FOR UPDATE SKIP LOCKED`) tự động đóng các phiên ngồi đã hết hạn tại thời điểm chuyển ca.
   - **Gợi ý phòng trống gần nhất cùng tầng**: Mọi bản đồ phòng đều trả về `nearbyAvailableRooms` trong cùng tầng hoặc cùng tòa nhà khi khu vực hiện tại đã kín ổ cắm.

---

## 5. Yêu cầu Chức năng MVP Phase 2 — Nhánh 2: Dịch vụ Mượn Pin 100W & Không gian Theo Vai trò

1. **5 Quầy cho Mượn HUST Theo Thời gian thực (`Sheet 7 C35`)**:
   - Theo dõi tồn kho pin `100W PD` và dây nối dài 3 ổ cắm trực tiếp tại `D9-T1`, `TC-T1`, `D4-T1`, `TQB-T3` và `TQB-T4`.
   - Thẻ thông số tương thích phần cứng minh bạch: `100W PD` (`2 cổng USB-C PD + 1 USB-A`), cáp USB-C gắn liền, trạng thái sẵn có đầu chuyển cổng tròn và **lưu ý laptop gaming `180W`**.
2. **Giữ chỗ nhanh 5 phút Nguyên tử & Gợi ý Quầy lân cận (`Sheet 7 C36`)**:
   - Sinh viên (đặc biệt khi pin laptop `< 15%`) giữ trước 1 bộ pin kèm tùy chọn dây nối dài trong `5 phút`, nhận mã `pickupCode` và `qrPayload`.
   - Khi quầy được chọn về `0/10`, API trả về lỗi RFC 9457 `409 Conflict` (`OUT_OF_STOCK`) kèm `suggestedAlternatives` trỏ tới quầy gần nhất còn tồn kho (ví dụ `TQB-T4` -> `TQB-T3`), cho phép chuyển quầy chỉ bằng 1 chạm.
3. **Quầy quét QR/MSSV 10 giây & Đếm ngược 2 giờ (`Sheet 7 C37`)**:
   - **Quầy trực Nhân viên (`/staff`, `/staff/terminal`, `STAFF` hoặc `ADMIN`)**: Mở hộp thoại `QrScannerModal` để quét trực tiếp qua camera `getUserMedia` hoặc tải ảnh mã QR (`decodeImageFile` qua `@hust-power/qr-decoder`), đồng thời hỗ trợ máy quét HID keyboard-wedge hoặc nhập mã số sinh viên (`MSSV`) để thực hiện `checkout`, `return`, `swap` (đổi pin mới đầy điện thay cho viên pin đã cạn) hoặc `restock` trong `< 10 giây`. Hỗ trợ chuẩn `powerlink://hold/<pickupCode>/<studentCode>`, định dạng cũ `POWERLINK:HOLD:<id>:<pickupCode>`, khóa chặt `PL-xxxx` chỉ khớp phiếu giữ chỗ, xuất pin khách lẻ bằng MSSV 8 chữ số và tra cứu QR/MSSV trả pin chéo quầy.
   - **Vòng đời lượt mượn 2 giờ (`120 phút`)**: Bộ đếm ngược thời gian thực tính từ `dueAt` của máy chủ, hiển thị **nhắc nhở trước khi hết hạn 10 phút** (tách biệt với ngưỡng khẩn cấp `< 60 giây` của lượt Giữ chỗ 5 phút), hỗ trợ **gia hạn 1 chạm `+30 phút` hoặc `+60 phút`** nếu quầy còn dư tồn kho và `extensionCount < maxExtensions`, đồng thời tự động chuyển sang trạng thái `OVERDUE` khi quá hạn trả.
4. **Phân quyền RBAC 3 Vai trò, Tự đăng ký, Quên mật khẩu & UX Tối giản (`Round 3`–`Round 5`)**:
   - **Tự đăng ký nhanh, Quên mật khẩu & Thiết lập mật khẩu lần đầu (`/login`, `/forgot-password`)**: Giao diện `/login` chuẩn production hỗ trợ tab `[Đăng nhập | Đăng ký nhanh]` (`POST /api/v1/auth/register` tạo `ROLE_STUDENT`), nút **Tiếp tục với Google** dùng logo 4 màu chính thức `GoogleBrandMark` (`oauth2` trên VPS hoặc `GoogleSandboxModal` khi dev cục bộ), placeholder sạch chỉ hướng dẫn sinh viên (`vi`/`en`/`ja`, không lộ mã nội bộ), liên kết `"Quên mật khẩu?"` ngay cạnh ô Mật khẩu dẫn sang luồng 2 bước `/forgot-password` (hỗ trợ mã xem trước ở chế độ `sandbox` cục bộ, bị chặn ở `prod`, thu hồi toàn bộ phiên cũ qua `token_version` và `user_refresh_tokens`), và hộp thoại **Thiết lập mật khẩu lần đầu** không thể bỏ qua (`PasswordSetupModal`) khi đăng nhập Google lần đầu (`mustSetPassword: true`).
   - **`STUDENT`** (`/map`, `/map/:buildingCode`, `/map/:buildingCode/:roomCode`, `/lending`): Bản đồ ổ cắm kép 2D/3D, check-in/rời chỗ/báo cáo bàn, giữ chỗ nhanh 100W và theo dõi đếm ngược.
   - **`STAFF`** (`/staff`, `/staff/terminal`): Giao diện quầy trực xuất/nhận/đổi/nhập kho 10 giây cho đủ 5 quầy (`staff_d9`, `staff_tc`, `staff_d4`, `staff_tqb3`, `staff_tqb4`); bị chặn (`403`) khi truy cập `/admin/*`.
   - **`ADMIN`** (`/admin`, `/admin/overview`, `/admin/buildings`, `/admin/users`, `/admin/reports`, `/admin/ai` cùng toàn quyền kiểm tra luồng sinh viên và quầy trực): Chỉ số tổng quan hệ thống, bật/tắt `powerLinkEnabled` và tên tòa nhà, quản lý người dùng/vai trò/quầy trực (bảo vệ tài khoản admin cuối cùng), phân loại xử lý báo cáo sự cố bàn học, và cấu hình AI / trạng thái 9Router / biểu đồ token.

### 5.1 Luồng Nghiệp vụ Khép kín Theo Vai trò

```mermaid
flowchart TD
  Unauth["Người dùng Chưa xác thực"] -->|"Không có Widget AI / API 401"| AuthGate["/login hoặc /forgot-password -> JWT HS256 / Google"]
  AuthGate -->|"ROLE_STUDENT"| Student["Sinh viên - ROLE_STUDENT"]
  AuthGate -->|"ROLE_STAFF"| Staff["Nhân viên quầy - ROLE_STAFF"]
  AuthGate -->|"ROLE_ADMIN"| Admin["Quản trị viên - ROLE_ADMIN"]
  Student -->|"/map 2D/3D Drill-Down"| DeskFlow["Check-in -> Thanh ghim -> Rời chỗ / Báo cáo"]
  Student -->|"/lending 5 Quầy"| HoldFlow["Giữ chỗ 5p -> 409 Gợi ý Quầy gần nhất"]
  Student -->|"AiRobotTrigger Đã xác thực"| StudentAI["ReAct Tools -> Xác nhận pendingAction"]
  Staff -->|"/staff/terminal < 10s"| CounterFlow["Quét QR/MSSV Xuất -> Đổi -> Trả -> Nhập kho"]
  HoldFlow -->|"Quét pickupCode"| CounterFlow
  Admin -->|"/admin/* 8 Endpoints"| AdminFlow["Bật tắt powerLinkEnabled / Xử lý Báo cáo / User"]
  Admin -->|"/admin/ai"| AiOps["Cấu hình 9Router & Thống kê Token"]
```

---

## 6. Yêu cầu Phi chức năng & Quy tắc Chống lạm dụng

- **Chuyển đổi Trực tiếp Ba ngôn ngữ & Header Tối giản**: Dropdown chọn ngôn ngữ (`VI`/`EN`/`JA`), công tắc icon Sáng/Tối (`role="switch"`), và Menu Tài khoản/Tiện ích hợp nhất hoạt động không cần tải lại trang; căn chỉnh `tabular-nums` cho toàn bộ mã phòng, số lượng và bộ đếm thời gian.
- **Giao diện Đáp ứng 4 Nhóm Thiết bị & WCAG 2.2 AA**: Kiểm chứng trên Mobile (`375x812`), Tablet (`768x1024`), Laptop (`1024–1439px`) và External Desktop (`1440–1920px+`, tối ưu `1920x1080`) ở cả chế độ Sáng và Tối.
- **Bất biến Đồng thời & Chống lạm dụng**:
  - Mỗi `studentCode` chỉ được giữ tối đa `1` lượt giữ chỗ/mượn pin đang hoạt động và `1` phiên ngồi bàn học đang hoạt động (được cưỡng chế bằng chỉ mục duy nhất từng phần trong PostgreSQL).
  - Tuyệt đối không xuất hiện tình trạng cho mượn quá tồn kho (`0` oversell) dưới tải tranh chấp cao (`UPDATE ... RETURNING` nguyên tử + ràng buộc `CHECK >= 0`).
  - Giới hạn tần suất theo bucket (`Bucket4j` -> HTTP `429` + `Retry-After`) trên toàn bộ endpoint ghi dữ liệu và xác thực, kết hợp cookie JWT RFC 7519 HS256 (`HUST_POWER_SESSION` + `HUST_POWER_REFRESH`), thu hồi token theo họ `user_refresh_tokens` và `token_version`, cùng Bearer RBAC trên toàn bộ route.

---

**Tài liệu liên quan**: [Quyết định Công nghệ](../TECH_STACK_DECISIONS.md) | [Định hướng Thiết kế](../DESIGN_DIRECTION.md) | [Nguồn Nghiên cứu Round 3](../research/ROUND3_SOURCES.md)
