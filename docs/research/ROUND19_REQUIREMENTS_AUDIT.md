# Round 19 — Kiểm toán Yêu cầu, Đánh giá Kỹ thuật Toàn dự án & Phân tách Phạm vi

- **Ngày đánh giá**: `2026-12-06`
- **Nhánh Git (chỉ đọc)**: `feat/r19-profile-feedback-optimize` (cắt từ `main` `f6929b5`)
- **Kho mã nguồn**: `D:\GitHub\hust-power-mvp` (`hust-power`)
- **Nguồn đối chiếu**:
  - Toàn bộ 17 trang tính của bảng khảo sát `MVP資料_水1_名前なし.xlsx` (đã trích xuất đầy đủ)
  - Góp ý chủ sở hữu `gop_y_chinh_sua/giao diện lending bỏ cột.txt` và đặc tả Round 19 (Mục 1–4)
  - Số đo baseline thực tế tại `tmp/rounds/r19/baseline/`

---

## English Executive Summary

This document provides the Stage 1 traceability audit and whole-project Staff-Engineer review for Round 19 of **Hust Power** (`D:\GitHub\hust-power-mvp`):

1. **Full Requirements Traceability (Section 2a)**: Maps every pain point, quantitative finding (`n = 18` HUST students, 100% affected by outlet scarcity), solution validation metric (`15/18 = 83.3%` positive), MVP Phase 2 sheet item, and Round 19 owner feedback across all 17 spreadsheet sheets to exact source files (`file:line`), classifying each as `Done`, `Partial`, `Missing`, or `Out of scope`.
2. **Whole-Project Staff-Engineer Review (Section 2b)**: Audits `backend` (Spring Boot 4.2.0 / Java 25), `frontend` (React 19.3 / TS 6.0 / R3F 9), `ai-service` (FastAPI / Python 3.12), PostgreSQL 18.7 migrations, Nginx/Docker Compose, CI/CD, backup/restore, accessibility, i18n, security, observability, and dead/duplicated code, backed by exact `file:line` references and raw baseline metrics (`CLS 0.3914`, `drawCalls 900/504`, `ETag` suppressed by Spring Security `no-store`, Nginx missing `keepalive` & `client_max_body_size 1m`).
3. **Scope Separation (Section 2c)**: Separates Round 19 in-scope fixes (all `High` findings, small/safe `Medium` findings, and Items 1–4) from larger architectural proposals (deferred with effort/risk ratings pending Team Lead approval).

---

## Mục 2a — Bảng truy vết Yêu cầu, Điểm nghẽn và Góp ý (17 Sheet + Góp ý Vòng 19)

