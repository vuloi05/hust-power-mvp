<!-- cspell:words PDPL -->
# 04 — Kiến trúc Giao diện Kép 2D/3D, Bộ định tuyến, Design Tokens & Hệ thống SVG 2 Tầng (`docs/vi/04-frontend-3d-and-design.md`)

**Điều hướng**: [README](../../README.md) | [01. Đặc tả Sản phẩm](01-product-specification.md) | [02. Kiến trúc & Backend](02-architecture-and-backend.md) | [03. API & Cơ sở dữ liệu](03-api-and-database.md) | **04. Giao diện 3D & Thiết kế** | [05. Hướng dẫn Docker & Demo](05-docker-demo-runbook.md)

---

## 1. Bản sắc "Bản vẽ Kỹ thuật HUST" & Hiến chương Anti-AI-Slop

**Hust Power** từ chối các mẫu giao diện SaaS/AI đại trà và mọi nền kẻ caro/lưới/chấm để theo đuổi **Direction A ("HUST Technical Blueprint")** (`docs/DESIGN_DIRECTION.md`), được lựa chọn thay cho Warm Editorial (Direction B) và Dark-First Neon Console (Direction C) nhằm đảm bảo độ rõ nét trong giảng đường đầy nắng (`D9`/`TC`/`D4`) và phân tách trạng thái rành mạch.

### Quy tắc Bắt buộc Chống giao diện AI Đại trà & Cấm Nền Caro Toàn cục

1. **Không dùng gradient SaaS tím/xanh/cyan và CẤM TUYỆT ĐỐI nền kẻ caro / lưới ô vuông / bàn cờ / chấm bi / giấy kẻ ô trên toàn ứng dụng** — bao gồm mọi trang, `BrandIntroSplash`, thẻ, modal, hình vẽ `ComplexSvg.tsx` và cảnh 3D (được khóa tự động bởi `antiCaroGuard.test.ts`; vẫn giữ nguyên vân gạch chéo `45deg` hỗ trợ mù màu, khung nan cửa sổ 3D, nét đứt trục biểu đồ SVG và thuộc tính bố cục CSS `display: grid`). Mọi bề mặt dùng nền kiến trúc sạch (`--pl-bg-canvas`, `--pl-bg-surface`, `--pl-bg-subtle`) kèm viền cấu trúc `1px`.
2. **Không dùng thẻ shadcn/Tailwind mặc định hay `backdrop-blur` tràn lan** — dùng các bảng điều khiển kỹ thuật đặc để giữ nguyên độ tương phản khi đặt đè lên lớp bản đồ 2D/3D.
3. **Không dùng lưới 3 thẻ hero đều nhau, mảng màu blob trang trí hay bố cục căn giữa mọi thứ** — sử dụng không gian làm việc vận hành bất đối xứng tối ưu cho thao tác quét nhanh 5 giây giữa hai ca học.
4. **Tuyệt đối không emoji và không thư viện biểu tượng ngoài** — nghiêm cấm import Lucide, Heroicons, Font Awesome, Material, Feather, Phosphor hoặc Tabler.
5. **Không dùng mã màu hex cứng hay khoảng cách tùy tiện** — mọi giá trị thị giác đều đi qua CSS custom properties `--pl-*` dẫn xuất từ W3C DTCG `v2.0.0`.

---

## 2. Design Tokens (`v2.0.0`, Round 3) & Ma trận Tương phản WCAG 2.2 AA

### 2.1 Đồng bộ Token Round 3 & Round 11 (`frontend/src/styles/tokens.css`)

| Chỉ số / Token | Nền tảng Round 1–2 | Đồng bộ Round 3–11 (`tokens.css` & `DESIGN_DIRECTION.md`) |
| --- | --- | --- |
| **Bề mặt & Viền Chế độ Sáng** | `#F6F7F9` / `#EAEEF3` / `#D0D7E2` / `#647284` | `--pl-bg-canvas: #F6F6F3`, `--pl-bg-subtle: #EFEFE9`, `--pl-bg-grid: #E3E3DC`, `--pl-border-subtle: #E2E2DA`, `--pl-border-control: #6B7280` |
| **Bề mặt & Viền Chế độ Tối** | `#0D131A` / `#151E29` / `#1E2938` / `#2A374A` | `--pl-bg-canvas: #0B0F17`, `--pl-bg-surface: #111827`, `--pl-bg-subtle: #1A2232`, `--pl-bg-grid: #243044`, `--pl-border-subtle: #243044` |
| **Nhấn Thương hiệu & Độ rộng Tối đa** | `--pl-max-workspace: 1680px` | Bổ sung `--pl-brand-accent` (`#B45309` Sáng / `#FBBF24` Tối) cho `HustPowerLogo` và `--pl-qr-bg: #FFFFFF` / `--pl-qr-fg: #111827` bảo toàn cực nền sáng mô-đun tối cho mã QR trên cả hai giao diện; mở rộng `--pl-max-workspace: 1840px` cho màn hình `1920x1080` |
| **Token Mật độ & Chuyển động TopCV Round 11 (`[TARGET]`)** | Nút cố định `44px`, bo góc `4–8px` | `--pl-control-h: 38px` (khung `36–40px`) và `--pl-control-compact-h: 34px` trong `@media (pointer: fine) and (min-width: 768px)` (giữ nguyên `--pl-touch-min: 44px` trên `< 768px`, `pointer: coarse` và `.pl-auth-shell`); bổ sung `--pl-radius-card: 12px`, `--pl-radius-pill: 999px`, `--pl-duration-hover: 160ms` (`0ms` khi `prefers-reduced-motion: reduce`), `--pl-shadow-hover` (`0 8px 24px rgba(17,24,39,0.10)` sáng / `0 10px 28px rgba(0,0,0,0.55)` tối) |
| **Chuỗi Font Tự lưu trữ** | `@fontsource/*` | `@fontsource/be-vietnam-pro`, `@fontsource/inter`, `@fontsource/jetbrains-mono`, `@fontsource-variable/noto-sans-jp` (`build.assetsInlineLimit: 0`) |

