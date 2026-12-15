<!-- cspell:words PDPL -->
# 04 — フロントエンド デュアル2D/3D設計・ルーター・デザイントークン・2階層SVGシステム（`docs/ja/04-frontend-3d-and-design.md`）

**ナビゲーション**: [README](../../README.md) | [01. 製品仕様書](01-product-specification.md) | [02. アーキテクチャ・バックエンド](02-architecture-and-backend.md) | [03. API・データベース設計](03-api-and-database.md) | **04. フロントエンド3D・UI設計** | [05. Dockerデモ手順書](05-docker-demo-runbook.md) | [English Baseline](../en/04-frontend-3d-and-design.md)

---

## 1. 「HUSTテクニカル・ブループリント」と Anti-AI-Slop 憲章

**Hust Power**は汎用的なSaaS・AI生成テンプレートおよび方眼・格子縞・カロ（Caro/Grid）背景を排し、日当たりの良い講義室（`D9`・`TC`・`D4`）での高い視認性と明確な状態識別を実現するため、Warm Editorial（Direction B）や Dark-First Neon Console（Direction C）ではなく **Direction A（「HUSTテクニカル・ブループリント」）**（[DESIGN_DIRECTION.md](../DESIGN_DIRECTION.md)）を採用します。

### 必須の Anti-AI-Slop・アンチ格子（Caro）原則

1. **汎用的な紫・青・シアンのSaaSグラデーション禁止、およびカロ・格子・市松・ドット・方眼背景のアプリ全体禁止** — すべての画面、`BrandIntroSplash`、カード、モーダル、`ComplexSvg.tsx` 図面、3Dシーンから格子パターンを排除し、`antiCaroGuard.test.ts` で自動検証します（色覚対応の45度斜線ハッチング、3D窓サッシ、SVGチャート破線、CSS `display: grid` レイアウトは維持）。サーフェスは `1px` 境界線を備えた清潔な建築製図サーフェス（`--pl-bg-canvas`・`--pl-bg-surface`・`--pl-bg-subtle`）で構成します。
2. **無加工のshadcn/Tailwindデモカードや全面的な `backdrop-blur` 禁止** — 2D/3Dマップ層の上でもコントラストを維持する不透明ブループリントパネルを使用します。
3. **均等3カードヒーローグリッド・装飾ブロブ・全要素中央揃えレイアウト禁止** — 休み時間の5秒スキャンに最適化した非対称の運用ワークスペースを構成します。
4. **絵文字ゼロ・外部アイコンライブラリゼロ** — Lucide、Heroicons、Font Awesome、Material、Feather、Phosphor、Tabler のインポートを厳禁とします。
5. **生の16進カラーコードやマジックナンバー禁止** — すべての視覚値を W3C DTCG `v2.0.0` 由来の `--pl-*` CSSカスタムプロパティ経由で参照します。

---

## 2. デザイントークン（`v2.0.0`・Round 3）と 26ペア WCAG 2.2 AA コントラストマトリクス

### 2.1 Round 3 & Round 11 トークン同期（`frontend/src/styles/tokens.css`）

| 指標 / トークン | Round 1–2 ベースライン | Round 3–11 同期済み（`tokens.css` & `DESIGN_DIRECTION.md`） |
| --- | --- | --- |
| **ライトサーフェス・境界線** | `#F6F7F9` / `#EAEEF3` / `#D0D7E2` / `#647284` | `--pl-bg-canvas: #F6F6F3`、`--pl-bg-subtle: #EFEFE9`、`--pl-bg-grid: #E3E3DC`、`--pl-border-subtle: #E2E2DA`、`--pl-border-control: #6B7280` |
| **ダークサーフェス・境界線** | `#0D131A` / `#151E29` / `#1E2938` / `#2A374A` | `--pl-bg-canvas: #0B0F17`、`--pl-bg-surface: #111827`、`--pl-bg-subtle: #1A2232`、`--pl-bg-grid: #243044`、`--pl-border-subtle: #243044` |
| **ブランドアクセント・最大幅** | `--pl-max-workspace: 1680px` | `HustPowerLogo` 向け `--pl-brand-accent`（Light `#B45309` / Dark `#FBBF24`）、およびライト／ダーク双方で白背景・暗モジュール極性を保つ `--pl-qr-bg: #FFFFFF` / `--pl-qr-fg: #111827` を追加し、`1920x1080` 向けに `--pl-max-workspace: 1840px` へ拡張 |
| **Round 11 密度・TopCV風モーション（`[TARGET]`）** | `44px` 固定ボタン、`4–8px` 角丸 | `@media (pointer: fine) and (min-width: 768px)` で `--pl-control-h: 38px`（`36–40px` 帯）・`--pl-control-compact-h: 34px` を適用（`< 768px`・`pointer: coarse`・`.pl-auth-shell` は `--pl-touch-min: 44px` を厳守）。`--pl-radius-card: 12px`、`--pl-radius-pill: 999px`、`--pl-duration-hover: 160ms`（`prefers-reduced-motion: reduce` 時は `0ms`）、`--pl-shadow-hover`（Light `0 8px 24px rgba(17,24,39,0.10)` / Dark `0 10px 28px rgba(0,0,0,0.55)`）を追加 |
| **セルフホストフォント** | `@fontsource/*` | `@fontsource/be-vietnam-pro`、`@fontsource/inter`、`@fontsource/jetbrains-mono`、`@fontsource-variable/noto-sans-jp`（`build.assetsInlineLimit: 0`） |