| STT | Nguồn (Sheet / Tệp) | Yêu cầu / Điểm nghẽn / Góp ý | Vị trí triển khai hiện tại | Trạng thái | Bằng chứng & Ghi chú chi tiết |
| --- | --- | --- | --- | --- | --- |
| 1 | `Problem_Interview` (18 SV HUST: `No.1`–`No.18`), `CheckList` | 100% (`18/18`) thiếu ổ cắm điện: 55.6% (`10/18`) gặp `4–6` buổi/tuần; 44.4% (`8/18`) gặp `1–3` lần/tuần; giảng đường `D9`/`TC`/`D4` chiếm `61.1%` (`11/18`), `TQB` T4–T5 chiếm `38.9%` (`7/18`). | `backend/.../seed/V2__seed_initial_data.sql:5-89`, `OutletMapWorkspace.tsx` | Done | 4 tòa nhà bật (`D9`, `TC`, `D4`, `TQB`) + 10 tòa ngữ cảnh, 17 phòng thực tế (`D9-306/401/501`, `TQB-301..501`, `D4`, `TC`) với phân bố ghế thiếu ổ giữa phòng. |
| 2 | `Problem_Interview`, `Problem_Interview_FB` | Dãy bàn giữa không có ổ cắm (`CENTER_NO_OUTLET`); ổ cắm chỉ nằm sát tường hoặc cửa sổ dẫn tới ghế trống nhưng không dùng được laptop. | `V2__seed_initial_data.sql:92-469`, `RoomBlueprint2D.tsx`, `RoomBlueprint3D.tsx` | Done | 299 bàn học được phân vùng `WALL_OUTLET`, `WINDOW_OUTLET`, `CENTER_NO_OUTLET` và gắn `extension_cord_recommended = TRUE` ở dãy giữa. |
| 3 | `Problem_Interview` (`No.1`–`No.18`), `Solution_Interview` | Laptop chạy tác vụ nặng (IDE, Docker, MATLAB, VMware) trụ `1.5–2h` trong khi ca học kéo dài `3–4h`, tự học `TQB` `3–8h`; laptop gaming dùng sạc `180W` cần tư vấn rõ pin `100W PD`. | `V2__seed_initial_data.sql:480-502`, `CountersGrid.tsx:183-271` | Done | 5 quầy trực (`D9-T1`, `TC-T1`, `D4-T1`, `TQB-T3`, `TQB-T4`), spec `100W PD`, cảnh báo `gaming180wAdvisory`, đầu chuyển chân tròn & cáp USB-C tích hợp. |
| 4 | `Problem_Interview`, `Solution_Interview` (`Summary`) | Tốn `20–30 phút` quay về trọ hoặc `30,000–50,000 VND` ra quán cà phê khi hết pin; ngại hỏi cắm nhờ (`22.2%`). Cần kiểm tra trước khi đến phòng/quầy. | `TopologyController.java:19-22`, `RoomQueryController.java:22-40`, `CounterController.java:20-25` | Done | Tra cứu trực tiếp số cổng trống theo phòng, số pin & dây nối dài theo từng quầy trước khi di chuyển. |
| 5 | `Solution_Interview` (`Prep`, 18 câu trả lời, `Summary`) | 15/18 (`83.3%`) đánh giá tích cực giải pháp 2 phần: (1) Bản đồ ổ cắm theo ca học + chống giữ chỗ ảo; (2) Mượn pin dự phòng `100W PD` + dây nối dài. | `OutletMapWorkspace.tsx`, `LendingWorkspace.tsx`, `DeskLifecycleService.java` | Done | Hai không gian chức năng `/map` và `/lending` hoạt động liên thông (`PinnedActiveBar`, chuyển hướng chéo khi hết ổ cắm). |
| 6 | `Solution_Interview` (`No.2`, `No.7`, `No.12`), `MVP Phase 2` | Chống giữ chỗ ảo tại bàn học (sinh viên rời đi quên trả hoặc chiếm chỗ giả). | `DeskLifecycleService.java`, `DeskAutoResetSweeper.java`, `AdminService.java:429-518` | Done | Check-in theo ca HUST 5 khung giờ, nút "Rời chỗ", tự động reset hết ca (`auto_reset_at`), báo cáo cộng đồng 2 người cùng đồng thuận + admin duyệt. |
| 7 | `Solution_Interview` (`Prep`, `CheckList`), `MVP Phase 2` | Giữ chỗ nhanh 5 phút lấy mã QR + mã nhận pin (`PL-xxxx`), quầy hết pin phải gợi ý quầy gần nhất còn hàng (ví dụ `TQB-T4` -> `TQB-T3`). | `LendingService.java:120-198`, `CounterService.java`, `QuickHoldPanel.tsx`, `@hust-power/qr-*` | Done | `HOLD_TTL = 5 phút`, QR chuẩn ISO/IEC 18004, `OUT_OF_STOCK` trả về `suggestedAlternatives` theo khoảng cách campus. |
| 8 | `Solution_Interview` (`No.5`, `No.9`, `No.14`), `MVP Phase 2` (`main`, `A`, `B`) | Thủ tục quầy đơn giản (dùng MSSV + quét QR, không cọc tiền mặt rườm rà), hỗ trợ trả/đổi pin liên quầy. | `LendingService.java:317-480`, `StaffTerminalPanel.tsx`, `QrScannerModal.tsx` | Done | Quét QR camera/ảnh/HID 10 giây, hỗ trợ walk-in MSSV 8 chữ số (bật/tắt từ Admin), trả/đổi chéo quầy. |
| 9 | `MVP Phase 2` (`main`, `A`, `B`), `Prompt` R19 Mục 1 | Tài khoản sinh viên/nhân viên/admin đầy đủ: xem/sửa hồ sơ cá nhân (`displayName`; `email` chỉ đọc vì chưa có luồng xác minh email), đổi mật khẩu có kiểm tra mật khẩu cũ + NIST blocklist, tải ảnh đại diện lên Cloudinary (`crop` + xóa), menu tài khoản ARIA & trạng thái trực tuyến (`Online / Reconnecting / Offline / Server unavailable`). | `AuthController.java:226-235`, `AuthUserView.java:3-14`, `AppUserEntity.java:53-54`, `HealthBadge.tsx`, `HeaderBar.tsx:241-356` | Missing | DB đã có cột `app_users.avatar_url`, `.env.example:99-101` có `CLOUDINARY_*`, nhưng chưa có API `PATCH /auth/me`, `POST/DELETE /auth/me/avatar`, `POST /auth/change-password`, chưa có `avatarPublicId`, chưa có UI Hồ sơ & đổi trạng thái trực tuyến. |
| 10 | `MVP Phase 2` (`main`), `giao diện lending bỏ cột.txt:4`, `Prompt` R19 Mục 2 | Sinh viên tự chọn thời lượng mượn pin (`30/60/120/180/240` phút) có trần cấu hình đặt tên ở backend/admin (`60..480` phút); chỉ được gia hạn khi đồng hồ đếm ngược còn `<= 5 phút`; nhắc sớm trước `5 phút` đồng bộ với cửa sổ gia hạn. | `LendingService.java:40,249-288,1049`, `ActiveLoanPanel.tsx:54-63,170-197`, `clock.ts:15,71-85` | Partial | Hiện hardcode `LOAN_TTL = 120 phút` (`LendingService.java:40`), chưa có lựa chọn thời lượng khi giữ/giao pin; `extendLoan` chưa khóa cửa sổ `<= 5 phút` trước `dueAt`; nhắc `10 phút` hiện tại (`vi.ts:547-548`) gây mâu thuẫn với cửa sổ gia hạn `5 phút` và cần đồng bộ về `5 phút`. |
| 11 | `giao diện lending bỏ cột.txt:1-3`, `Prompt` R19 Mục 4 | Cho phép người dùng chưa đăng nhập xem `/lending` (và `/map`); giữ AI Assistant ở trạng thái yêu cầu đăng nhập. | `App.tsx:118-138,304-317,473-543`, `HeaderBar.tsx`, `SecurityConfig.java:135-144` | Partial | Backend đã `permitAll` cho `GET /topology/**`, `/rooms/**`, `/counters/**`, `/shifts/current`; nhưng Frontend `App.tsx` đang bọc `/map` và `/lending` trong `<RoleGuard>` và chuyển `/` về `/login`. |
| 12 | `giao diện lending bỏ cột.txt:1-2`, `Prompt` R19 Mục 4 | Giao diện `/lending`: bỏ cột `"giữ pin 5 phút"` cố định bên phải; bấm vào trạm trạng thái "sẵn sàng" luôn mở popup `QuickHoldModal` trước (nếu chưa đăng nhập thì hiện yêu cầu đăng nhập ngay trong popup); trạm "tạm hết pin" bị khóa, bấm không kích hoạt sự kiện. | `LendingWorkspace.tsx:184-219`, `CountersGrid.tsx:88-181`, `QuickHoldPanel.tsx` | Missing | Hiện đang hiển thị bố cục 2 cột với `QuickHoldPanel` luôn hiện bên phải, các thẻ trạm hết pin vẫn chọn được bình thường và chưa có popup đặt giữ pin. |
| 13 | `giao diện lending bỏ cột.txt:6-9`, `Prompt` R19 Mục 4 | Giao diện `/map`: xóa cột `"Danh sách phòng phù hợp"` bên trái, chuyển thành Sheet mặt bằng 3D (`RoomFloorSheet`) hiển thị toàn bộ phòng của tầng được chọn (cùng fallback 2D, click phòng phóng to Cấp 3, Esc quay lại tầng, danh sách phòng cho bàn phím/screen reader); sửa thanh tìm kiếm trên cùng chỉ tìm mã phòng/bàn có gợi ý tránh trùng lặp filter; thu gọn chú giải 4 kênh xuống ngay dưới bản đồ và bỏ dải chip/chú thích thừa. | `OutletMapWorkspace.tsx:1649-1879`, `OutletFilterBar.tsx:65-213`, `SpatialStage.tsx:539-669,745-747` | Missing | Hiện đang có 3 cột với `.pl-ws-rooms-rail` bên trái, thiếu endpoint `GET /api/v1/rooms/floor-map`, `OutletFilterBar` lặp ô chọn tòa nhà với danh sách/bản đồ, `MapLegend4Channel` nằm ở cột phải hoặc modal, còn dưới bản đồ là dải chip phòng/tòa và `pl-spatial-footer-hint`. |
| 14 | `MVP Phase 2` (`例`), `Solution_Interview_CheckList`, `Prompt` R19 Mục 3 | Tối ưu hóa toàn hệ thống theo số liệu baseline (CLS, TBT, WebGL draw calls, tải font JP, ETag/Cache, SQL `getRoomMap`/tìm phòng, Nginx keepalive, Postgres 18 tuning). | `tmp/rounds/r19/baseline/*`, `Main.tsx:14`, `AiRobotCanvas3D.tsx:475`, `WebConfig.java`, `nginx.conf`, `compose.yaml` | Partial | Đã có Caffeine + `ShallowEtagHeaderFilter` + `frameloop="demand"` ở `SpatialCanvas3D`, nhưng còn nhiều nút thắt đo được (CLS `0.3914`, `drawCalls 900/504`, `ETag` bị `no-store` chặn, font JP tải sẵn `182` tệp). |
| 15 | `Problem_Interview` / `Solution_Interview` (Ngữ cảnh tương lai) | Tích hợp IoT đo dòng điện tự động tại từng ổ cắm hoặc thanh toán tiền mặt/ví qua cổng thanh toán bên thứ 3. | Không có | Out of scope | Ngoài phạm vi MVP Phase 2 (sử dụng trạng thái check-in/báo cáo cộng đồng + vận hành quầy miễn phí cho sinh viên HUST). |