### 2.2 Ma trận 26 Cặp màu Đạt chuẩn WCAG 2.2 AA (`>= 4.5:1` Chữ, `>= 3.0:1` Đồ họa/UI)

| Cặp Token | Hex Chế độ Sáng | Tỷ lệ Sáng | Hex Chế độ Tối | Tỷ lệ Tối |
| --- | --- | --- | --- | --- |
| `text.primary` / `bg.canvas` | `#111827` / `#F6F6F3` | `16.38:1` | `#F1F5F9` / `#0B0F17` | `17.51:1` |
| `text.primary` / `bg.surface` | `#111827` / `#FFFFFF` | `17.74:1` | `#F1F5F9` / `#111827` | `16.19:1` |
| `text.secondary` / `bg.surface` | `#475569` / `#FFFFFF` | `7.58:1` | `#CBD5E1` / `#111827` | `11.95:1` |
| `text.muted` / `bg.subtle` | `#556275` / `#EFEFE9` | `5.37:1` | `#9BA9BD` / `#1A2232` | `6.68:1` |
| `border.control` / `bg.surface` | `#6B7280` / `#FFFFFF` | `4.83:1` | `#7E8FA6` / `#111827` | `5.38:1` |
| `border.control` / `bg.subtle` | `#6B7280` / `#EFEFE9` | `4.19:1` | `#7E8FA6` / `#1A2232` | `4.83:1` |
| `brand.primary` / `bg.surface` | `#A6192E` / `#FFFFFF` | `7.50:1` | `#F27484` / `#111827` | `6.43:1` |
| `brand.accent` / `bg.surface` | `#B45309` / `#FFFFFF` | `5.02:1` | `#FBBF24` / `#111827` | `10.63:1` |
| `brand.subtleFg` / `brand.subtle` | `#871324` / `#FCEEEF` | `8.66:1` | `#FCA5B0` / `#3A161E` | `8.49:1` |
| `text.inverse` / `brand.primary` | `#FFFFFF` / `#A6192E` | `7.50:1` | `#0B0F17` / `#F27484` | `6.95:1` |
| `focus.ring` / `bg.canvas` | `#005FCC` / `#F6F6F3` | `5.53:1` | `#60A5FA` / `#0B0F17` | `7.54:1` |
| `outletAvailable.fg` / `bg` chip | `#046C4E` / `#E3F7F0` | `5.78:1` | `#34D399` / `#0C2E24` | `7.63:1` |
| `outletAvailable.solid` / `canvas` | `#046C4E` / `#F6F6F3` | `5.95:1` | `#34D399` / `#0B0F17` | `9.98:1` |
| `outletAvailable.solidInk` / `solid` | `#FFFFFF` / `#046C4E` | `6.44:1` | `#062118` / `#34D399` | `8.82:1` |
| `outletInUse.fg` / `bg` chip | `#8A4B00` / `#FEF3DC` | `6.18:1` | `#FBBF24` / `#332208` | `9.16:1` |
| `outletInUse.solid` / `canvas` | `#9A4700` / `#F6F6F3` | `5.92:1` | `#FBBF24` / `#0B0F17` | `11.49:1` |
| `outletInUse.solidInk` / `solid` | `#FFFFFF` / `#9A4700` | `6.41:1` | `#1A1102` / `#FBBF24` | `11.18:1` |
| `noOutlet.fg` / `bg` chip | `#475569` / `#EBEEF2` | `6.51:1` | `#CBD5E1` / `#1E293B` | `9.85:1` |
| `noOutlet.solid` / `canvas` | `#526071` / `#F6F6F3` | `5.93:1` | `#94A3B8` / `#0B0F17` | `7.48:1` |
| `noOutlet.solidInk` / `solid` | `#FFFFFF` / `#526071` | `6.42:1` | `#0D131A` / `#94A3B8` | `7.28:1` |
| `maintenance.fg` / `bg` chip | `#B82914` / `#FDECE8` | `5.45:1` | `#FF8E72` / `#3B150D` | `7.21:1` |
| `maintenance.solid` / `canvas` | `#C23616` / `#F6F6F3` | `5.06:1` | `#FF6B4A` / `#0B0F17` | `6.81:1` |
| `maintenance.solidInk` / `solid` | `#FFFFFF` / `#C23616` | `5.48:1` | `#0D131A` / `#FF6B4A` | `6.62:1` |
| `powerbankReady.fg` / `bg` chip | `#0B5394` / `#E6F1FC` | `6.85:1` | `#7DD3FC` / `#0C283B` | `9.11:1` |
| `powerbankReady.solid` / `canvas` | `#0D5DA3` / `#F6F6F3` | `6.23:1` | `#38BDF8` / `#0B0F17` | `8.95:1` |
| `powerbankReady.solidInk` / `solid` | `#FFFFFF` / `#0D5DA3` | `6.75:1` | `#071D2B` / `#38BDF8` | `8.04:1` |

---

## 3. An toàn Mù màu 4 Kênh & Hệ thống SVG Custom 2 Tầng

### 3.1 Mã hóa Trạng thái 4 Kênh (WCAG 2.2 SC 1.4.1)

Mọi ký hiệu trên bản đồ và nhãn chú giải đều kết hợp 4 kênh độc lập (màu sắc + hình khối + nét/vân + nhãn chữ) giúp người dùng mù màu đỏ-lục (Protanopia/Deuteranopia), mù màu lam-vàng (Tritanopia) hoặc màn hình đơn sắc không bao giờ nhầm lẫn giữa **"Đang dùng"** và **"Không có ổ"**:

| Trạng thái | Kênh 1: Màu (Sáng / Tối) | Kênh 2: Hình khối | Kênh 3: Viền / Vân phủ | Kênh 4: Nhãn (`vi` / `en` / `ja`) |
| --- | --- | --- | --- | --- |
| `outlet-available` | `#046C4E` / `#34D399` | Hình tròn đặc + 2 lỗ ổ cắm | Viền liền `2px` + lõi đặc | `Còn ổ trống` / `Available` / `空きあり` |
| `outlet-in-use` | `#9A4700` / `#FBBF24` | Hình thoi bo góc xoay | Viền `2px` + vân gạch chéo `45deg` | `Đang dùng` / `In Use` / `使用中` |
| `no-outlet` | `#526071` / `#94A3B8` | Hình vuông rỗng + gạch ngang | Viền nét đứt `1.5px` (`3 2`) | `Không có ổ` / `No Outlet` / `電源なし` |
| `maintenance` | `#C23616` / `#FF6B4A` | Tam giác cảnh báo + dấu chéo `X` | Viền ngoài `2px` + dấu `X` sắc nét | `Hỏng / Bảo trì` / `Maintenance` / `点検中` |
| `powerbank-ready` | `#0D5DA3` / `#38BDF8` | Khối pin dọc dạng viên nang | Viền `2px` + vạch mức pin 3 thanh | `Pin 100W sẵn sàng` / `100W Ready` / `100W貸出可` |

### 3.2 Quy trình SVG Custom Tier 1 (`24x24`), Tier 2 (`>= 32px`) & `HustPowerLogo`

- **Tier 1 (`Icon.tsx` + `svgo.config.mjs`)**: `viewBox="0 0 24 24"`, vùng đệm an toàn `2px`, nét vẽ `1.75px`, chỉ dùng `currentColor`, `focusable="false"`, không chứa thẻ `<title>`, bao gồm **`49` biểu tượng** (`pl-outlet`, `pl-power-bank`, `pl-desk`, `pl-building`, `pl-laptop-low-battery`, `pl-extension-cord`, `pl-refresh`, `pl-camera`, `pl-upload`, `pl-floorplan`, cùng cặp `pl-zoom-in` / `pl-zoom-out` và biểu tượng điều hướng). `StatusMarker.tsx` sử dụng `React.useId()` cho các `<pattern>` lặp lại.
- **Tier 2 & QR Nội bộ (`HustPowerLogo.tsx`, `QrMatrixSvg.tsx`, `public/favicon.svg`, `ComplexSvg.tsx`, `svgo.tier2.config.mjs`)**:
  - **Hiển thị & Quét Mã QR Chuẩn ISO/IEC 18004 (`@hust-power/qr-encoder`, `@hust-power/qr-decoder`, `QrMatrixSvg.tsx`, `QrScannerModal.tsx`, `qrDecodeWorker.ts`, `qrPayload.ts`)**: `QrMatrixSvg.tsx` mã hóa trực tiếp payload phiếu giữ chỗ (`powerlink://hold/<pickupCode>/<studentCode>`) bằng `@hust-power/qr-encoder` (`0` phụ thuộc runtime, `<path>` gộp nét ngang gọn nhẹ, `viewBox` động với `quietZone >= 4`, `data-qr-version`, `data-qr-modules`) và luôn hiển thị mô-đun tối trên nền sáng (`--pl-qr-bg`/`--pl-qr-fg`) ở cả chế độ Sáng và Tối. Trên `/staff/terminal`, `QrScannerModal.tsx` tải lười theo nhu cầu và dùng `@hust-power/qr-decoder` (`BarcodeDetector` có cache + giải mã TS thuần ISO/IEC 18004 GF(256) RS, `0` phụ thuộc runtime) cùng các nâng cấp `[TARGET]` Round 11: bộ đệm tái sử dụng `QrScratchBuffers`, thu nhỏ ảnh box-average, làm nét unsharp-mask `3x3` cứu khung hình mờ, chuẩn hóa tương phản theo phân vị histogram, tháp đa tỷ lệ (`720px`/`1280px` ở `'fast-video'` và tối đa `2048px` ở `'thorough'`), theo dõi vùng ROI an toàn kèm fallback toàn khung hình bắt buộc, lập lịch khung hình `requestVideoFrameCallback`, cấu hình camera `1280x720` + lấy nét liên tục, và tách giải mã khỏi main thread bằng module Web Worker (`qrDecodeWorker.ts` qua `OffscreenCanvas` + dự phòng `ImageData` dưới CSP `worker-src 'self'`), kết hợp `"Tải ảnh lên để quét"` (`decodeImageFile`), chuẩn hóa HID `parsePowerLinkQrPayload` và tra cứu chéo quầy.
  - **Biểu tượng Thương hiệu Thủ công (`HustPowerLogo.tsx`)**: Hỗ trợ `'mark'`/`'lockup'` (`viewBox="0 0 64 64"`, kết hợp cổng Parabol đặc trưng của HUST với mạch dẫn nguồn `100W` qua 4 lớp `<g>` ngữ nghĩa và `useId()` `hp-arch-*`, `hp-bolt-*`, `hp-ring-*`, `hp-clip-*`) VÀ biến thể **`'splash'` (`128x128` SVG, không thẻ `<rect>`, dùng `m.path`/`m.circle` + `useId()` `hp-splash-*`)** cho `BrandIntroSplash` động học 3 pha, đi kèm `frontend/public/favicon.svg` tự thích ứng Sáng/Tối (`@media (prefers-color-scheme: dark)`).
  - **Mặt cắt Phần cứng & Kiến trúc (`ComplexSvg.tsx`)**: Cấu tạo pin `100W PD`, đầu chuyển cổng tròn, dây nối dài 3 ổ và hình khối HUST (`D9`, `TQB`, `C7` hình chữ E, `Cổng Parabol`) trên nền sạch `--pl-bg-subtle`/`--pl-bg-canvas` (tuyệt đối không chứa `<pattern>` giấy kẻ ô).
  - **SVGO cho Tier 2 (`svgo.tier2.config.mjs`)**: Thiết lập `cleanupIds: false` và `removeUselessDefs: false` để bảo toàn `<defs>` trong khi vẫn loại bỏ `<title>` và metadata trình chỉnh sửa.

---

## 4. Bộ định tuyến Tường minh, Giao diện Auth/Admin & Không gian Kép 2D/3D HUST

### 4.1 Bộ định tuyến Native History API, UX Tối giản (`F9`–`F11`) & Luồng Auth/Admin (`src/router/`, `features/auth/`, `features/workspace/`, `features/admin/`)