### 2.2 検証済み26ペア WCAG 2.2 AA コントラストマトリクス（文字 `>= 4.5:1`、UI・図形 `>= 3.0:1`）

| トークンペア | Light Hex | Light 比率 | Dark Hex | Dark 比率 |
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
| `outletAvailable.fg` / `bg` チップ | `#046C4E` / `#E3F7F0` | `5.78:1` | `#34D399` / `#0C2E24` | `7.63:1` |
| `outletAvailable.solid` / `canvas` | `#046C4E` / `#F6F6F3` | `5.95:1` | `#34D399` / `#0B0F17` | `9.98:1` |
| `outletAvailable.solidInk` / `solid` | `#FFFFFF` / `#046C4E` | `6.44:1` | `#062118` / `#34D399` | `8.82:1` |
| `outletInUse.fg` / `bg` チップ | `#8A4B00` / `#FEF3DC` | `6.18:1` | `#FBBF24` / `#332208` | `9.16:1` |
| `outletInUse.solid` / `canvas` | `#9A4700` / `#F6F6F3` | `5.92:1` | `#FBBF24` / `#0B0F17` | `11.49:1` |
| `outletInUse.solidInk` / `solid` | `#FFFFFF` / `#9A4700` | `6.41:1` | `#1A1102` / `#FBBF24` | `11.18:1` |
| `noOutlet.fg` / `bg` チップ | `#475569` / `#EBEEF2` | `6.51:1` | `#CBD5E1` / `#1E293B` | `9.85:1` |
| `noOutlet.solid` / `canvas` | `#526071` / `#F6F6F3` | `5.93:1` | `#94A3B8` / `#0B0F17` | `7.48:1` |
| `noOutlet.solidInk` / `solid` | `#FFFFFF` / `#526071` | `6.42:1` | `#0D131A` / `#94A3B8` | `7.28:1` |
| `maintenance.fg` / `bg` チップ | `#B82914` / `#FDECE8` | `5.45:1` | `#FF8E72` / `#3B150D` | `7.21:1` |
| `maintenance.solid` / `canvas` | `#C23616` / `#F6F6F3` | `5.06:1` | `#FF6B4A` / `#0B0F17` | `6.81:1` |
| `maintenance.solidInk` / `solid` | `#FFFFFF` / `#C23616` | `5.48:1` | `#0D131A` / `#FF6B4A` | `6.62:1` |
| `powerbankReady.fg` / `bg` チップ | `#0B5394` / `#E6F1FC` | `6.85:1` | `#7DD3FC` / `#0C283B` | `9.11:1` |
| `powerbankReady.solid` / `canvas` | `#0D5DA3` / `#F6F6F3` | `6.23:1` | `#38BDF8` / `#0B0F17` | `8.95:1` |
| `powerbankReady.solidInk` / `solid` | `#FFFFFF` / `#0D5DA3` | `6.75:1` | `#071D2B` / `#38BDF8` | `8.04:1` |

---

## 3. 4チャネル色覚バリアフリーと2階層カスタムSVGシステム

### 3.1 4チャネル状態エンコード（WCAG 2.2 SC 1.4.1）

すべてのマップマーカーと凡例バッジは4つの独立チャネル（色・シルエット・線種/ハッチング・多言語ラベル）で符号化され、1型2色覚・2型2色覚・3型2色覚およびグレースケール環境でも **「使用中」** と **「電源なし」** を誤認しません：

| ステータス | チャネル1：色（Light / Dark） | チャネル2：シルエット | チャネル3：線種 / ハッチング | チャネル4：ラベル（`vi` / `en` / `ja`） |
| --- | --- | --- | --- | --- |
| `outlet-available` | `#046C4E` / `#34D399` | 実線円 + 2ピン穴 | `2px` 実線枠 + 塗りつぶしコア | `Còn ổ trống` / `Available` / `空きあり` |
| `outlet-in-use` | `#9A4700` / `#FBBF24` | 回転角丸ひし形 | `2px` 枠 + `45deg` 斜線ハッチング | `Đang dùng` / `In Use` / `使用中` |
| `no-outlet` | `#526071` / `#94A3B8` | 中空正方形 + 水平ダッシュ | `1.5px` 破線枠（`3 2`） | `Không có ổ` / `No Outlet` / `電源なし` |
| `maintenance` | `#C23616` / `#FF6B4A` | 警告三角形 + `X` 交差 | `2px` 輪郭線 + 明瞭な `X` オーバーレイ | `Hỏng / Bảo trì` / `Maintenance` / `点検中` |
| `powerbank-ready` | `#0D5DA3` / `#38BDF8` | 縦型バッテリーカプセル | `2px` 枠 + 3本充電バー | `Pin 100W sẵn sàng` / `100W Ready` / `100W貸出可` |

### 3.2 Tier 1（`24x24`）・Tier 2（`>= 32px`）カスタムSVGパイプラインと `HustPowerLogo`