---

## Mục 2b — Đánh giá Kỹ thuật Toàn dự án (Staff-Engineer Review)

Toàn bộ phát hiện dưới đây được đối chiếu trực tiếp từ mã nguồn hiện tại và các tệp đo baseline tại `D:\GitHub\hust-power-mvp\tmp\rounds\r19\baseline\`.

### Mức độ High (Ưu tiên xử lý ngay)

1. **`ETag` bị vô hiệu hóa hoàn toàn trên các API công khai do Spring Security mặc định tiêm `Cache-Control: no-store`**
   - **Bằng chứng**: `backend/src/main/java/vn/edu/hust/powerlink/security/SecurityConfig.java:123` bật `headers()` mặc định mà không cấu hình lại `cacheControl`, nên `CacheControlHeadersWriter` chèn `Cache-Control: no-cache, no-store, max-age=0, must-revalidate` vào các endpoint không tự gọi `.cacheControl(...)`. Các controller công khai `TopologyController.java:20-22`, `RoomQueryController.java:22-40`, `CounterController.java:20-25`, `RoomMapController.java:20-26` đều trả về `ResponseEntity.ok(...)` không kèm `CacheControl`, khiến `ShallowEtagHeaderFilter` (`WebConfig.java:20-30`) bỏ qua việc sinh `ETag`. Số đo thực tế tại `tmp/rounds/r19/baseline/nginx_and_actuator.txt:35-44` xác nhận `/api/v1/topology/buildings` trả về `Cache-Control: no-cache, no-store, max-age=0, must-revalidate` và hoàn toàn thiếu header `ETag`.
   - **Tác động**: Client và Nginx không thể dùng `If-None-Match` (`304 Not Modified`), buộc tải lại toàn bộ JSON ở mỗi lượt chuyển tab/tầng.

2. **`RateLimitFilter` bỏ qua giới hạn tần suất cho toàn bộ đường dẫn `/api/v1/auth/me` (bao gồm cả thao tác ghi `PATCH`/`POST`/`DELETE`)**
   - **Bằng chứng**: `backend/src/main/java/vn/edu/hust/powerlink/security/RateLimitFilter.java:95-96` viết `!AUTH_ME_PATH.equals(uri)` mà không kiểm tra phương thức HTTP (`GET`), và chỉ so sánh chính xác chuỗi `/api/v1/auth/me`. Khi bổ sung `PATCH /api/v1/auth/me` và `POST/DELETE /api/v1/auth/me/avatar` ở Mục 1, cả `PATCH /api/v1/auth/me` lẫn tải ảnh đại diện có thể bị bỏ qua rate-limiter nếu không sửa điều kiện thành chỉ miễn trừ `GET /api/v1/auth/me` và gom `/api/v1/auth/me/**` vào nhóm rate-limit phù hợp.
   - **Bằng chứng liên quan**: `BearerAuthFilter.java:248-258` dùng danh sách URI thủ công (`requiresValidTokenWhenPresent`) thay vì kiểm tra tiền tố `/api/v1/auth/me/` và `/api/v1/auth/change-password`. Nếu thiếu khai báo ở đây, token hết hạn trên `/me/avatar` hoặc `/change-password` có thể đi qua filter trước khi Spring Security chặn.

3. **Giới hạn kích thước body Nginx (`1m`) chặn upload ảnh đại diện 2 MB trước khi tới Spring Boot**
   - **Bằng chứng**: `frontend/nginx.conf:14` và `infra/nginx/vps-tls.conf:63` đều khóa `client_max_body_size 1m;`, trong khi `backend/src/main/resources/application.yml` dùng ngưỡng multipart mặc định của Spring Boot (`1MB`). Ngoài ra `GlobalExceptionHandler.java` chưa xử lý riêng `MaxUploadSizeExceededException` để trả RFC 9457 `ProblemDetail` (`413` hoặc `400 VALIDATION_ERROR` bản địa hóa 3 ngôn ngữ).
   - **Tác động**: Mọi yêu cầu upload ảnh đại diện hợp lệ từ `1 MB` đến `2 MB` sẽ bị Nginx ngắt bằng HTML `413 Request Entity Too Large` thay vì qua backend kiểm tra magic bytes & chuẩn hóa lỗi JSON.

4. **CLS (Cumulative Layout Shift) trên `/map` và `/lending` vượt xa ngưỡng `0.05` của Core Web Vitals**
   - **Bằng chứng đo đạc**: `tmp/rounds/r19/baseline/browser_baseline.json:27,48,66` ghi nhận:
     - `/map` mobile (`390x844`): `cls = 0.3914`, `tbtMs = 1782`, `longTasks = 7`, `lcpMs = 1528`.
     - `/map` desktop (`1440x900`): `cls = 0.2903`, `tbtMs = 631`, `lcpMs = 2632`, `first3dMs = 2953`.
     - `/lending` desktop (`1440x900`): `cls = 0.0932`.
   - **Nguyên nhân gốc trong mã nguồn**:
     - `frontend/src/App.tsx:481,537` dùng `<RouteLoadingFallback />` (chiều cao ~60px) trước khi chunk `OutletMapWorkspace`/`LendingWorkspace` tải xong, đẩy footer và toàn trang nhảy mạnh khi mount.
     - `frontend/src/App.tsx:255-266` và `PinnedActiveBar.tsx:81-94` render thanh `PinnedActiveBar` theo flow bình thường phía trên `<Workspace>` chỉ sau khi fetch `/student/active-desk` và `/student/lending` trả về, khiến toàn bộ lưới `/lending` và `/map` tụt xuống (`CLS = 0.0932`).
     - `OutletMapWorkspace.tsx:1672-1714` hiển thị ô trống nhỏ khi `rooms = []` rồi phình ra danh sách `17` phòng (và bỏ cột này theo góp ý Mục 4 sẽ giải quyết phần lớn dịch chuyển trên `/map`).

5. **WebGL render dư thừa trên cả hai Canvas 3D: `AiRobotCanvas3D` chạy `60fps` liên tục ngay cả khi nhàn rỗi (`504` draw calls ở `/lending`, `900` ở `/map`)**
   - **Bằng chứng đo đạc**: `tmp/rounds/r19/baseline/browser_baseline.json:37-40,56-60,74-78` ghi nhận `drawCallsLastWindow = 504`, `trianglesLastWindow = 212800` ngay trên `/lending` (chỉ có trigger AI nhỏ `54px`) và `drawCallsLastWindow = 900`, `trianglesLastWindow = 380000`, `avgRafMs = 5` trên `/map` mobile!
   - **Nguyên nhân gốc trong mã nguồn**:
     - `frontend/src/features/ai-assistant/AiRobotCanvas3D.tsx:475` đặt `frameloop="always"`, vẽ ~14 draw calls mỗi khung hình liên tục ở ~60Hz kể cả khi người dùng không hover, không mở chat và `isStreaming = false`.
     - `frontend/src/features/spatial/CampusScene3D.tsx` tạo hàng trăm `<mesh>` rời rạc cho cây xanh, ghế đá, cột đèn, hàng rào, mặt tiền mà chưa gộp qua `InstancedMesh` hoặc `mergeGeometries`, làm mỗi frame cảnh campus tốn tới ~396 draw calls; đồng thời trên mobile `<768px` vẫn bật `shadows` (`shadow-mapSize={[1024, 1024]}` tại `SpatialCanvas3D.tsx:985-986`), đẩy TBT mobile lên `1782ms`.

6. **`main.tsx` nạp đồng bộ `@fontsource-variable/noto-sans-jp/wght.css` tạo `182` tệp font trong bundle dù ngôn ngữ mặc định là `vi`**
   - **Bằng chứng**: `frontend/src/main.tsx:14` import trực tiếp `@fontsource-variable/noto-sans-jp/wght.css`; `tmp/rounds/r19/baseline/frontend_bundle.txt:15,17-200` xác nhận `dist/assets` phình lên với hơn 120 chunk `.woff2` của bộ chữ Nhật (`noto-sans-jp-japanese-*.woff2`), làm tăng số tệp tĩnh, CSS `index.css` lên `214.02 kB` (`gzip: 51.24 kB`) và tranh chấp mạng/parse font lúc khởi động.

7. **Cổng truy cập khách bị chặn ở tầng định tuyến Frontend dù Backend đã mở công khai**
   - **Bằng chứng**: `frontend/src/App.tsx:137,304-308,473-543` ép toàn bộ `/map*` và `/lending` vào `<RoleGuard allowedRoles={['STUDENT', 'ADMIN']}>` và chuyển `/` về `/login`. Đồng thời `useWorkspaceController.ts` cần bỏ qua việc gọi `/api/v1/student/*` khi chưa đăng nhập để không phát sinh lỗi `401` hoặc chuyển hướng cưỡng bức về `/login` khi khách đang xem bản đồ hoặc trạm sạc.

### Mức độ Medium (Cần xử lý trong Round 19 hoặc lộ trình gần)

1. **`RoomMapService.getRoomMap` thực hiện 6 truy vấn SQL tuần tự cho mỗi lần mở bản đồ phòng**
   - **Bằng chứng**: `RoomMapService.java:55-82` gọi tách rời `findRoomContextByCode`, `findDesksByRoomId`, `findPortsByRoomId`, `findActiveHoldersByRoomId`, `findNearbyAvailableRooms`, `findAllBuildings` (khi lỗi). Số đo thực tế tại `tmp/rounds/r19/baseline/http_read_bench_clean.json:93-105` cho thấy `/api/v1/rooms/D9-306/map` là endpoint đọc chậm nhất (`seq_p99_ms: 61.228ms`, `conc20_rps: 406.62` so với `849 rps` của `/buildings`).
   - **Xử lý an toàn M1**: Gộp `findDesksByRoomId` + `findPortsByRoomId` + `findActiveHoldersByRoomId` (hoặc cache dữ liệu tĩnh phòng/tổng quan lân cận) giúp giảm xuống 2–3 truy vấn/request.

2. **`TopologyQueryRepository.findRoomSummaries` lặp 3 lần join `rooms JOIN buildings` trong cùng một câu SQL**
   - **Bằng chứng**: `TopologyQueryRepository.java:106-145` viết 3 nhánh quét lặp (`rooms r JOIN buildings b`, subquery `ds` join `rooms r0 JOIN buildings b0`, subquery `ot` join `rooms r0 JOIN buildings b0`). `tmp/rounds/r19/baseline/db_baseline.txt:156-225` ghi nhận `Planning Time: 2.697 ms` lớn hơn `Execution Time: 1.578 ms`.
   - **Xử lý an toàn M1**: Gom dùng chung CTE `scoped_rooms` và tận dụng Caffeine cache (`CacheNames.ROOMS` với TTL ngắn hoặc evict post-commit sau check-in/leave/report).

3. **Nginx thiếu `upstream ... keepalive` tới `backend`, mở/đóng kết nối TCP mới ở mỗi request**
   - **Bằng chứng**: `frontend/nginx.conf:93,103,115` và `infra/nginx/vps-tls.conf` dùng `proxy_pass http://backend:8080/...` trực tiếp không có block `upstream backend_pool` + `keepalive 32` + `proxy_set_header Connection ""` (trong khi `/api/v1/ai/` tại `frontend/nginx.conf:61-63` đã dùng đúng `resolver 127.0.0.11` + biến `$ai_service_upstream` để tránh lỗi Nginx khởi động khi `ai-service` không nằm trong `depends_on` của `frontend`). Số đo `http_read_bench_clean.json` cho thấy throughput qua Nginx giảm từ `1299 rps` (gọi thẳng backend) xuống `1070 rps` qua Nginx với overhead kết nối TCP lặp lại.

4. **PostgreSQL 18 container dùng cấu hình bộ nhớ mặc định `shared_buffers = 128MB`, `work_mem = 4MB`, `idle_in_transaction_session_timeout = 0`**
   - **Bằng chứng**: `tmp/rounds/r19/baseline/db_baseline.txt:16-30` ghi nhận `shared_buffers = 16384` (`128MB`), `work_mem = 4MB`, `effective_cache_size = 4GB` (mặc định giả định), `idle_in_transaction_session_timeout = 0` ở mức server (`compose.yaml` chưa truyền cờ tối ưu PG 18).

5. **`LendingService` hardcode `LOAN_TTL = 120 phút` và không kiểm tra cửa sổ gia hạn 5 phút; `ai-service` nhắc sai quy tắc**
   - **Bằng chứng**: `LendingService.java:40,269-273,1049`; `ai-service/app/agent/prompts.py:68-70` ghi cứng *"Active loan lasts 120 minutes, extendable by +30 or +60 minutes"*; `ai-service/app/agent/tools.py:2480-2580` chưa có tham số `requestedLoanMinutes` và chưa kiểm tra cửa sổ 5 phút trước khi tạo thẻ xác nhận `extend_loan`.

6. **`AuthUserView` & `AppUserAccountView` & `AdminUserView` bỏ qua cột `avatar_url` đã tồn tại trong schema `V1`**
   - **Bằng chứng**: `V1__init_schema.sql:193` đã tạo `avatar_url VARCHAR(500)`, `AuthService.java:505,536` đã lưu avatar từ Google OAuth vào DB, nhưng `AuthUserView.java:3-14`, `AppUserAccountView.java:3-30`, `AdminUserView.java:5-18`, và `frontend/src/api/types.ts:315-326` không xuất `avatarUrl` ra API/UI!

7. **Khởi động Backend mất `8.8s–13.3s` (`566 MB` image, `354 MiB` RAM) vì chưa kích hoạt AppCDS**
   - **Bằng chứng**: `tmp/rounds/r19/baseline/docker_metrics.txt:5-15,53-70` và `backend/Dockerfile:1-22` chạy thẳng `java -jar` với `-XX:MaxRAMPercentage=65.0` mà chưa dùng Spring Boot AOT/CDS (`-Djarmode=tools extract` + tạo `.jsa` lúc `docker build` tương thích `read_only: true` và `uid=100`), có thể rút ngắn đáng kể thời gian cold start khi deploy/rollback VPS.

8. **Tình trạng trùng/lệch đồng bộ giữa bảng cũ `staff_users` và bảng hợp nhất `app_users`**
   - **Bằng chứng**: `V2__seed_initial_data.sql:524-540` seed `counter_staff` ở **cả hai** bảng `staff_users` và `app_users`; `AuthService.java:135-156` (`staffLogin`) tìm `app_users` trước nhưng fallback sang `staff_users` (không có `token_version`, `email`, `avatar_url`), trong khi `BearerAuthFilter.java:169-175` vẫn giữ nhánh `isAllowedWithoutAppUserRow` và `ai-service/app/core/security.py:86-105` kiểm tra `app_users` trước khi đọc `staff_users`. Nếu không đồng bộ hoặc xử lý rõ hồ sơ cho nhân viên, tài khoản fallback `staff_users` không thể đổi mật khẩu hay cập nhật hồ sơ. *(Đề xuất xóa hẳn bảng `staff_users` là kiến trúc lớn — đưa vào Mục 2c Nhóm B; trong Round 19 chỉ cần đảm bảo `staffLogin`/hồ sơ ưu tiên `app_users` và trả `ProblemDetail` rõ ràng nếu thiếu bản ghi `app_users`).*

9. **`cspell.json` chỉ bật quy tắc bỏ qua chữ tiếng Việt có dấu cho `**/docs/vi/**/*.md`, chưa áp dụng cho `docs/research/*.md`**
   - **Bằng chứng**: `cspell.json:259-263` giới hạn `"filename": "**/docs/vi/**/*.md"`. Do `ROUND19_REQUIREMENTS_AUDIT.md` bắt buộc viết bằng tiếng Việt có dấu trong `docs/research/`, CI job `hygiene-and-docs` (`.github/workflows/ci.yml:72-78`) sẽ báo lỗi `cspell` trừ khi M3 cập nhật `cspell.json` bổ sung `"**/docs/research/*.md"` vào danh sách `overrides` (hoặc thêm từ điển).

10. **Tồn tại hai kịch bản test E2E / mock server & `AuthRateLimiter` lặp logic nhỏ với `SecurityHeaders`**
    - **Bằng chứng**: `e2e/src/mock-server.ts:95-102` sao chép thủ công chuỗi `Content-Security-Policy` thay vì đọc cấu hình dùng chung; `AuthRateLimiter.java` và `RateLimitFilter.java` quản lý hai cơ chế đếm riêng cho password-reset vs IP/user. Trong R19 M3/M4 cần đồng bộ CSP (`https://res.cloudinary.com`) ở cả `SecurityHeaders.java`, `frontend/nginx.security-headers.conf`, `infra/nginx/vps-tls.conf` và `e2e/src/mock-server.ts`.

### Mức độ Low (Cải tiến nhẹ / Quan sát & Bảo trì)

1. **`frontend/package.json` & CSS dư thừa**: `index.css` đạt `214.02 kB` (`frontend_bundle.txt:16`); `styles/workspace.css` dài `3,411` dòng chứa một số quy tắc cho bố cục cũ (`.pl-ws-rooms-rail` khi chuyển sang sheet cần dọn gọn để không giữ CSS chết).
2. **`HealthController.java` vs `/actuator/health`**: Cả `/api/health` (JDBC tự viết) và Spring Actuator `/actuator/health` cùng hoạt động; nên giữ nguyên để tương thích ngược E2E & monitoring (`compose.yaml`, `deploy.sh`).
3. **Quan sát & Metrics (`Observability`)**: `application.yml:59-60` chỉ expose `health`; chưa có structured JSON logging / Micrometer Prometheus endpoint (thuộc đề xuất mở rộng Nhóm B).
4. **Tính truy cập (A11y) & Tooltip/Error**: Khi nút gia hạn bị khóa do chưa tới cửa sổ 5 phút cuối hoặc trạm hết pin bị khóa trên `/lending`, cần giữ thuộc tính `aria-disabled="true"` / `disabled` kèm mô tả rõ nguyên nhân qua text hoặc `aria-describedby` (không chỉ dựa vào màu sắc, tuân thủ WCAG 2.2 AA 4 kênh).
5. **Kích thước file lớn (`God files`)**: `LendingService.java` (`1,107` dòng), `LendingRepository.java` (`1,237` dòng), `OutletMapWorkspace.tsx` (`1,880` dòng), `StaffTerminalPanel.tsx` (`1,577` dòng), `ai-service/app/agent/tools.py` (`2,774` dòng), `e2e/src/mock-server.ts` (`9,863` dòng). Tách các tệp này đòi hỏi tái cấu trúc rộng (đưa vào Nhóm B).

---

## Mục 2c — Phân tách Phạm vi Xử lý Round 19 so với Đề xuất Cải tiến Lớn

### Nhóm A — Triển khai trong Round 19 (Milestones M1–M4)

Bao gồm toàn bộ 4 hạng mục yêu cầu Round 19, toàn bộ phát hiện **High**, và các phát hiện **Medium** nhỏ/an toàn không phá vỡ kiến trúc:

- **Milestone M1 (Backend + Migrations `V11`/`V12`)**:
  - `V11` (schema, ràng buộc `requested_loan_minutes >= 30 AND <= 480 AND % 30 = 0`, `loan_reminder_minutes DEFAULT 5`) + `V12` (seed/defaults), đảm bảo tương thích hoàn toàn với `prod/V8` và giữ nguyên `V1`–`V10`.
  - Mục 1: `PATCH /api/v1/auth/me` (`displayName` only, `email` chỉ đọc, last-write-wins + `AUDIT` log), `POST /api/v1/auth/change-password` (khóa bi quan `findByUsernameForUpdate`, đồng bộ `app_users` & `staff_users`, NIST weak-password check, thu hồi token/reset-token, gửi mail thông báo, cấp mới token/cookie cho phiên hiện tại, rate limit IP + account, mã lỗi `CURRENT_PASSWORD_INVALID`, `PASSWORD_REUSE`, `PASSWORD_TOO_WEAK`, `PASSWORD_SETUP_REQUIRED`, `RATE_LIMIT_EXCEEDED`), `POST/DELETE /api/v1/auth/me/avatar` (thư mục theo môi trường `powerlink/<envTag>/avatars`, Cloudinary Signed HTTP API ngoài `@Transactional`, kiểm tra magic bytes + chặn WebP động + `ImageIO` metadata dimensions, `avatarUploadEnabled` trong `/auth/providers`, mã `MEDIA_UPLOAD_NOT_CONFIGURED` / `MEDIA_UPLOAD_FAILED` / `PAYLOAD_TOO_LARGE`), mở rộng `AuthUserView`/`AppUserAccountView`/`AdminUserView` trả `avatarUrl`.
  - Sửa lỗ hổng `RateLimitFilter` (`GET /api/v1/auth/me` only + bucket `CHANGE_PASSWORD`) và `BearerAuthFilter.requiresValidTokenWhenPresent` cho `/api/v1/auth/me/**` và `/api/v1/auth/change-password`.
  - Mục 2: Hỗ trợ lựa chọn thời lượng mượn (bội số 30 trong `30..effectiveMaxLoanDurationMinutes`), trần cấu hình `powerlink.lending.max-loan-duration-minutes` (env `HUST_POWER_MAX_LOAN_DURATION_MINUTES`, mặc định `240`) + `lending_settings.max_loan_duration_minutes`, cửa sổ gia hạn 5 phút cuối trước `dueAt`, mã lỗi `EXTENSION_WINDOW_NOT_OPEN` (409).
  - Mục 3 & 4 (Backend): Bổ sung `GET /api/v1/rooms/floor-map?buildingCode=...&floorNumber=...` (truy vấn batch + Caffeine cache), bật `Cache-Control` công khai hợp lệ để `ShallowEtagHeaderFilter` xuất `ETag` trên `TopologyController`, `RoomQueryController`, `CounterController`, `RoomMapController`, `LendingPolicyController` (sửa lỗi `no-store` của `SecurityConfig`); tối ưu `RoomMapService` (giảm số query tuần tự) và `TopologyQueryRepository.findRoomSummaries` (dùng CTE + Caffeine cache hợp lý).
  - Cập nhật CSP `SecurityHeaders.java` cho phép `https://res.cloudinary.com` trong `img-src`.

- **Milestone M2 (Frontend UX, 3D & Tối ưu hiệu năng)**:
  - Mục 1: Modal Hồ sơ tài khoản (`ProfileModal`) truy cập từ `HeaderBar` (xem/sửa `displayName`, hiển thị `email` chỉ đọc có giải thích, cắt ảnh vuông 1:1 trên Canvas + upload/xóa Cloudinary avatar khi `avatarUploadEnabled`), `ChangePasswordModal` (điều hướng tới `PasswordSetupModal` với tài khoản Google-only), tái cấu trúc menu tài khoản ARIA `role="menu"` / `role="menuitem"` (`min-height: 44px`), thay `"Trạng thái hệ thống"` thành `"Trạng thái / Trực tuyến"` (4 trạng thái + probe pause khi `document.hidden`), hiển thị avatar trên `HeaderBar`.
  - Mục 2 & 4 (`/lending`): Cho phép truy cập `/lending` và `/map` khi chưa đăng nhập; bỏ cột `"giữ pin 5 phút"` bên phải ở `/lending`; nhấp trạm "sẵn sàng" luôn mở `QuickHoldModal` trước (nếu chưa đăng nhập hoặc đang có phiên hoạt động thì xử lý ngay trong popup); khóa click đối với trạm "tạm hết pin"; hiển thị thẻ Active Hold / Active Loan rõ ràng khi có giao dịch; chọn thời lượng mượn (`30/60/120/180/240` phút), khóa nút gia hạn cho tới khi còn `<= 5 phút` và đồng bộ nhắc `5 phút`, cập nhật `StaffTerminalPanel.tsx` hỗ trợ `requestedLoanMinutes`.
  - Mục 4 (`/map`): Xóa cột `"Danh sách phòng phù hợp"` cố định bên trái và chuyển thành `RoomFloorSheet` (side sheet trên desktop/tablet, bottom sheet trên mobile) dựng **cảnh mặt bằng 3D của toàn bộ các phòng trên tầng được chọn** (reusing/extending `BuildingCutaway3D` & `RoomBlueprint3D` + fallback 2D `RoomBlueprint2D`, click phòng zoom Cấp 3, `Escape` về tầng, danh sách gọn cho bàn phím/screen reader); ô tìm kiếm trên cùng chỉ tìm mã phòng/bàn có gợi ý; chuyển chú giải 4 kênh tối giản xuống ngay dưới bản đồ, bỏ dải chip/chú thích thừa cũ.
  - Mục 3 (Frontend/3D): Chuyển `AiRobotCanvas3D` từ `frameloop="always"` sang `frameloop="demand"` (chỉ chạy animation khi hover/mở/streaming), gộp/instancing mesh lặp trong `CampusScene3D` & tắt shadow trên màn hình nhỏ `<768px`, loại bỏ CLS bằng kích thước dự trữ cho `RouteLoadingFallback` và `PinnedActiveBar`, tải động `@fontsource-variable/noto-sans-jp` chỉ khi chọn ngôn ngữ `ja`.

- **Milestone M3 (AI Service, Infra/Docker/Nginx & Tài liệu)**:
  - `ai-service`: Cập nhật `tools.py`, `backend_client.py`, `prompts.py` hỗ trợ `requestedLoanMinutes` và kiểm tra quy tắc gia hạn trong 5 phút cuối; đồng thời giữ nguyên khóa AI 401 với khách chưa đăng nhập.
  - `frontend/nginx.conf`, `frontend/nginx.security-headers.conf`, `infra/nginx/vps-tls.conf`: Thêm `upstream backend_pool { server backend:8080; keepalive 32; }` (giữ nguyên `resolver 127.0.0.11` + `$ai_service_upstream` trong `frontend/nginx.conf`), nâng `client_max_body_size 4m`, thêm `https://res.cloudinary.com` vào `img-src`.
  - `compose.yaml`, `compose.prod.yaml`, `.env.example`, `backend/Dockerfile`: Wire biến `CLOUDINARY_*` cho cả `backend` và `backend-dev`, cấu hình tham số PostgreSQL 18 (`shared_buffers`, `work_mem`, `effective_cache_size`, `idle_in_transaction_session_timeout`), bật build-time AppCDS `.jsa` trong `backend/Dockerfile` tương thích `read_only: true` và non-root `uid=100`.
  - Cập nhật `cspell.json` thêm `**/docs/research/*.md` vào override tiếng Việt và cập nhật tài liệu `README.md`, `docs/{vi,en,ja}/*` (bao gồm runbook biến `CLOUDINARY_*` trên VPS).

- **Milestone M4 (E2E Tests & Nghiệm thu Round 19)**:
  - Cập nhật `e2e/src/mock-server.ts` & các test cũ bị ảnh hưởng bởi bỏ guard `/map`/`/lending`, thay đổi layout `/lending` + `/map`, cửa sổ gia hạn 5 phút.
  - Bổ sung test nghiệm thu cho Profile/Cloudinary (mock HTTP), Change Password, Loan Duration & 5-minute extension window, Unauthenticated browse + AI gate, và đo lại toàn bộ chỉ số sau tối ưu (browser CLS/TBT/drawCalls, HTTP/ETag, DB query, Docker footprint) đối chiếu trực tiếp với `tmp/rounds/r19/baseline/`.

### Nhóm B — Đề xuất Cải tiến Lớn (CHƯA triển khai nếu chưa có phê duyệt của Team Lead)

| STT | Đề xuất | Lợi ích kỳ vọng | Nỗ lực (Effort) | Rủi ro (Risk) | Lý do tách khỏi R19 |
| --- | --- | --- | --- | --- | --- |
| 1 | Hợp nhất hoàn toàn và xóa bảng `staff_users` (chuyển mọi caller `staff-login` sang `app_users`) | Loại bỏ trạng thái song song `staff_users` vs `app_users`, thống nhất JWT `ver`, email và avatar cho nhân viên | M (`3–5 ngày`) | Medium (ảnh hưởng tương thích ngược `POST /staff-login` và toàn bộ IT/E2E) | Cần kiểm tra kỹ các tích hợp kế thừa trước khi drop bảng |
| 2 | Phân tách module các tệp quá lớn (`LendingService.java`, `OutletMapWorkspace.tsx`, `tools.py`, `mock-server.ts`) | Giảm độ phức tạp bảo trì, dễ test đơn vị độc lập và tăng tốc biên dịch | L (`1–2 tuần`) | Medium (dễ lệch merge / phá cấu trúc import trên nhiều test) | Không mang lại giá trị chức năng trực tiếp trong R19, tăng rủi ro hồi quy |
| 3 | Tích hợp Redis cho distributed Rate Limit (Bucket4j) và shared Cache (Caffeine -> Redis) | Cho phép scale backend đa replica (horizontal scaling) không bị chia mảnh quota | L (`1–2 tuần`) | High (thêm dịch vụ hạ tầng mới, cấu hình failover và tăng RAM VPS) | Hạ tầng hiện tại chạy single-node Docker Compose, vi phạm ràng buộc không thêm dependency mới |
| 4 | Xuất metrics Prometheus + OpenTelemetry tracing (`/actuator/prometheus`, Grafana dashboard) | Giám sát độ trễ P99, tỉ lệ hit cache và lỗi LLM theo thời gian thực | M (`3–5 ngày`) | Low–Medium (thêm thư viện Micrometer registry + cấu hình scrape) | Vượt ngoài ràng buộc zero new third-party dependencies ở R19 |
| 5 | Lưu trữ / phân vùng (`partitioning`) theo tháng cho bảng log `ai_usage_logs` và `desk_sessions` | Giữ kích thước index nhỏ khi dữ liệu vận hành tăng qua nhiều học kỳ HUST | M (`3–4 ngày`) | Medium (migration DDL phức tạp trên dữ liệu đang chạy) | Lượng bản ghi MVP hiện tại chưa gây phình bảng, cần chốt chính sách lưu trữ dữ liệu trước |