- **Không thêm Thư viện Định tuyến Ngoài**: Bộ định tuyến History API tự xây dựng (`RouterContext.tsx`, `Routes.tsx`, `RoleGuard.tsx`, `Link.tsx`, `matchRoute.ts`, `sanitizeNextPath`) đồng bộ nút Back/Forward qua `popstate`, chặn open-redirect trên `?next=` (bao gồm `/forgot-password`), khôi phục phiên qua `GET /api/v1/auth/session` (chỉ gọi `POST /api/v1/auth/refresh` trong `api/client.ts` khi `canRefresh === true`, bỏ qua `NON_REFRESHABLE_AUTH_PATHS` gồm `/v1/auth/forgot-password` & `/v1/auth/reset-password`, tránh `401` cho khách vãng lai).
- **Header Tối giản & Tinh gọn Bố cục (`F9`, `F11`)**:
  - `LanguageSwitcher`: Dropdown listbox gọn (`VI`/`EN`/`JA` + `Tiếng Việt`/`English`/`日本語`, hỗ trợ điều hướng phím Arrow/Home/End/Escape).
  - `Select` dùng chung chuẩn WAI-ARIA APG (`src/components/Select/Select.tsx`): Thay thế toàn bộ thẻ `<select>` gốc trên toàn ứng dụng (`OutletFilterBar`, `ShiftStatusBar`, `DeskInspectorDrawer`, `QuickHoldModal`, `StaffTerminalPanel`, `AdminAiPage`, `AdminReportsPage`, `AdminUsersPage`), render `role="listbox"` qua `document.body` Portal (`data-pl-select-open="true"`), xử lý `Escape` ở pha capture không làm đóng modal cha, gõ tìm kiếm không phân biệt dấu (`normalize('NFD')`), tự lật hướng gần mép màn hình và đạt vùng chạm `>= 44px` trên màn hình cảm ứng.
  - `ThemeToggle`: Công tắc icon gọn (`role="switch"`, `aria-checked`, icon mặt trời/mặt trăng không lặp văn bản dài).
  - `HeaderBar` & Nút thao tác Đáp ứng: Gom hồ sơ cá nhân (`ProfileModal` + `AvatarCropper`), đổi mật khẩu (`ChangePasswordModal`), `OnlineStatusBadge`, Hướng dẫn, Chú giải 4 kênh và Đăng xuất (hoặc nút Đăng nhập khi khách xem `/map*` / `/lending`) vào Menu Tài khoản/Tiện ích (`OnlineStatusBadge` chỉ nổi khi mất kết nối/suy giảm). Các nút tìm kiếm/lọc/thao tác hiển thị Icon + chữ 1 dòng `white-space: nowrap` ở `>= 768px` và thu gọn thành chỉ-Icon `.pl-btn-icon-mobile` (`>= 44x44px`, đầy đủ `aria-label` + `title`) ở `< 768px`.
  - Tinh gọn luồng tác vụ (`F11` & `R21`): `OutletFilterBar` & `ShiftStatusBar` căn thẳng hàng trên cùng một lưới; `DeskInspectorDrawer` thu gọn form báo cáo sau `isReportOpen`; `QuickHoldModal` để trống giá trị pin mặc định (`''`) kèm `<Select>` chọn thời lượng mượn (`30m`/`60m`/`90m`/`120m`, mặc định `120m`); `StaffTerminalPanel` giữ 1 dropdown quầy duy nhất, khởi tạo `StaffLoginCard` rỗng (`''`) và dùng nút Đăng xuất ở Header; `AdminUsersPage` chuyển form tạo người dùng mới vào modal `isCreateOpen`.
- **19 Route Đường dẫn Tường minh (+ `*` wildcard)**:
  - `/` (`RootRedirect` -> `/map` mặc định cho khách vãng lai hoặc trang chủ theo vai trò: `STUDENT -> /map`, `STAFF -> /staff`, `ADMIN -> /admin`)
  - `/login` (công khai; thẻ đơn trung tâm chuẩn production `pl-auth-main--centered` với tab `[Đăng nhập | Đăng ký nhanh]`, form đăng ký yêu cầu MSSV 8 chữ số + `"Email trường"` chuyển sang thẻ chờ xác minh kèm nút gửi lại & link sandbox, liên kết `"Quên mật khẩu?"` qua `.pl-auth-label-row` cạnh nhãn Mật khẩu dẫn tới `/forgot-password`, và popup `PasswordSetupModal` khi `mustSetPassword: true`)
  - `/verify-email` (công khai; `VerifyEmailPage.tsx` hiển thị nút xác nhận trên `GET` để chống trình quét email prefetch rồi gọi `POST /api/v1/auth/verify-email`)
  - `/forgot-password` (công khai; `ForgotPasswordPage.tsx` luồng 2 bước gửi mã -> đặt mật khẩu mới, chỉ hiện `sandboxPreviewCode` khi backend trả về ở chế độ `sandbox` cục bộ, đếm ngược `429 Retry-After` tự dọn dẹp khi unmount, giữ nguyên khoảng trắng đầu/cuối của `newPassword`, xử lý `INVALID_RESET_CODE` / `MAIL_DELIVERY_FAILED`)
  - `/map`, `/map/:buildingCode`, `/map/:buildingCode/floor/:floorNumber`, `/map/:buildingCode/:roomCode` (khách vãng lai xem công khai đầy đủ 3 cấp kèm trạng thái phụ Tập trung Tầng ở Cấp 2 `Campus -> Building Cutaway -> Floor Focus -> Room` ngay trong `SpatialStage` qua `FloorPlanWorld3D` / `FloorBlueprint2D`; `STUDENT`, `ADMIN` thao tác check-in/rời chỗ/báo cáo)
  - `/lending` (khách vãng lai xem tồn kho công khai; `STUDENT`, `ADMIN` giữ chỗ qua `QuickHoldModal`/gia hạn trong cửa sổ 5 phút)
  - `/staff`, `/staff/terminal` (`STAFF`, `ADMIN`)
  - `/admin`, `/admin/overview`, `/admin/buildings`, `/admin/users`, `/admin/reports`, `/admin/ai` (`ADMIN` duy nhất; `AdminLayout`, `AdminOverviewPage`, `AdminBuildingsPage`, `AdminUsersPage`, `AdminReportsPage`, `AdminAiPage`)
  - `/403` (`ForbiddenPage`), `/404` & `*` (`NotFoundPage`) kèm nút quay về trang chủ đúng vai trò trong 1 chạm. Lần truy cập đầu mở `BrandIntroSplash` trang trí không chặn thao tác (`components/BrandSplash/`, `z-index: 95`, `pointer-events: none`, `aria-hidden="true"`, `HustPowerLogo variant="splash"`, `2.7s`, không nút bỏ qua, trả `null` khi `prefers-reduced-motion: reduce`). `AiRobotTrigger` (robot 3D R3F điêu khắc `createCurvedVisorShape` / dự phòng `AiRobotSvg2D`) + popup nổi `AiAssistantDrawer` gọn kiểu Big-Tech (header 1 dòng `52–56px`, khung chat `>=72%` chiều cao, lời chào tên thật via `resolveSafeDisplayName` chặn `G_*`, 3 gợi ý nhanh, `pl-ai-history-popover`, thanh soạn thảo pill `rows=1` tắt Grammarly, `z-index: 55`) **chỉ hiển thị trên các route workspace đã đăng nhập** (`/map*`, `/lending`, `/staff*`, `/admin*`) và ẩn hoàn toàn trên `/`, `/login`, `/verify-email`, `/forgot-password`, `/403`, `/404` hoặc khi chưa xác thực. Round 27 T5–T6 làm sạch hoàn toàn phản hồi AI (không lộ tên tool, mã nhóm `G_*`, JSON thô hay `snake_case`), thu gọn nguồn đã kiểm tra trong `<details className="pl-ai-sources-disclosure">` (`AiToolSourcesDisclosure` + `resolveAiToolLabel`), và hiển thị `AiRichCardList` (`HOLD_QR` & `LOAN_TIMER`, chỉ cho `ROLE_STUDENT`, không chứa bí mật `qrPayload`) kết nối trực tiếp tới `HoldQrModal` tái sử dụng (`showTerminalStates`, thanh đếm ngược `transform: scaleX(...)` + `opacity`, trạng thái kết thúc `CONVERTED`/`CANCELLED`/`EXPIRED`).