- **Tier 1（`Icon.tsx` + `svgo.config.mjs`）**: `24x24` `viewBox`、`2px` 余白、`1.75px` 線幅、`currentColor` のみ、`focusable="false"`、`<title>` 要素なし。**`49` 種のアイコン**（`pl-outlet`・`pl-power-bank`・`pl-desk`・`pl-building`・`pl-laptop-low-battery`・`pl-extension-cord`・`pl-refresh`・`pl-camera`・`pl-upload`・`pl-floorplan` に加え `pl-zoom-in` / `pl-zoom-out` やナビゲーション系）を実装済み。`StatusMarker.tsx` は `React.useId()` でSVGパターン衝突を防ぎます。
- **Tier 2 & 内製QR（`HustPowerLogo.tsx`・`QrMatrixSvg.tsx`・`public/favicon.svg`・`ComplexSvg.tsx`・`svgo.tier2.config.mjs`）**:
  - **ISO/IEC 18004 準拠QR描画・スキャン（`@hust-power/qr-encoder`・`@hust-power/qr-decoder`・`QrMatrixSvg.tsx`・`QrScannerModal.tsx`・`qrDecodeWorker.ts`・`qrPayload.ts`）**: `QrMatrixSvg.tsx` は `@hust-power/qr-encoder`（ランタイム依存ゼロ、統合 `<path>` 描画、`quietZone >= 4` の動的 `viewBox`、`data-qr-version`・`data-qr-modules`）で予約ペイロード（`powerlink://hold/<pickupCode>/<studentCode>`）を符号化し、ライト／ダーク双方のテーマで白背景に濃色モジュール（`--pl-qr-bg`/`--pl-qr-fg`）を描画します。`/staff/terminal` の `QrScannerModal.tsx` は遅延読込に対応し、`@hust-power/qr-decoder`（キャッシュ化 `BarcodeDetector` 高速パス + 純TS ISO/IEC 18004 GF(256) RS デコーダ、ランタイム依存ゼロ）に `[TARGET]` Round 11 の強化（再利用可能な `QrScratchBuffers`、整数ボックス平均ダウンサンプリング、`3x3` アンシャープマスクによるブレ補正、パーセンタイル輝度正規化、マルチスケールピラミッド `'fast-video'` `720px`/`1280px` および `'thorough'` 最大 `2048px`、安全クランプ付きROI追跡＋全画面フォールバック、`requestVideoFrameCallback` 駆動、`1280x720`・連続フォーカス要求、CSP `worker-src 'self'` 下の `qrDecodeWorker.ts` オフメインスレッド処理 + `OffscreenCanvas`/`ImageData` フォールバック）を組み合わせてライブカメラ読取、画像アップロード（`decodeImageFile`）、HID正規化（`parsePowerLinkQrPayload`）、他カウンター横断検索を提供します。
  - **独自ブランドエンブレム（`HustPowerLogo.tsx`）**: `'mark'`・`'lockup'`（`viewBox="0 0 64 64"`、パラボラ門アーチと100W電力コンジットを4つの意味論的 `<g>` レイヤと `useId()` `hp-arch-*`・`hp-bolt-*`・`hp-ring-*`・`hp-clip-*` で構成）に加えて、3段階キネティック `BrandIntroSplash` 用の **`'splash'` バリアント（`128x128` SVG・`<rect>` ゼロ・`m.path`/`m.circle` + `useId()` `hp-splash-*`）** を備え、ライト／ダーク適応型 `frontend/public/favicon.svg`（`@media (prefers-color-scheme: dark)`）と連携します。
  - **ハードウェア・建築図面（`ComplexSvg.tsx`）**: 100W PDバッテリー内部カットアウェイ、丸ピン変換アダプタ、3口延長コード、HUST建築シルエット（`D9`・`TQB`・`C7` E字型・`Cổng Parabol`）を清潔な `--pl-bg-subtle`/`--pl-bg-canvas` 塗りつぶし上で描画し、方眼 `<pattern>` を排除しています。
  - **Tier 2 SVGO（`svgo.tier2.config.mjs`）**: `cleanupIds: false` および `removeUselessDefs: false` により `<defs>` を保持しつつ `<title>` 等を除去します。

---

## 4. 明示的ルーター・認証/管理UI・デュアル2D/3D HUST空間アーキテクチャ

### 4.1 ネイティブ History API ルーター・ミニマルUX（`F9`–`F11`）・認証/管理フロー（`src/router/`・`features/auth/`・`features/workspace/`・`features/admin/`）

- **外部ルーターライブラリ追加なし**: 自作ネイティブ History API ルーター（`RouterContext.tsx`・`Routes.tsx`・`RoleGuard.tsx`・`Link.tsx`・`matchRoute.ts`・`sanitizeNextPath`）により、`popstate` 同期、`?next=` オープンリダイレクト防止（`/forgot-password` を含む）、`GET /api/v1/auth/session`（必要時は `GET /api/v1/auth/me`）セッション復元、および `401` 時の単一フライト自動リフレッシュ（`api/client.ts` の `POST /api/v1/auth/refresh`、`/v1/auth/forgot-password`・`/v1/auth/reset-password` 等の `NON_REFRESHABLE_AUTH_PATHS` は除外）を実現します。
- **ミニマルヘッダーと画面整理（`F9`・`F11`）**:
  - `LanguageSwitcher`: コンパクトなリストボックスドロップダウン（`VI`/`EN`/`JA` + `Tiếng Việt`/`English`/`日本語`、矢印・Home/End・Escapeキー操作対応）。
  - 共通 WAI-ARIA APG `<Select>`（`src/components/Select/Select.tsx`）：アプリ全体の全ネイティブ `<select>`（`OutletFilterBar`・`ShiftStatusBar`・`DeskInspectorDrawer`・`QuickHoldModal`・`StaffTerminalPanel`・`AdminAiPage`・`AdminReportsPage`・`AdminUsersPage`）を置換し、`document.body` Portal 内 `role="listbox"`（`data-pl-select-open="true"`）、親モーダルを閉じないキャプチャフェーズ `Escape`、声調記号非依存の先行入力（`normalize('NFD')`）、画面端対応の自動上下反転・クランプ、`>= 44px` タッチ領域を提供します。
  - `ThemeToggle`: コンパクトなアイコンスイッチ（`role="switch"`、`aria-checked`、冗長ラベルなしの太陽/月SVG）。
  - `HeaderBar` & レスポンシブボタン: プロフィール（`ProfileModal` + `AvatarCropper`）、パスワード変更（`ChangePasswordModal`）、`OnlineStatusBadge`、ガイド、4チャネル凡例、ログアウト（`/map*`/`/lending` の未認証時はログインCTA）を統合アカウントメニューに集約（`OnlineStatusBadge` はオフライン/低下時のみ表示）。検索・フィルタ・操作ボタンは `>= 768px` で Icon + 1行 `white-space: nowrap` テキスト、`< 768px` で `.pl-btn-icon-mobile`（`>= 44x44px`・`aria-label` + `title` 付き Icon-Only）へ自動切替します。
  - ワークスペース簡素化（`F11` & `R21`）：`OutletFilterBar` と `ShiftStatusBar` を同一グリッドに整列し、`DeskInspectorDrawer` は報告フォームを `isReportOpen` 配下に折りたたみ、`QuickHoldModal` はバッテリー残量初期値を空文字列 `''` として `<Select>` による貸出時間選択（既定 `30m`/`60m`/`90m`/`120m`、最大既定 `120m`、設定により `480m` まで）を備え、`StaffTerminalPanel` は単一カウンター選択に統合・`StaffLoginCard` 初期値を空 `''` とし、`AdminUsersPage` は新規ユーザー作成を `isCreateOpen` モーダルへ格納しました。
- **明示的19パスルート（+ `*` ワイルドカード）**:
  - `/`（`RootRedirect` -> 未認証時は `/map` を公開エントリーとし、認証済み時はロール別ホーム `STUDENT -> /map`・`STAFF -> /staff`・`ADMIN -> /admin`）
  - `/login`（公開；本番準拠の中央単一カード `pl-auth-main--centered` に `[ログイン | クイック登録]` タブ、登録タブでは8桁HUST学籍番号 + 「HUST メールアドレス」必須で送信後に再送ボタン＆Sandboxリンク付き認証待ちカードへ遷移、`.pl-auth-label-row` でパスワード欄横に配置された「パスワードをお忘れですか？」リンク（`/forgot-password` へ遷移）、および `mustSetPassword: true` 時の `PasswordSetupModal` を搭載）
  - `/verify-email`（公開；`VerifyEmailPage.tsx` がメールスキャナのGETプリフェッチ対策として明示的確認ボタンを描画し、`POST /api/v1/auth/verify-email` を送信）
  - `/forgot-password`（公開；`ForgotPasswordPage.tsx` 2ステップの再設定コード送信・新パスワード設定画面。非 `prod` Sandbox モード時は `sandboxPreviewCode` を表示し、`429 Retry-After` カウントダウン（アンマウント時タイマー解放）、前後の空白をトリムしない `newPassword` 送信、および `INVALID_RESET_CODE` / `MAIL_DELIVERY_FAILED` エラー表示に対応）
  - `/map`、`/map/:buildingCode`、`/map/:buildingCode/floor/:floorNumber`、`/map/:buildingCode/:roomCode`（ゲストは `SpatialStage` 内の3階層＋階層2フロアフォーカス `Campus -> Building Cutaway -> Floor Focus -> Room` を `FloorPlanWorld3D` / `FloorBlueprint2D` 含め閲覧専用、操作時はログイン誘導；`STUDENT`・`ADMIN`）
  - `/lending`（ゲストは在庫閲覧専用；`STUDENT`・`ADMIN` は `QuickHoldModal` 予約・5分前ウィンドウ延長）
  - `/staff`、`/staff/terminal`（`STAFF`・`ADMIN`）
  - `/admin`、`/admin/overview`、`/admin/buildings`、`/admin/users`、`/admin/reports`、`/admin/ai`（`ADMIN` 専用；`AdminLayout`・`AdminOverviewPage`・`AdminBuildingsPage`・`AdminUsersPage`・`AdminReportsPage`・`AdminAiPage`）
  - `/403`（`ForbiddenPage`）、`/404` & `*`（`NotFoundPage`、許可されたホームへ1クリック復帰）。初回起動時は非ブロッキング装飾 `BrandIntroSplash`（`components/BrandSplash/`・`z-index: 95`・`pointer-events: none`・`aria-hidden="true"`・`HustPowerLogo variant="splash"`・`2.7s`・スキップボタンなし・`prefers-reduced-motion: reduce` 時は `null` で非表示）を演出し、**認証済みワークスペース画面（`/map*`・`/lending`・`/staff*`・`/admin*`）に限定して** 彫刻3D `AiRobotTrigger`（`createCurvedVisorShape` / `AiRobotSvg2D` フォールバック）+ コンパクト Big-Tech 風 `AiAssistantDrawer` ポップアップ（`52–56px` 単一行ヘッダー、`>=72%` チャット領域、`resolveSafeDisplayName` による本名挨拶、クイックチップ3種、`pl-ai-history-popover`、Grammarly無効化 `rows=1` ピル入力欄、`z-index: 55`）を表示します（`/`・`/login`・`/verify-email`・`/forgot-password`・`/403`・`/404` および未認証時は完全に非表示）。Round 27 T5–T6 では応答文から内部ツール名・`G_*` ID・生JSON・`snake_case` を完全除去し、参照ソースを折りたたみ `<details className="pl-ai-sources-disclosure">`（`AiToolSourcesDisclosure` + `resolveAiToolLabel`）へ集約した上で、`ROLE_STUDENT` 限定・秘密トークン非含有の `AiRichCardList`（`HOLD_QR`・`LOAN_TIMER`）から既存の `HoldQrModal`（`showTerminalStates`・GPU `transform: scaleX(...)` + `opacity` バー・終端状態 `CONVERTED`/`CANCELLED`/`EXPIRED`）を呼び出します。