### 4.2 Bố cục Không gian HUST Xác thực (`~26 ha`, `1 unit = 6.0 m`, `1 tầng ≈ 0.8 unit`)

Hệ tọa độ tay phải (`hustCampusLayout.ts`): `X` Tây -> Đông (`-68..+68`), `Z` Bắc -> Nam (`-64..+64`, `HUST_CAMPUS_BOUNDS`):

- **5 Trục đường & Hạ tầng Phố**: `Đại Cồ Việt` (`NORTH`), `Giải Phóng` (`WEST`), `Trần Đại Nghĩa` (`EAST`), `Tạ Quang Bửu` (`INTERNAL_SOUTH`), `Lê Thanh Nghị` (`SOUTH`), kèm vỉa hè, bó vỉa, `CROSSWALK_ANCHORS`, dốc lề đường (kerb ramps), `16` cột chắn vỉa hè (`HUST_SIDEWALK_BOLLARDS`) và `8` trụ chỉ đường (`HUST_WAYFINDING_POLES`).
- **3 Cổng, Hàng rào Bao & 3 Cảnh quan**: `Cổng Parabol` (`[-53.5, -6.8]`, có bốt gác, thanh chắn và trụ totem `createGateTotemTexture`), `Cổng Chính Số 1` (`[-30.5, -52.5]`), `Cổng Trần Đại Nghĩa` (`[11.0, -6.5]`) lồng trong `HUST_PERIMETER_FENCE_SEGMENTS` + `HUST_GATE_OPENINGS` qua 4 vùng ranh giới OSM; `Quảng trường C1` (`[-30.6, -29.4]`, lát đá so le running-bond `plazaStoneTex` không dùng caro/lưới), `Hồ Tiền` (`[-26.8, 10.1]`, kè đá vôi bậc thềm), `Sân vận động Bách Khoa` (`[51.3, 45.2]`, khung thành và đường chạy), `3` nhà xe có mái che (`HUST_PARKING_ZONES`), `2` sân thể thao rào lưới (`HUST_SPORTS_COURTS` kèm rổ bóng/lưới nan) và `44` khối phố lân cận dựng theo instancing (`HUST_URBAN_CONTEXT_BLOCKS` qua `UrbanContextBlocksMesh`, `castShadow={false}`).
- **14 Tòa nhà đều Khoan sâu được đến Tầng**: **4 tòa PowerLink (`powerLinkEnabled: true`)** (`D9` `[-13.3, 15.4]`, `TQB` `[-13.3, 3.9]`, `D4` `[-49.0, 7.5]`, `TC` `[27.9, 35.8]`) + **10 tòa Ngữ cảnh Xem-only (`powerLinkEnabled: false`)** (`C1`, `C2`, `C7` 9 tầng, `D3`, `D3-5`, `D5`, `D6` chuẩn hóa `4` tầng, `D7`, `D8` 11 tầng, `B1` 10 tầng SoICT). Cả 14 tòa mở được Cấp 2 Mặt cắt tầng & trạng thái phụ Tập trung Tầng (`/map/:buildingCode/floor/:n`) (`86` `building_floors`: `60` đã xác minh + `26` đánh dấu trung thực chưa xác minh) cùng `183` phòng xem-only có nguồn gốc (`viewOnly: true`, `0` bàn, sức chứa nullable) và điều hướng 1 chạm tới tòa PowerLink gần nhất.

### 4.3 Bản vẽ Kiến trúc 2D + 3D HUST Thực tế & Dự phòng WebGL về `'2d'`