### 4.2 検証済みHUST空間レイアウト（約26 ha、`1 unit = 6.0 m`、`1 floor ≈ 0.8 unit`）

右手系座標空間（`hustCampusLayout.ts`）：`X` 西 -> 東（`-68..+68`）、`Z` 北 -> 南（`-64..+64`、`HUST_CAMPUS_BOUNDS`）：

- **5本の主要道路軸・歩道設備**: `Đại Cồ Việt`（北 `NORTH`）、`Giải Phóng`（西 `WEST`）、`Trần Đại Nghĩa`（東 `EAST`）、`Tạ Quang Bửu`（キャンパス内南 `INTERNAL_SOUTH`）、`Lê Thanh Nghị`（南 `SOUTH`）に歩道・縁石・`CROSSWALK_ANCHORS`・スロープ・ボラード `16` 本（`HUST_SIDEWALK_BOLLARDS`）・案内ポール `8` 本（`HUST_WAYFINDING_POLES`）を配置。
- **3つの門・外周フェンス・3つのランドマーク**: `Cổng Parabol`（`[-53.5, -6.8]`、守衛詰所・遮断バー・`createGateTotemTexture` トーテム付き）、`Cổng Chính Số 1`（`[-30.5, -52.5]`）、`Cổng Trần Đại Nghĩa`（`[11.0, -6.5]`）を 4区画OSM境界の外周フェンス（`HUST_PERIMETER_FENCE_SEGMENTS` + `HUST_GATE_OPENINGS`）に統合。さらに `Quảng trường C1`（`[-30.6, -29.4]`、格子ゼロの千鳥石畳 `plazaStoneTex`）、`Hồ Tiền`（`[-26.8, 10.1]`、石灰岩段差護岸）、`Sân vận động Bách Khoa`（`[51.3, 45.2]`、ゴールポスト・トラック境界）、屋根付き駐輪場 `3` 棟（`HUST_PARKING_ZONES`）、球技コート `2` 面（`HUST_SPORTS_COURTS` ネット・リング付き）、およびインスタンス化周辺街区 `44` 棟（`HUST_URBAN_CONTEXT_BLOCKS`、`UrbanContextBlocksMesh`・`castShadow={false}`）を描画します。
- **全14棟が階層ドリルダウン対応**: **PowerLink対応棟4棟（`powerLinkEnabled: true`）**（`D9` `[-13.3, 15.4]`・`TQB` `[-13.3, 3.9]`・`D4` `[-49.0, 7.5]`・`TC` `[27.9, 35.8]`）+ **閲覧専用周辺棟10棟（`powerLinkEnabled: false`）**（`C1`・`C2`・`C7` E字型9階・`D3`・`D3-5`・`D5`・`D6` 4階へ較正済み・`D7`・`D8` 11階・`B1` 10階 SoICT）。全14棟で Level 2 建物断面および Level 2 フロアフォーカスサブ状態（`/map/:buildingCode/floor/:n`、全 `86` 階：`60` 検証済み・`26` 未検証表示；出典付き閲覧専用 `183` 室は座席数0・null許容定員）を開け、最寄り対応棟への1タップ誘導を提供します。

### 4.3 2D建築設計図 + リアルHUST 3D と `'2d'` WebGLフォールバック

- **デュアルモード切替 & テーマ同期パレット（`campusTheme.ts`）**: `OutletMapWorkspace.tsx`（`SPATIAL_VIEW_MODE_STORAGE_KEY`）が `localStorage` キー `'powerlink.spatial.viewMode'`（デフォルト `'3d'`、明示操作時のみ保存）を管理します。`CampusEnvironmentPalette` により Light/Dark の空・霧・アスファルト・広場石畳・芝生・水面・建物外装色が統一されます。
- **2D建築設計図（`CampusBlueprint2D`・`BuildingBlueprint2D`・`FloorBlueprint2D`・`RoomBlueprint2D`）**: `800x800` `CampusBlueprint2D` が **3Dとの幾何学的パリティ**（方位磁針・外周フェンス・3門・5道路・駐輪場・スポーツコート・周辺街区ヒント・14棟）を実現。`BuildingBlueprint2D` は全14棟の `T1..Tn` 階と `floorFunctions` ラベル・カウンターピル（`>= 44px`）を描画し、**Floor-First `FloorBlueprint2D`** は廊下＋室区画のみ（座席ゼロ）を描画して右/横リスト `.pl-spatial-floor-room-list`（`data-testid="floor-side-room-list"`、`highlightedRoomCode` 双方向同期、`aria-live="polite"`、`380ms` / `reducedMotion` 時 `0ms`）および不正URLリカバリパネル（`data-testid="stage-error-..."`）と連動します。`RoomBlueprint2D` は PowerLink 室の座席＋4チャネル凡例、または閲覧専用室の正直な案内カード（`ROOM_VIEW_ONLY_DESKS_UNMAPPED`）を表示します。
- **リアルHUST 3D（`CampusScene3D`・`BuildingCutaway3D`・`FloorPlanWorld3D`・`RoomBlueprint3D`）**: `<gridHelper>` ゼロで OSM キャンパス設備、**Floor-First `FloorPlanWorld3D`**（廊下＋室外形のみ・座席ゼロ・`includeLighting={false}`）、4種の詳細 `roomProfile`（`RoomBlueprint3D`）、および `computeBoundingBoxCameraFit` を構築。`DrawCallReporter`（`data-draw-calls`）と `CampusTrianglesReporter`（`data-triangles`）で Round 27 バジェット（目標 `<= 160` / 上限 `<= 180` draw calls、デスクトップ `<= 180,000` / モバイル `<= 130,000` 三角形、目標 `60 FPS` / GPU下限 `>= 45 FPS`、`CLS <= 0.05`、ヒープ `<= 250 MB` / 20遷移あたり増加 `<= 35 MB`）を監視します。
- **遅延読込・`demand` フレームループ・WebGL耐性**: `@react-three/fiber@9.8.2` + `three@0.187.0` を `React.lazy` + `<Suspense>` + Vite `rolldownOptions.output.codeSplitting.groups` で分離し、さらにルート単位の `React.lazy` 分割（`AdminLayout`・`OutletMapWorkspace`・`LendingWorkspace`・`StaffTerminalPanel`・`AiAssistantDrawer`）と動的 `import('@hust-power/qr-decoder')` により初期バンドルを軽量化します。`SpatialCanvas3D` は `<Canvas frameloop="demand" shadows ... preserveDrawingBuffer: false>`（`PCFSoftShadowMap`・`dpr={[1, 1.5]}`）を採用し、カメラ遷移・`OrbitControls` 減衰・マウント後 `CanvasTexture`/`ExtrudeGeometry` 更新・`!reducedMotion` 時の `20–30fps` ビーコン点滅のみで `invalidate()` を発行します。WebGL非対応、`ErrorBoundary` 捕捉、または `webglcontextlost`（`event.preventDefault()`）発生時は空白画面を出さずに **`'2d'`** モードへ直接フォールバックし、`.pl-spatial-notice` と `Retry 3D` ボタンを表示します。アンマウント時にはジオメトリ・マテリアル・レンダラを確実に `.dispose()` します（React 19 `StrictMode` 対応）。

### 4.4 フロントエンド構成・2D/3D ドリルダウン & 4層WebGLフォールバックフロー

```mermaid
flowchart TD
  AppRoot["アプリルート - MotionConfig + LazyMotion + RouterContext"] --> Guard["RoleGuard + AuthContext /api/v1/auth/session"]
  Guard --> Stage["SpatialStage - localStorage viewMode 初期値 3d"]
  Stage --> Probe["第1層: probeWebGLSupport()"]
  Probe -->|"WebGL非対応"| Blueprint2D["2D設計図フォールバック - キャンパス / 建物 / 階 / 教室"]
  Probe -->|"対応"| ErrBound["第2層: ErrorBoundary"]
  ErrBound -->|"描画エラー"| Blueprint2D
  ErrBound -->|"正常"| Lazy3D["第3層: React.lazy + Suspense SpatialCanvas3D"]
  Lazy3D --> Watchdog["第4層: 4000ms 監視タイマー & webglcontextlost"]
  Watchdog -->|"喪失 / タイムアウト"| Blueprint2D
  Watchdog -->|"準備完了"| L1["階層1: CampusScene3D - 14棟・外周・OSM設備"]
  L1 -->|"全14棟から選択"| L2["階層2: BuildingCutaway3D - 階・貸出カウンター"]
  L2 -->|"階選択"| L2Floor["階層2（フロアフォーカス）: FloorPlanWorld3D - 座席なし輪郭"]
  L2Floor -->|"PowerLink教室"| L3["階層3: RoomBlueprint3D - 座席・コンセント"]
  L2Floor -->|"閲覧専用教室"| L3View["階層3: 閲覧専用案内 + 最寄りPowerLink誘導"]
  Blueprint2D -->|"Retry 3D"| Probe
```