- **Bộ chuyển Đôi `'2d'` / `'3d'` & Bảng màu 3D theo Giao diện (`campusTheme.ts`)**: `OutletMapWorkspace.tsx` (`SPATIAL_VIEW_MODE_STORAGE_KEY`) lưu `'powerlink.spatial.viewMode'` vào `localStorage` (mặc định `'3d'`, chỉ ghi khi người dùng chuyển). `CampusEnvironmentPalette` đồng bộ màu bầu trời, sương mù, mặt đường, đá lát quảng trường, cỏ, nước Hồ Tiền và vật liệu tòa nhà theo Light/Dark.
- **Bản vẽ Kiến trúc 2D (`CampusBlueprint2D`, `BuildingBlueprint2D`, `FloorBlueprint2D`, `RoomBlueprint2D`)**: `CampusBlueprint2D` (`800x800`) đạt **độ tương đồng hình học đầy đủ với 3D** (la bàn, hàng rào bao, 3 cổng, 5 đường, 3 nhà xe, 2 sân thể thao, bối cảnh phố và 14 tòa nhà); `BuildingBlueprint2D` hiển thị mặt cắt `T1..Tn` cho cả 14 tòa kèm nhãn chức năng tầng (`floorFunctions`) và nút quầy pin (`>= 44px`); **Floor-First `FloorBlueprint2D`** chỉ dựng hành lang + hình khối các phòng (0 bàn ghế) đồng bộ 2 chiều (`highlightedRoomCode`) với danh sách phòng `.pl-spatial-floor-room-list` (`data-testid="floor-side-room-list"`, `aria-live="polite"`, chuyển cảnh `380ms` / `0ms` khi `reducedMotion`) và thẻ khôi phục lỗi route (`data-testid="stage-error-..."`); `RoomBlueprint2D` dựng lưới bàn & chú giải 4 kênh cho phòng PowerLink hoặc thẻ thông tin trung thực (`ROOM_VIEW_ONLY_DESKS_UNMAPPED`) khi phòng có `desks = []`.
- **3D HUST Thực tế (`CampusScene3D`, `BuildingCutaway3D`, `FloorPlanWorld3D`, `RoomBlueprint3D`)**: Không dùng `<gridHelper>`; dựng toàn bộ hạ tầng khuôn viên OSM, **Floor-First `FloorPlanWorld3D`** (chỉ hành lang + khối phòng không bàn ghế, `includeLighting={false}`), 4 `roomProfile` nội thất chi tiết (`RoomBlueprint3D`) cho phòng PowerLink và `computeBoundingBoxCameraFit` tự căn khung hình. Các reporter telemetry (`DrawCallReporter` -> `data-draw-calls`, `CampusTrianglesReporter` -> `data-triangles`) kiểm soát ngân sách Round 27 (`<= 160` mục tiêu / `<= 180` tối đa draw calls, `<= 180.000` triangles desktop / `<= 130.000` mobile, `60 FPS` mục tiêu / `>= 45 FPS` sàn GPU, `CLS <= 0.05`, heap `<= 250 MB` / tăng trưởng `<= 35 MB` sau 20 lần chuyển cảnh).
- **Tải lười, Vòng lặp `demand` & Phục hồi WebGL**: `@react-three/fiber@9.8.2` + `three@0.187.0` tải lười qua `React.lazy` + `<Suspense>` + Vite `rolldownOptions.output.codeSplitting.groups`, kết hợp chia nhỏ route bằng `React.lazy` (`AdminLayout`, `OutletMapWorkspace`, `LendingWorkspace`, `StaffTerminalPanel`, `AiAssistantDrawer`) và `import()` động cho `@hust-power/qr-decoder` để giữ gói khởi tạo ban đầu gọn nhẹ. `SpatialCanvas3D` chạy `<Canvas frameloop="demand" shadows ... preserveDrawingBuffer: false>` (`PCFSoftShadowMap`, `dpr={[1, 1.5]}`) kèm gọi `invalidate()` chủ động khi chuyển camera, `OrbitControls` damping, gán `CanvasTexture`/`ExtrudeGeometry` sau mount, và nhịp beacon `~20–30fps` khi `!reducedMotion`. Khi thiếu WebGL, gặp `ErrorBoundary` hoặc `webglcontextlost` (`event.preventDefault()`), hệ thống chuyển thẳng sang chế độ **`'2d'`** kèm banner `.pl-spatial-notice` và nút `Retry 3D`. Chủ động `.dispose()` toàn bộ geometry, material và renderer khi unmount (tương thích React 19 `StrictMode`).

### 4.4 Luồng Component Frontend, Drill-Down 2D/3D & Dự phòng WebGL 4 Lớp

```mermaid
flowchart TD
  AppRoot["Gốc Ứng dụng - MotionConfig + LazyMotion + RouterContext"] --> Guard["RoleGuard + AuthContext /api/v1/auth/session"]
  Guard --> Stage["SpatialStage - localStorage viewMode mặc định 3d"]
  Stage --> Probe["Lớp 1: probeWebGLSupport()"]
  Probe -->|"Thiếu WebGL"| Blueprint2D["Dự phòng Bản vẽ 2D - Campus / Tòa nhà / Tầng / Phòng"]
  Probe -->|"Hỗ trợ"| ErrBound["Lớp 2: ErrorBoundary"]
  ErrBound -->|"Lỗi Render"| Blueprint2D
  ErrBound -->|"OK"| Lazy3D["Lớp 3: React.lazy + Suspense SpatialCanvas3D"]
  Lazy3D --> Watchdog["Lớp 4: Watchdog 4000ms & webglcontextlost"]
  Watchdog -->|"Mất Context / Timeout"| Blueprint2D
  Watchdog -->|"Sẵn sàng"| L1["Cấp 1: CampusScene3D - 14 Tòa nhà, Hàng rào & Hạ tầng OSM"]
  L1 -->|"Chọn bất kỳ 14 Tòa"| L2["Cấp 2: BuildingCutaway3D - Tầng & Quầy Pin"]
  L2 -->|"Chọn Tầng"| L2Floor["Cấp 2 Tập trung Tầng: FloorPlanWorld3D - Floor-First Không Bàn Ghế"]
  L2Floor -->|"Chọn Phòng PowerLink"| L3["Cấp 3: RoomBlueprint3D - Bàn & Ổ cắm"]
  L2Floor -->|"Chọn Phòng Ngữ cảnh"| L3View["Cấp 3: Drawer Xem-only + Nút Nhảy PowerLink"]
  Blueprint2D -->|"Retry 3D"| Probe
```