---

## 5. コレオグラフィ・モーション（`motion@14.14.0`）と TopCV 風サーフェス洗練

- アプリケーションルートを `<MotionConfig reducedMotion="user">` と `<LazyMotion features={domAnimation}>` でラップします（フルバンドル約 `43 KB` に対し、`m` コンポーネントは約 `5 KB`）。
- **TopCV 風コントロール＆モーション洗練（`[TARGET]`、HUST クリムゾンとアンチ格子ルールを維持）**：
  - ソフトなピル型 CTA・フィルタチップ・セグメント切替（`--pl-radius-pill: 999px`）、円形ステッパー／アイコンボタン（`999px`）、角丸カード（`--pl-radius-card: 12px` + 微細な `--pl-shadow-sm`）を適用します。
  - `@media (hover: hover)` 環境では、ボタン／ピルが `transform: translateY(-1px)`、対話型カードが `transform: translateY(-2px); box-shadow: var(--pl-shadow-hover)` へ `--pl-duration-hover: 160ms`（`var(--pl-ease-standard)`）で滑らかに浮上し、`:active:not(:disabled)` は `transform: translateY(0) scale(0.985)` で応答します。
- GPUコンポジタ属性および色・影（`transform`、`opacity`、`background-color`、`border-color`、`color`、`box-shadow`、軽量SVG `stroke-dashoffset`）のみをアニメーション対象とし、`60fps` および `CLS <= 0.05` を維持します。`width`・`height`・`top`・`left`・`margin`・`padding` は一切アニメーションしません。
- `prefers-reduced-motion: reduce` および `useReducedMotion()` 下では、`--pl-duration-hover`/`--pl-duration-fast`/`--pl-duration-base` を `0ms` にし、ホバー時の `transform` 浮上および R3F `useFrame`・`demand` アニメーションを停止します。

### 5.1 3段階キネティックSplash（`2.7s-3.02s`）・認証限定3Dロボット & コンパクトポップアップ状態遷移

```mermaid
stateDiagram-v2
  [*] --> SplashGate: "sessionStorage hust_power.intro_splash.seen を確認"
  SplashGate --> SplashActive: "未表示・PasswordSetupModal無効・reduced-motion無効時"
  SplashGate --> RouteGate: "表示済み・抑止中・reduced-motion時 -> null"
  SplashActive --> SplashExit: "2700ms キネティック演出 (pointer-events none)"
  SplashExit --> RouteGate: "通常 320ms で終了"
  RouteGate --> NoAiWidget: "未認証または /login /verify-email /forgot-password /403 /404"
  RouteGate --> AuthWorkspace: "認証済み + /map /lending /staff /admin"
  state AuthWorkspace {
    [*] --> RobotLauncher
    RobotLauncher --> Robot3D: "Lazy 彫刻 AiRobotCanvas3D 正常 <= 4000ms"
    RobotLauncher --> Robot2D: "WebGL不可または喪失 -> AiRobotSvg2D"
    Robot3D --> FloatingPopup: "AiRobotTrigger クリック (z-55 右下)"
    Robot2D --> FloatingPopup: "AiRobotTrigger クリック (z-55 右下)"
    FloatingPopup --> HistoryPopover: "ヘッダー pl-clock アイコン押下"
    HistoryPopover --> FloatingPopup: "履歴スレッド選択または新規開始"
    FloatingPopup --> SSEStream: "POST /api/v1/ai/chat + アクションカード"
    SSEStream --> FloatingPopup: "ストリーム完了 / アクション承認"
    FloatingPopup --> RobotLauncher: "閉じる / Escape / 領域外クリック"
  }
```

---

## 6. セルフホストフォント（`assetsInlineLimit: 0`）と 3言語i18n（`vi` / `en` / `ja`）

- **`vite.config.ts` `build.assetsInlineLimit: 0`**: `@fontsource/be-vietnam-pro@5.3.0`・`@fontsource/inter@5.3.0`・`@fontsource/jetbrains-mono@5.3.0`・`@fontsource-variable/noto-sans-jp@5.3.0` の `182` 個の静的 `.woff2` ファイルを `/assets/` へ出力し、`data:font/` URI インライン化による `CSP font-src 'self'` コンソールエラーを `0` 件にします（外部 Google Fonts `<link>` も禁止）。
- `src/i18n/{index.tsx,vi.ts,en.ts,ja.ts}` 全体で厳格な `TranslationDictionary` を共有し（`vi` デフォルト・完全なベトナム語声調記号、建物建築キューの完全多言語化、Hold `< 60秒` と Loan `<= 5分` の緊急閾値分離、日時フォーマットとラベル修正）、`<html lang>` 同期、`tabular-nums`、および `ProblemDetail.code` のローカライズを行います。

---

## 7. 4デバイス・レスポンシブ & デスクトップ／タッチ密度設計（`1920x1080` & `375x812`）

- **Round 11 密度スケーリング（`[TARGET]`）**：高精度ポインタ環境（`@media (pointer: fine) and (min-width: 768px)`）のワークスペースでは、`.pl-auth-shell` 以外の操作部品を `36–40px`（`--pl-control-h: 38px`、`--pl-control-compact-h: 34px`）に引き締め、`.pl-ws-shell` を `14px` 本文・`12px–14px` 余白・`48–54px` 単一行ヘッダーで構成します。モバイル（`< 768px`）・粗いポインタ（`@media (pointer: coarse)`）・`.pl-auth-shell`（`/login`・`/forgot-password`）は `--pl-touch-min: 44px` を厳守し、`/login` の外観を100%保持します。

| デバイスクラス | ビューポート | レイアウト契約 |
| --- | --- | --- |
| **モバイル** | `375x812`（`375–430px`） | 1行コンパクトヘッダ（`<= 56px`）、コンパクトな `44px` `PinnedActiveBar`（1タップ **「Rời chỗ」** 付き）、`<= 54px` `MobileBottomNav`、折りたたみフィルタ、ボトムシート、`>= 44x44px` タップ領域、`scrollWidth <= innerWidth`。 |
| **タブレット** | `768–1023px` | デュアル2D/3Dステージを主役に据えた2ペイン分割 + 折りたたみ可能フィルタレールおよびスライドオーバー詳細パネル（マウス環境 `34–38px` / タッチ `>= 44px`）。 |
| **ノートPC** | `1024–1439px`（高さ `720–768px`） | コンパクトヘッダ（`48–54px`）、同一グリッド整列の検索・フィルタバー（`--pl-space-3`）、`34–38px` 操作部品、および `.pl-spatial-canvas-host` 高さ `clamp(330px, calc(100dvh - 380px), 500px)` により `1366x768` で初期縦スクロールなしを実現。 |
| **外部デスクトップ** | `1440–1920px+` | `--pl-max-workspace: 1840px` ワークスペースに `.pl-spatial-canvas-host` 高さ `clamp(500px, calc(100dvh - 390px), 680px)`（`1920x1080` で初期縦スクロールなし）、引き締めたデスクトップ密度 + インスペクタドロワー＆ステージ直下の4チャネル凡例。 |

---

## 8. フロントエンド品質・リント・テストゲート（`[EXISTS]`）

- **ゼロ警告リント・型チェック**: ルートワークスペースコマンド `npm run lint:packages && npm run typecheck:packages && npm run build:packages` とフロントエンド `npm run lint --workspace=frontend`（`eslint@9.39.5` `--max-warnings=0`）、`npm --workspace=frontend exec -- tsc --noEmit`（`typescript@6.0.3`・`strict: true`・`moduleResolution: "bundler"`）、`npm run svgo:check --workspace=frontend`（`svgo@4.1.0` Tier 1 & Tier 2 検証）、`npm run build --workspace=frontend`（`vite@8.4.0`）。
- **Vitest スイート**: QRパッケージ単体・相互検証テスト（`npm run test:packages`）およびフロントエンド Vitest スイート（`node:26.13.1`、`antiCaroGuard`・`QrMatrixSvg` ISO/IEC 18004 往復デコード・`QrScannerModal` カメラ/画像読取とストリーム解放・`qrPayload`・WAI-ARIA APG `<Select>`・Level-2 カウンター遷移・3階層＋フロアフォーカスドリルダウン + `FloorBlueprint2D` + `corridorSign`・ルーター・非ブロッキング `BrandIntroSplash`・`AiRobotTrigger` + `AiAssistantDrawer`・JWT/メール認証登録/PasswordSetup/パスワード再設定認証・`AdminAiPage`・`RoomCameraPanel` + `useServerLoopClockSync` + `useRoomVisionSse` + Level-3 カメラトグル `room-camera-2d-toggle-btn` / `room-camera-3d-toggle-btn`・2D/3Dシーン・StrictMode解放・WebGLフォールバック・貸出・i18nを網羅）。

### 8a. Vision AI 教室カメラUI（`RoomCameraPanel`・Round 28）

- **非侵入型オプトイン表示（`D4-201`）**：Level-3（2D/3D）マップで `hasCamera === true` かつログイン済みのユーザーにのみ **教室カメラ** トグルボタン（SVGO Tier 2 カスタムアイコン `pl-room-camera`）を表示します。`<video>` 要素は `controls={false}`・`disablePictureInPicture`・`playsInline`・`muted` を設定し、`HttpOnly` クッキーで `/api/v1/rooms/{code}/camera/stream` を再生します。
- **デモ明示とループ時刻同期**：`"Video minh họa"` バッジ（`vision-demo-badge`）、PDPL `91/2025/QH15` プライバシー通知（`vision-privacy-notice`）、`<canvas>` 机ポリゴン重畳表示（`vision-polygon-canvas`）、および `useServerLoopClockSync` による `serverNow` / `loopEpochAt` / `loopDurationMs` 位相同期を行います。
- **リアルタイムSSEと安全な状態カード**：`useRoomVisionSse` が `vision-desk-update` と `camera-status-update` を購読し（切断時は軽量ポーリングへフォールバック）、`DISABLED`・`OFFLINE`・未ぼかし非デモ拒否時は明確なステータスカードを表示し、`AdminBuildingsPage` のカメラトグルと連動します。

---

**関連仕様**: [フロントエンド設計方針と26ペアWCAGデータ](../DESIGN_DIRECTION.md) | [技術スタック決定と固定バージョン](../TECH_STACK_DECISIONS.md) | [Round 3 調査出典](../research/ROUND3_SOURCES.md)