---

## 5. Chuyển động Choreography (`motion@14.14.0`) & Hoàn thiện Bề mặt kiểu TopCV

- Bọc gốc ứng dụng bằng `<MotionConfig reducedMotion="user">` và `<LazyMotion features={domAnimation}>` (dùng component `m` chỉ `~5 KB` thay vì `~43 KB` trọn gói).
- **Điều khiển & Bề mặt Mượt kiểu TopCV (`[TARGET]`, Bảo toàn Thương hiệu Đỏ HUST & Luật Cấm Nền Caro)**:
  - Áp dụng nút bấm/chip lọc/bộ chuyển phân đoạn dạng viên thuốc mềm (`--pl-radius-pill: 999px`), nút bước/icon tròn (`999px`) và thẻ bo góc (`--pl-radius-card: 12px`) kèm viền mảnh + `--pl-shadow-sm`.
  - Dưới `@media (hover: hover)`, nút/pill tương tác nâng nhẹ `transform: translateY(-1px)` và thẻ phòng/quầy nâng `transform: translateY(-2px); box-shadow: var(--pl-shadow-hover)` trong `--pl-duration-hover: 160ms` theo `var(--pl-ease-standard)`; trạng thái `:active:not(:disabled)` phản hồi `transform: translateY(0) scale(0.985)`.
- Chỉ animate các thuộc tính chạy trên GPU compositor và màu/bóng đổ (`transform`, `opacity`, `background-color`, `border-color`, `color`, `box-shadow`, `stroke-dashoffset` gọn nhẹ), hướng tới `60fps` và `CLS <= 0.05`. Tuyệt đối không animate `width`, `height`, `top`, `left`, `margin` hay `padding`.
- Tuân thủ nghiêm ngặt `prefers-reduced-motion: reduce` và `useReducedMotion()` bằng cách đưa `--pl-duration-hover`/`--pl-duration-fast`/`--pl-duration-base` về `0ms`, tắt `transform` nâng thẻ và dừng chuyển động nền R3F `useFrame` / nhịp `demand`.

### 5.1 Máy Trạng thái Splash Động học 3 Pha (`2.7s-3.02s`), Robot 3D Chỉ cho Phiên Đăng nhập & Popup Gọn

```mermaid
stateDiagram-v2
  [*] --> SplashGate: "Kiểm tra sessionStorage hust_power.intro_splash.seen"
  SplashGate --> SplashActive: "Chưa xem, không mở PasswordSetupModal & không reduced-motion"
  SplashGate --> RouteGate: "Đã xem, bị tắt hoặc reduced-motion -> null"
  SplashActive --> SplashExit: "2700ms hiệu ứng động (pointer-events none)"
  SplashExit --> RouteGate: "Thoát mượt 320ms"
  RouteGate --> NoAiWidget: "Chưa đăng nhập hoặc /login /verify-email /forgot-password /403 /404"
  RouteGate --> AuthWorkspace: "Đã đăng nhập + /map /lending /staff /admin"
  state AuthWorkspace {
    [*] --> RobotLauncher
    RobotLauncher --> Robot3D: "Lazy AiRobotCanvas3D điêu khắc OK <= 4000ms"
    RobotLauncher --> Robot2D: "Thiếu WebGL / mất context -> AiRobotSvg2D"
    Robot3D --> FloatingPopup: "Bấm AiRobotTrigger (popup z-55 góc dưới-phải)"
    Robot2D --> FloatingPopup: "Bấm AiRobotTrigger (popup z-55 góc dưới-phải)"
    FloatingPopup --> HistoryPopover: "Bấm icon pl-clock trên header"
    HistoryPopover --> FloatingPopup: "Chọn hội thoại cũ hoặc tạo mới"
    FloatingPopup --> SSEStream: "POST /api/v1/ai/chat + Thẻ hành động"
    SSEStream --> FloatingPopup: "Xong luồng / xác nhận hành động"
    FloatingPopup --> RobotLauncher: "Nút Đóng / Escape / Bấm ra ngoài"
  }
```

---

## 6. Kiểu chữ Tự lưu trữ (`assetsInlineLimit: 0`) & Đa ngôn ngữ (`vi` / `en` / `ja`)

- **`vite.config.ts` `build.assetsInlineLimit: 0`**: Ép Vite xuất toàn bộ `182` tệp `.woff2` tĩnh cho `@fontsource/be-vietnam-pro@5.3.0`, `@fontsource/inter@5.3.0`, `@fontsource/jetbrains-mono@5.3.0` và `@fontsource-variable/noto-sans-jp@5.3.0` dưới `/assets/` (0 `data:font/` URI), đạt `0` lỗi console `CSP font-src 'self'` và không cần thẻ Google Fonts CDN.
- Ràng buộc schema TypeScript `TranslationDictionary` chặt chẽ cho `src/i18n/{index.tsx,vi.ts,en.ts,ja.ts}` (`vi` làm mặc định với đầy đủ dấu tiếng Việt, bản địa hóa đầy đủ chuỗi kiến trúc tòa nhà, tách ngưỡng khẩn cấp Hold `< 60 giây` so với Loan `<= 5 phút`, sửa nhãn `"sau"` / `"Làm mới"` và định dạng ngày giờ thân thiện), đồng bộ `<html lang>`, căn chỉnh `tabular-nums` và dịch mã lỗi `ProblemDetail.code`.

---

## 7. Kiến trúc Responsive 4 Nhóm Thiết bị & Mật độ Desktop so với Chạm (`1920x1080` & `375x812`)

- **Phân tỷ lệ Mật độ Round 11 (`[TARGET]`)**: Trên desktop/tablet dùng con trỏ chính xác (`@media (pointer: fine) and (min-width: 768px)`), các điều khiển workspace ngoài `.pl-auth-shell` thu gọn về `36–40px` (`--pl-control-h: 38px`, `--pl-control-compact-h: 34px`) kèm cỡ chữ `14px` cho `.pl-ws-shell`, khoảng đệm/gap `12px–14px` và header 1 dòng `48–54px`. Thiết bị di động (`< 768px`), con trỏ thô (`@media (pointer: coarse)`) và `.pl-auth-shell` (`/login`, `/forgot-password`) giữ nguyên `--pl-touch-min: 44px` (`>= 44x44px` vùng chạm và giữ nguyên 100% giao diện `/login`).

| Nhóm thiết bị | Kích thước Viewport | Quy chuẩn Bố cục |
| --- | --- | --- |
| **Mobile** | `375x812` (`375–430px`) | Header 1 dòng gọn (`<= 56px`), thanh ghim `PinnedActiveBar` gọn `44px` kèm nút **"Rời chỗ"**, thanh điều hướng `MobileBottomNav` gọn `<= 54px`, bộ lọc thu gọn, ngăn kéo bottom-sheet, vùng chạm `>= 44x44px`, `scrollWidth <= innerWidth`. |
| **Tablet** | `768–1023px` | Bố cục chia 2 khung giữ sân khấu kép 2D/3D làm trung tâm đi kèm thanh lọc thu gọn và bảng chi tiết trượt ngang (`34–38px` với chuột; `>= 44px` với màn hình chạm). |
| **Laptop** | `1024–1439px` (`720–768px` chiều cao) | Thanh tiêu đề gọn (`48–54px`), lưới bộ lọc & tìm kiếm thẳng hàng (`--pl-space-3`), nút `34–38px` cho `pointer: fine`, và `.pl-spatial-canvas-host` cao `clamp(330px, calc(100dvh - 380px), 500px)` giữ bản đồ và thao tác chính **không cuộn dọc ban đầu** trên `1366x768`. |
| **External Desktop** | `1440–1920px+` | Không gian chỉ huy giới hạn `--pl-max-workspace: 1840px` kèm `.pl-spatial-canvas-host` cao `clamp(500px, calc(100dvh - 390px), 680px)` (không cuộn dọc ban đầu trên `1920x1080`), mật độ desktop gọn + ngăn kéo chi tiết & chú giải 4 kênh gọn bên dưới sân khấu. |

---

## 8. Cổng Chất lượng Mã nguồn, Lint & Kiểm thử Frontend (`[EXISTS]`)

- **Lint & Kiểm tra kiểu 0 Cảnh báo**: Lệnh workspace gốc `npm run lint:packages && npm run typecheck:packages && npm run build:packages` cùng lệnh frontend `npm run lint --workspace=frontend` (`eslint@9.39.5` `--max-warnings=0`), `npm --workspace=frontend exec -- tsc --noEmit` (`typescript@6.0.3`, `strict: true`, `moduleResolution: "bundler"`), `npm run svgo:check --workspace=frontend` (xác thực SVGO Tier 1 & Tier 2 với `svgo@4.1.0`), `npm run build --workspace=frontend` (`vite@8.4.0`).
- **Bộ Kiểm thử Vitest**: Bộ kiểm thử đơn vị và đối chứng chéo gói QR (`npm run test:packages`) cùng bộ Vitest frontend (`node:26.13.1`, bao phủ `antiCaroGuard`, `QrMatrixSvg` giải mã vòng lặp ISO/IEC 18004, `QrScannerModal` camera/tải ảnh & giải phóng luồng, `qrPayload`, `<Select>` chuẩn WAI-ARIA APG, chọn quầy từ bản đồ Cấp 2, điều hướng 3 cấp kèm Tập trung Tầng + `FloorBlueprint2D` + `corridorSign`, Router, `BrandIntroSplash` không chặn thao tác, `AiRobotTrigger` + `AiAssistantDrawer`, JWT/Đăng ký xác minh email/PasswordSetup/Quên mật khẩu, `AdminAiPage`, `RoomCameraPanel` + `useServerLoopClockSync` + `useRoomVisionSse` + nút bật camera Cấp 3 `room-camera-2d-toggle-btn` / `room-camera-3d-toggle-btn`, Dual 2D/3D, StrictMode disposal, WebGL fallback, Lending và i18n).

### 8a. Giao diện Giám sát Phòng học Bằng AI Thị giác (`RoomCameraPanel`, Round 28)

- **Chế độ Mặc định Không Xâm lấn (`D4-201`)**: Tại bản đồ phòng Cấp 3 (`2D` hoặc `3D`), chỉ phòng có `hasCamera === true` và người dùng đã đăng nhập mới hiển thị nút mở **Camera phòng** (`Icon` `pl-room-camera` tùy biến SVGO Tier 2). Luồng `<video>` sử dụng `controls={false}`, `disablePictureInPicture`, `playsInline`, `muted` qua endpoint `/api/v1/rooms/{code}/camera/stream` xác thực bằng `HttpOnly` cookie.
- **Nhãn Độc lập & Đồng bộ Thời gian Vòng lặp**: Hiển thị huy hiệu `"Video minh họa"` (`vision-demo-badge`), thông báo quyền riêng tư PDPL `91/2025/QH15` (`vision-privacy-notice`), lớp phủ đa giác HTML5 `<canvas>` đồng bộ tỷ lệ bàn học và hook `useServerLoopClockSync` tính toán pha vòng lặp theo `serverNow` / `loopEpochAt` / `loopDurationMs`.
- **Cập nhật Thực thi qua SSE & Fallback An toàn**: `useRoomVisionSse` nhận sự kiện `vision-desk-update` và `camera-status-update` theo phòng (tự động chuyển sang polling nhẹ nếu SSE gián đoạn); trạng thái camera bị tắt (`DISABLED`), ngoại tuyến (`OFFLINE`) hoặc nguồn non-demo chưa làm mờ đều hiển thị thẻ trạng thái rõ ràng không treo khung hình, kết hợp công tắc quản trị trong `AdminBuildingsPage`.

---

**Tài liệu liên quan**: [Quyết định Công nghệ](../TECH_STACK_DECISIONS.md) | [Định hướng Thiết kế](../DESIGN_DIRECTION.md) | [Nguồn Nghiên cứu Round 3](../research/ROUND3_SOURCES.md)
