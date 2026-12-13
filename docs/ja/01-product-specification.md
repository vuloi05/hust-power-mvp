<!-- cspell:words onnx PDPL -->
# 01 — 製品仕様書（`docs/ja/01-product-specification.md`）

**ナビゲーション**: [README](../../README.md) | **01. 製品仕様書** | [02. アーキテクチャ・バックエンド](02-architecture-and-backend.md) | [03. API・データベース設計](03-api-and-database.md) | [04. フロントエンド3D・UI設計](04-frontend-3d-and-design.md) | [05. Dockerデモ手順書](05-docker-demo-runbook.md) | [English Baseline](../en/01-product-specification.md)

---

## 1. 製品ビジョンと適用範囲（`[EXISTS]` vs `[TARGET]`）

**Hust Power**（リポジトリ：`D:\GitHub\hust-power-mvp`、Composeプロジェクト名：`hust-power`）は、ハノイ工科大学（HUST / Trường Đại học Bách khoa Hà Nội）の学生・窓口スタッフ・管理者向けに設計されたキャンパスユーティリティWebアプリケーションです。18名のHUST学生への構造化現地インタビュー調査およびMVP Phase 2検証で裏付けられた2つの相互関連するボトルネックを解決します。

1. **シフト連動の電源コンセント不足**: 講義室や図書館のフロアに空席が残っているにもかかわらず、壁際・窓際のコンセントが届く座席がすべて埋まっている問題を解消します。
2. **100WノートPC用モバイルバッテリー・延長コード貸出の摩擦**: 高負荷なIDE、Docker、シミュレーションツールを動かす学生が授業途中でバッテリー切れを起こした際、各貸出カウンターで100W PDモバイルバッテリー、丸ピンPC用変換アダプタ、延長コードを即座に確認・予約できる仕組みを提供します。

### 提供スコープの境界

| スコープ区分 | 状態 | 内容 |
| --- | --- | --- |
| **Round 1 基盤** | `[EXISTS]` | Docker Compose（R4移行後 `name: hust-power`）、PostgreSQL `18.7`、Spring Boot `4.2.0`（`GET /api/health`、`GET /actuator/health`）、React `19.3.1` + TypeScript `6.0.3` + Vite `8.4.0`、初期 `tokens.css`、Tier 1 カスタム `24x24` SVGアイコン6種、静的 `vi.ts`。 |
| **Round 2 フルMVP Phase 2** | `[EXISTS]` | 動的階層トポロジ `Campus -> Building -> Room -> Desk -> Outlet`（対応棟 `D9`・`TC`・`D4`・`TQB` + HUST周辺棟10棟）、12時限HUSTシフト制御、空占有・データ乖離防止機構（チェックイン / **「Rời chỗ」**（離席する）/ 現場報告 / 自動リセット）、5カウンターの100W貸出（5分間クイック予約、10秒学生証・QR窓口端末、2時間カウントダウン、`+30分` / `+60分` 延長）、3言語UI（`vi` / `en` / `ja`）、セキュリティ・レート制限、ゼロ警告リントゲート。 |
| **Round 3 フルスタック刷新（`M1`–`M5`）** | `[EXISTS]` | 製品ブランドを **Hust Power** へ刷新、独自Tier-2 `HustPowerLogo` + `favicon.svg`、統合Cookie/Bearer認証・3ロールRBAC（`STUDENT`・`STAFF`・`ADMIN`）、ネイティブ History API 明示的SPAルーター（明示的 `17` パスルート + `*` ワイルドカード、`/403`/`/404` を含む）、管理者コンソール（`/admin/*`）、格子・方眼（Caro/Grid）全面禁止のクリーンなミニマルサーフェス（`antiCaroGuard.test.ts` 検証済み）、`assetsInlineLimit: 0` によるCSPフォントエラー解消、**2D建築設計図** + **リアルHUST 3D** デュアル表示（WebGL非対応時は `'2d'` へ自動フォールバック）、`1920x1080` + コンパクト `375x812` レイアウト、4チャネル色覚バリアフリー凡例。 |
| **Round 4 本番VPS対応・JWT認証・ミニマルUX（`F2`–`F12`）** | `[EXISTS]` | `D:\GitHub\hust-power-mvp` への移行（`hust-power`・`HUST_POWER_*`・標準ポート `3000`/`8080`/`5432` 内部 `expose`）、RFC 7519 3部構成 HS256 JWT（`HUST_POWER_SESSION` + `HUST_POWER_REFRESH`）と `user_refresh_tokens` ローテーション・`token_version` 失効管理、クイック新規登録（`/register`）、`17` 教室 + `5` 窓口スタッフ + `6` 学生、ミニマルヘッダー（言語ドロップダウン・テーマアイコンスイッチ・統合アカウント/ユーティリティメニュー）+ 中央単一カード `/login`、`compose.prod.yaml` + `infra/nginx/vps-tls.conf` + `scripts/backup-db.sh`/`restore-db.sh`。 |
| **Round 5 認証UX改善・パスワード再設定（`M1`–`M3`）** | `[EXISTS]` | パスワード再設定トークンスキーマ（`password_reset_tokens`）、外部依存ゼロの JDK 25 SMTP + Sandbox メール基盤（`JdkSmtpMailSender`・`HUST_POWER_MAIL_MODE=sandbox\|smtp\|disabled`・`prod` での `sandbox` 完全抑止）、`POST /api/v1/auth/forgot-password` & `/reset-password`（アカウント列挙防止・`REQUIRES_NEW` 5回失敗ロック・`token_version` と `user_refresh_tokens` 失効）、`/login` のクイックデモ入力欄削除と学生向けプレースホルダー整理（`vi`/`en`/`ja`）、「パスワードをお忘れですか？」リンク -> 2ステップ `/forgot-password` 画面、`.env.example`。 |
| **マイクロサービス・HustPower AI・キネティックSplash・2フォルダFlyway統合** | `[EXISTS]` | 2フォルダ偶数/奇数Flyway統合（`spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed`、`schema/V1__init_schema.sql` + `schema/V3__hardening_constraints.sql`：全 `20` テーブル・明示 `28` インデックス・`5` つの時系列 `CHECK` 制約・`ai_config.guest_chat_enabled=FALSE`、`seed/V2__seed_initial_data.sql`：`14` 棟・`5` 時限・`17` 教室・`287` 席（`CENTER_NO_OUTLET` 延長コード推奨ルール含む）・`288` コンセント口・`5` カウンター（`TQB-T4=0/10`）・`46` バッテリー・`1` `staff_users` + `13` `app_users` `!BOOTSTRAP_PENDING!`）、動的マルチキー自動検出（`GROQ_API_KEY*`・`ORCAROUTER_API_KEY*`・`OPENROUTER_API_KEY*`）対応 Groq/OrcaRouter/OpenRouter 6層フォールバック・`RtkCompressor`・認証必須3ロールRBAC（未認証 `/chat`・`/history`・`/actions/confirm` は `401 UNAUTHORIZED_STAFF`）を備えた Python 3.12 + FastAPI `ai-service`（`8000` / dev `8001`）、3段階キネティック `BrandIntroSplash`（`HustPowerLogo variant="splash"` `128x128`、格子背景・進捗バー・四隅ブラケット・バッジ排除）+ `antiCaroGuard`、彫刻3D `AiRobotTrigger` + コンパクト Big-Tech 風 `AiAssistantDrawer`（`52–56px` 単一行ヘッダー、`>=72%` チャット領域、クイックチップ3種、`pl-ai-history-popover`、Grammarly無効化 `rows=1` ピル入力欄、`/login`・`/forgot-password`・`/`・`/403`・`/404` および未認証時は非表示）、`/admin/ai` 設定 & ピュアSVGトークン分析、レスポンシブ Icon+Text/Icon-Only ボタン（`43` 種の Tier-1 アイコン）、`113` Backend UT + `66` Testcontainers IT、`76` 件の `ai-service` pytest（`5` ファイル）、`253` 件の Vitest（`35` ファイル）、および **`288` 件**のE2Eテストスイート（`39` ファイル）。 |
| **Round 10 内製QRワークスペース・カメラ/画像スキャン・階別カウンター誘導** | `[EXISTS]` | ルート npm workspaces（`packages/*`, `frontend`）でランタイム依存ゼロの ISO/IEC 18004 `@hust-power/qr-encoder@1.0.0` と `@hust-power/qr-decoder@1.0.0`（`BarcodeDetector` 高速パス + 純TS GF(256) RSデコーダ、`qrcode` + `jsqr` `devDependencies` 相互検証済み）を提供。`QrMatrixSvg`（`quietZone >= 4`・ライト/ダーク共通の白背景 `--pl-qr-bg`/`--pl-qr-fg`）、`Permissions-Policy: camera=(self)`、`QrScannerModal`（ライブ `getUserMedia` カメラ + 画像アップロード読取 + HIDウェッジ）、`LendingService.normalizeCheckoutLookup`（`powerlink://hold/<pickupCode>/<studentCode>`・旧 `POWERLINK:HOLD:<id>:<pickupCode>` 互換・`^PL-\d+$` 予約専用ガード・8桁学籍番号ウォークイン貸出）、他カウンター横断返却検索、および Level-2 建物ビューからの `/lending` 直接遷移を実装。 |
| **Round 19–20 プロフィール・公開マップ・最適化** | `[EXISTS]` | `/map*` と `/lending` の未認証ゲスト閲覧対応（操作時はログイン誘導）、`ProfileModal` + `AvatarCropper` & `ChangePasswordModal`（`GET/PATCH /api/v1/auth/me`、非401 `GET /api/v1/auth/session` プローブ、マジックバイト＋ImageIO 検証付き Cloudinary アバター登録/削除 `POST/DELETE /api/v1/auth/me/avatar`、`POST /api/v1/auth/change-password`）、`GET /api/v1/rooms/floor-map`、`QuickHoldModal` での貸出時間選択（`30m`/`60m`/`90m`/`120m`、既定 `120m`、管理者設定上限 `60..480m`）と返却 `5分前` 延長ウィンドウ／リマインダー（`V11`）、ビルド時 AppCDS（`app.jsa`）、PostgreSQL 18 コンテナ最適化、Nginx `keepalive` + `4m` 上限 + `res.cloudinary.com` CSP、`Cache-Control: no-cache, private` + `ETag`、および `ai-service` `/health` DB ping キャッシュ。 |
| **Round 21–24 フロアフォーカスステージ・APG Select・HUSTメール認証・`LOCAL` 認証一本化（`U1`–`U8`, `M1`–`M2`）** | `[EXISTS]` | ステージ内 **3階層空間ドリルダウン（階層2内フロアフォーカスサブ状態付き）**（`Campus -> Building Cutaway -> Floor Focus -> Room`、`/map/:buildingCode/floor/:floorNumber` の `FloorPlanWorld3D` & `FloorBlueprint2D`、`RoomFloorSheet` 完全削除）、`dvh` ベースのステージ高さ + `computeBoundingBoxCameraFit` 自動フレーミング、均整な検索・フィルタグリッド、全ネイティブ `<select>` を置換する共通 WAI-ARIA APG Select-Only Combobox（`<Select>`）、自己登録時の8桁HUST学籍番号（`^20[1-3][0-9]{5}$`）+ 許可済み大学ドメイン（`@sis.hust.edu.vn`）+ `/verify-email`（`POST /api/v1/auth/verify-email` & `/resend-verification`）、外部OAuth/OIDCを完全撤去し `LOCAL` 認証・メール認証・パスワード再設定（`POST /api/v1/auth/login`・`/register`・`/forgot-password`・`/reset-password` + `seed/V18` & `schema/V19`）へ一本化、スキップボタンなし・`prefers-reduced-motion: reduce` 時非表示の `BrandIntroSplash`、および `FloorPlan3DScene` の `corridorSign` 修正。 |
| **Round 27 全14棟フルキャンパス・フロア優先ドリルダウン・3D景観完成・AI応答品質改善・QRプレビューカード（`T1`–`T6`）** | `[EXISTS]` | **HUST全14棟**（PowerLink対応4棟 `D9・D4・TC・TQB` の `127` 教室 + 出典付き閲覧専用周辺10棟 `C1・C2・C7・D3・D3-5・D5・D6・D7・D8・B1` の `183` 教室 = **計 `310` 教室**・`86` 階層 `building_floors` を `schema/V23` + `seed/V24` で構築、`D6 = 4` 階へ是正、未検証 `26` 階の誠実な未検証表示、空き電源フィルタから閲覧専用室を除外し `excludedViewOnlyCount` を返却）、`/map/:buildingCode/floor/:n` の **フロア優先（Floor-First）** UX（座席非表示の教室フットプリント・階層機能ラベル・4チャネル凡例・双方向同期の横並び教室リストを経て `/map/:buildingCode/:roomCode` または閲覧専用ドロワーへ遷移）、プロシージャル3D/2D景観完成（OSM 4多角形外周フェンスと門開口、3門の守衛室/遮断機/案内板、歩道・縁石スロープ・ボラード、駐輪・バイク置場3か所、スポーツコート囲い/ゴール/ネット、スタジアムのゴールポスト、Hồ Tiền 護岸、非方眼ランニングボンド石畳の C1 広場、インスタンス化周辺都市ブロック）、抑制注釈ゼロの IDE JDT null警告解消、AIアシスタント応答衛生化（内部ツール名や `G_*` ID漏洩の排除、セッション表示名の利用、折りたたみ可能な日本語/英語/ベトナム語参照元要約）、および `HoldQrModal` を再利用する `ROLE_STUDENT` 限定・シークレット非保持の **`HOLD_QR` / `LOAN_TIMER`** プレビューカード（GPUカウントダウン、SSE/`visibilitychange` 同期）。 |
| **Round 28 画像認識による空席検知（`vision-service`、`T0`–`T5`）** | `[TARGET]` | `T0` 3Dラベル可読性復旧（`>= 12 / >= 11 CSS px`）、オプションの `vision-service`（Python `3.12` + FastAPI + ONNX Runtime `D-FINE-N` COCO専用、ポート `8002`/dev `8003`、本番環境は `profiles: ["vision"]` により既定OFF）、Cookie限定認証による `D4-201` デモ映像配信（URLトークン排除）、サーバー主導ループ時計 `(loopEpochAt, loopDurationMs)` 同期（`> 0.5s` 補正）、教室単位 SSE `RoomVisionEventBroker`、単一正本融合ロジック（`MAINTENANCE`/`NO_OUTLET` > `CHECK_IN` > `CAMERA` > `DEFAULT`）、`ADMIN` 切替API、非デモ映像のフェイルクローズ拒否（`503` + `UNKNOWN`）、およびベトナム個人データ保護法 `91/2025/QH15` 第32条準拠（透明通知・映像保存なし・顔認証なし）。 |

---

## 2. 定量ユーザー調査のエビデンス（18名のHUST学生インタビュー調査）

MVP Phase 2のすべての機能優先度は、**18名のHUST学生**に対する構造化インタビュー調査および継続的なMVP Phase 2検証に直接基づいています。

### 2.1 インタビュー回答者の属性

| 項目 | 内訳（`n = 18`） | 割合 |
| --- | --- | --- |
| **性別・主要端末** | 男性（`18/18`）、WindowsノートPC（`18/18`） | `100%` / `100%` |
| **専攻 — 日越ITプログラム（HEDSPI）** | `15` 名 | `83.3%` |
| **専攻 — コンピュータ工学** | `1` 名 | `5.6%` |
| **専攻 — 自動車工学** | `1` 名 | `5.6%` |
| **専攻 — 制御・自動化工学** | `1` 名 | `5.6%` |
| **入学期 — K67** | `7` 名 | `38.9%` |
| **入学期 — K68** | `10` 名 | `55.6%` |
| **入学期 — K69** | `1` 名 | `5.6%` |

### 2.2 ハードウェアの消費電力と授業時間とのギャップ

- **バッテリー持続時間 vs 履修・自習時間**: 高負荷な開発・工学ツール（IDE、Docker、VMware、MATLAB・シミュレーション）を稼働させると、学生のWindowsノートPCは **`1.5〜2時間`** で消耗します。一方、標準的な講義ブロックは **`3〜4時間`**、タ・クアン・ブー図書館（TQB / Thư viện Tạ Quang Bửu）での自習は **`3〜8時間`** に及びます。
- **100W PD vs 180WゲーミングPC**: 高出力のゲーミングノートPCは通常 `180W` ACアダプタを前提としています。`100W` USB-C PDモバイルバッテリーは、高負荷なコンパイルやシミュレーション実行中の満充電ではなく「バッテリー消耗速度の緩和」として機能するため、Hust Powerでは各カウンターカードにこの注意喚起を明示します。
- **端子・ケーブルの多様性**: 一部の薄型・旧型ノートPCではUSB-C PDに加えて丸ピンDC電源端子が使用されているため、貸出カウンターでは内蔵USB-Cケーブルだけでなく丸ピンPC用変換アダプタの在庫も管理する必要があります。

### 2.3 困りごとの発生頻度・場所・既存対処の限界

| 指標 | 定量結果 | 運用上の詳細 |
| --- | --- | --- |
| **発生率** | **`100%`（`18/18`）** | `55.6%`（`10/18`）が週 `4〜6` コマで電源不足に直面。`44.4%`（`8/18`）が週 `1〜3` 回直面。 |
| **旧講義棟（`D9`・`TC`・`D4`）** | **`61.1%`（`11/18`）** | `D9-306`、`D9-401`、`D9-501` など `50〜60` 名以上を収容する教室でも教壇・壁際に `1〜2` 口しかなく、中央列には電源がありません。 |
| **タ・クアン・ブー図書館（`TQB` 4〜5階）** | **`38.9%`（`7/18`）** | 空席自体は残っていても、使用可能なコンセントに隣接する座席がすべて埋まっています。 |
| **重大な発生タイミング** | **`> 55%`** | 実験・実習（Lab）、課題の緊急提出（Web技術など）、またはリアルタイム出席確認の瞬間にバッテリー低下が発生します。 |
| **ネガティブな感情影響** | **`94.4%`（`17/18`）** | `44.4%` が学習の中断による強いストレス、`22.2%` が他人に電源共有やPC借用を頼む際の気まずさ・遠慮、`11.1%` が設備への不満を回答。 |
| **既存対処への不満足** | **`88.9%`（`16/18`）** | 下宿・寮への一時帰宅（往復 `20〜30` 分）、カフェ移動（1回 `30,000〜50,000 VND`）、PC終了、スマートフォンでの代替など。 |

### 2.4 2つの中核課題とMVP Phase 1検証結果

- **課題1**: 突然のバッテリー切れによる成績減点、提出遅延、作業データ消失の不安を取り除くこと。
- **課題2**: 見知らぬ学生に電源共有やPC借用を頼む気まずさや遠慮をなくし、自分のペースで自律的に学習できるようにすること。

**事前説明なしのPhase 1検証結果（`18/18` 名によるテスト）:**

- **`100%`（`18/18`）** がコンセプトを即座に理解しました。
- **`83.3%`（`15/18`）** が2つの機能系統（コンセントマップ + 100Wモバイルバッテリー貸出）を自力で把握しました。
- **`83.3%`（`15/18`）** が製品の魅力度を `65%` 以上と評価しました（うち **`61.1%`** が `80%〜95%` と高評価）。
- **機能の優先度**: **`61.1%`（`11/18`）** がソリューション2を最優先に選択（`44.4%` コンセントマップ・フィルタ + `16.7%` 離席ボタン）、**`38.9%`（`7/18`）** がソリューション1を選択（100W在庫確認、5分間クイック予約、10秒学生証・QR窓口貸出）。
- **主な利用トリガー**: `55.6%` が授業開始前の確認、`27.8%` が長時間のグループ学習・試験対策、`16.7%` がバッテリー残量 `15%` 未満での緊急貸出と回答しています。

---

## 3. HUST空間スコープ・教室番号規則・12時限スケジュール

### 3.1 動的データ階層とフロア優先（Floor-First）ドリルダウン

Hust Powerは画面へのハードコードを避け、データベース駆動の階層モデル（`Campus -> Building Cutaway -> Floor Focus -> Room Blueprint / View-Only Drawer -> Desk -> Outlet`）でキャンパス設備を表現し、Level 2 内に **フロアフォーカス（Floor Focus）** サブ状態（`/map/:buildingCode/floor/:n`）を備えます：

1. **階層1 — キャンパス（`/map`）**：`14` 棟すべて、5本の道路軸、3つの門、外周フェンス、駐輪場3か所、スポーツコート、`Quảng trường C1`、`Hồ Tiền`、`Sân vận động Bách Khoa`、および周辺都市ブロックを表示（教室・座席詳細は非表示）。
2. **階層2 — 建物断面（`/map/:buildingCode`）**：全 `14` 棟について階層 `1..N` を積み上げ表示し、`building_floors` の階層機能ラベルと教室・カウンター数を表示（座席は非表示）。
3. **階層2（フロアフォーカス）— 単一階平面（`/map/:buildingCode/floor/:n`）**：階（ボタン・3Dスラブ・キーボード）を選択すると他の階がフェード・退避し（`transform`/`opacity` のみ、`prefers-reduced-motion: reduce` 時は即時切替）、選択階のみを **教室フットプリントのみ（座席ゼロ）** で表示します。階層機能ラベル、階段・廊下コア、4チャネル状態指標、空き口数（または閲覧専用バッジ）、および **双方向同期する横並び教室リスト** を備えます。未検証階では建築床スラブと誠実な「検証済み部屋データはまだありません」表示および最寄りPowerLink棟への1タップ誘導を出します。
4. **階層3 — 教室設計図 / 閲覧専用ドロワー（`/map/:buildingCode/:roomCode`）**：PowerLink対応4棟では個別座席・コンセント・4チャネルマーカー・`DeskInspectorDrawer` を描画し、閲覧専用10棟（`view_only = TRUE`・座席 `0`・コンセント `0`）では教室名・公開収容人数（出典がある場合）・参照出典（`sourceRef`）・「この建物にはまだPowerLinkコンセントがありません」案内・最寄りPowerLink空き教室への1タップ誘導を表示します。

### 3.2 PowerLink対応棟（`4` 棟）vs 閲覧専用周辺棟（`10` 棟）

| 区分 | 建物コード | APIフラグ（`powerLinkEnabled` / `viewOnly`） | 詳細および統合初期シード（`seed/V2` + `V22` + `V24`） |
| --- | --- | --- | --- |
| **PowerLink対応棟（`4`）** | `D9`（5階）・`D4`（5階）・`TC`（5階）・`TQB`（10階） | `powerLinkEnabled: true` / `viewOnly: false`（座席・電源・カウンター在庫のリアルタイム管理） | 4対応棟に **計 `127` 教室**（`D9`: `37`・`D4`: `28`・`TC`: `43`・`TQB`: `19`、うち現地実測 `17` 教室 + R25出典推定 `110` 教室）+ **100W窓口 `5` か所**（`D9-T1`・`D4-T1`・`TC-T1`・`TQB-T3`・`TQB-T4`）。`ADMIN` による動的切替に対応。 |
| **閲覧専用HUST周辺棟（`10`）** | `C1`（4階）・`C2`（3階）・`C7`（9階）・`D3`（5階）・`D3-5`（5階）・`D5`（5階）・`D6`（4階）・`D7`（5階）・`D8`（11階）・`B1`（10階） | `powerLinkEnabled: false` / `viewOnly: true`（出典確認済みの階・教室のみ、座席 `0`・口 `0`） | **出典確認済みの閲覧専用 `183` 教室**（`C1`: `32`・`C2`: `5`・`C7`: `6`・`D3`: `14`・`D3-5`: `8`・`D5`: `18`・`D6`: `20`・`D7`: `26`・`D8`: `32`・`B1`: `22`；全14棟計 **`310` 教室**・`86` 階、`D6` は `4` 階へ修正）。架空の座席・電源は一切作成せず、公開教室データのない `26/86` 階は未検証状態を明示します。空き電源フィルタ（`onlyAvailable`・`minFreePorts`・`outletType`）は閲覧専用室を除外し、「空きなし」と誤認させず `excludedViewOnlyCount` で理由を説明します。 |

> **HUST教室番号の整合性（`D3,5-201`・`B1-301a`・書式例 `C7-E301`）**: 架空の教室コードは一切生成せず、閲覧専用 `183` 室のすべてに出典を `docs/research/ROUND27_BUILDINGS_SOURCES.md` へ記録しています。`D3,5-201`（正規コード `D3-5-201`、192席）と `B1-301a`（48席）は検証・投入済み（`seed/V24`）で、`D3-5-xxx`・`C7-614M`・`B1-HOI-TRUONG`（350席）の大文字小文字非依存検索にも対応します。一方 `C7-E301` は公開一次出典が確認できないため書式例に留め、データベースには投入していません（`C7` は `C7-223`・`C7-M312`・`C7-E605`・`C7-614M` 等の検証済み `6` 室を収録）。閲覧専用室の検索時は当該室と最寄り対応棟への1タップ誘導（`contextualGuidance`）を返します。

### 3.3 リアルタイム12時限シフト変換（`Clock`、`Asia/Ho_Chi_Minh`）

HUSTは毎日12時限の授業時間割（`06:45–17:35`）に加えて昼休み・夜間の自習時間帯で運用されています。Hust Powerは注入可能な `java.time.Clock`（`UTC+7`）から現在のシフトを判定します。

| HUST時限 | 現地時間帯 `[start, end)` | シフトコード | `active` | 動作仕様 |
| --- | --- | --- | --- | --- |
| 1〜3時限 | `06:45 – 09:15` | `CA_1` | `true` | 1限シフト（朝前半）。次シフトは `CA_2`。 |
| 休憩 | `09:15 – 09:20` | `BETWEEN_SHIFTS` | `false` | `CA_1` の講義室座席をリセット（`SKIP LOCKED`）。UIは `CA_2` をプレビュー表示。 |
| 4〜6時限 | `09:20 – 11:50` | `CA_2` | `true` | 2限シフト（朝後半）。次シフトは `SELF_STUDY`。 |
| 昼自習 | `11:50 – 12:30` | `SELF_STUDY` | `true` | `CA_2` の講義室座席をリセットしつつ `TQB`・開放自習席を維持。次は `CA_3`。 |
| 7〜9時限 | `12:30 – 15:00` | `CA_3` | `true` | 3限シフト（午後前半）。次シフトは `CA_4`。 |
| 休憩 | `15:00 – 15:05` | `BETWEEN_SHIFTS` | `false` | `CA_3` の座席をリセット。UIは `CA_4` をプレビュー表示。 |
| 10〜12時限 | `15:05 – 17:35` | `CA_4` | `true` | 4限シフト（午後後半）。次シフトは `SELF_STUDY`。 |
| 休憩 | `17:35 – 17:45` | `BETWEEN_SHIFTS` | `false` | `CA_4` の講義室座席をリセット。UIは夜間 `SELF_STUDY` をプレビュー表示。 |
| 夜間自習 | `17:45 – 21:30` | `SELF_STUDY` | `true` | 夜間図書館・自習時間帯（`TQB` 3〜5階）。次は `CA_1`。 |
| 夜間閉館 | `21:30 – 06:45` | `BETWEEN_SHIFTS` | `false` | `21:30` に日次リセットを実行。`GET /api/v1/rooms` で `shiftCode` 省略時は `nextShiftCode`（`CA_1`）を解決し、`previewNextShift: true` を返却。 |

### 3.4 HUST 12時限シフト・自動リセットのライフサイクル

```mermaid
stateDiagram-v2
  [*] --> CA_1: "06:45 ICT (1-3時限)"
  CA_1 --> Break_0915: "09:15 Sweeper SKIP LOCKED"
  Break_0915 --> CA_2: "09:20 ICT (4-6時限)"
  CA_2 --> Midday_SelfStudy: "11:50 講義室座席リセット"
  Midday_SelfStudy --> CA_3: "12:30 ICT (7-9時限)"
  CA_3 --> Break_1500: "15:00 Sweeper SKIP LOCKED"
  Break_1500 --> CA_4: "15:05 ICT (10-12時限)"
  CA_4 --> Break_1735: "17:35 Sweeper SKIP LOCKED"
  Break_1735 --> Evening_SelfStudy: "17:45 ICT (TQB・自習)"
  Evening_SelfStudy --> Overnight_Between: "21:30 日次一括リセット"
  Overnight_Between --> CA_1: "06:45 翌日 (CA_1 プレビュー)"
```

---

## 4. MVP Phase 2 機能要件 — 系統1：シフト連動コンセントマップ

1. **2D建築設計図 & リアルHUST 3D デュアル空間マップ**:
   - **2D Blueprint**（`CampusBlueprint2D`・`BuildingBlueprint2D`・`RoomBlueprint2D`：`wall-top` 教壇/出入口、`wall-left` 廊下側電源、`wall-right` 窓際、`.pl-plug-strip` 座席グリッド）と **3D Campus**（`<gridHelper>` を排したリアルHUST建築）を即座に切替可能。WebGL非対応や `webglcontextlost` 時は自動的に `'2d'` へフォールバックします。
   - 4つの教室プロファイル（`LECTURE_TIERED`・`CLASSROOM_COMPACT`・`LIBRARY_STUDY`・`LIBRARY_GROUP`）内で、`WALL_OUTLET`（壁側座席・電源あり）、`WINDOW_OUTLET`（窓側座席・電源あり）、`CENTER_NO_OUTLET`（中央列座席・電源なし）を明確に区別します。
   - 端子種別（`TWO_PIN`・`THREE_PIN`・`USB_C`）、`totalPorts`、`freePorts`、`noiseLevel`、`hasNearWindow`、`extensionCordRecommended` を表示します。
2. **グループ・空き状況フィルタリング**:
   - `buildingCode`、`shiftCode`、`onlyAvailable`、`minFreePorts >= 1 / 2 / 3`（`TQB-501` 等のグループ学習や講義室コーナーに対応）、および `outletType` で教室・座席を絞り込みます。
3. **4チャネル色覚バリアフリーと3ステップ簡単ガイド**:
   - **「使用中」** と **「電源なし」** の見分けづらさを解消するため、すべての状態を **4つの独立チャネル**（セマンティックカラー・幾何シルエット・線種/ハッチングパターン・多言語テキスト `vi`/`en`/`ja`）でエンコードします。
   - 常設の4チャネル凡例と、簡潔な3ステップ・インタラクティブオンボーディングを提供します。
4. **空占有・データ乖離防止機構（学生 `38.9%` の懸念への対策）**:
   - **1タップ・チェックイン**: 認証済みアカウント（`STUDENT` または `ADMIN`）に対して座席・ポートをアトミックに `IN_USE` へ更新します。
   - **固定バー + 1タップ離席（「Rời chỗ」 / Leave Desk）**: モバイルのコンパクトな `44px` `PinnedActiveBar` およびデスクトップのバナーにより、離席操作と同時に電源を即座に解放します。
   - **現場からの状態報告（Crowd Report）**: 現地の学生が `AVAILABLE`・`IN_USE`・`MAINTENANCE`（破損・故障）を任意メモ付きで報告でき、`lastVerifiedAt` を更新して管理者コンソール向け `'OPEN'` トリアージ項目を生成します。
   - **シフト終了時自動リセット**: スケジュール済みスイーパー（`FOR UPDATE SKIP LOCKED`）がシフト切替時に期限切れの座席セッションを自動解放します。
   - **同階の最寄り空き教室提案**: 現在の教室が満席の場合、すべての教室マップレスポンスに同階または同棟の `nearbyAvailableRooms` を含めて案内します。

---

## 5. MVP Phase 2 機能要件 — 系統2：100W貸出・ロール別ワークスペース

1. **5か所のリアルタイムHUST貸出カウンター**:
   - `D9-T1`、`TC-T1`、`D4-T1`、`TQB-T3`、`TQB-T4` における100Wバッテリーおよび3口延長コードの在庫数をリアルタイム表示します。
   - 透明性の高いハードウェア仕様カードを提供：`100W PD`（`USB-C PD x2 + USB-A x1`）、内蔵USB-Cケーブル、丸ピンPC用変換アダプタの対応状況、および **`180W` ゲーミングPCに対する明確な注意書き**。
2. **アトミックな5分間クイック予約と最寄りカウンター案内**:
   - 学生（特にバッテリー残量 `< 15%` の緊急時）が本体および任意の延長コードを `5分間` 仮押さえし、`pickupCode` と `qrPayload` を取得できます。
   - 選択したカウンターの在庫が `0/10` の場合、APIは RFC 9457 `409 Conflict`（`OUT_OF_STOCK`）を返し、在庫のある最寄りカウンター（例：`TQB-T4` -> `TQB-T3`）を `suggestedAlternatives` として埋め込むことで1タップ切替を可能にします。
3. **10秒窓口端末と選択式貸出カウントダウン**:
   - **スタッフ窓口端末（`/staff`・`/staff/terminal`、`STAFF` または `ADMIN`）**: `QrScannerModal` によるライブ `getUserMedia` カメラ読取またはQR画像アップロード（`@hust-power/qr-decoder` の `decodeImageFile`）、あるいはHIDキーボードウェッジ／学籍番号（`MSSV`）入力により、`checkout`（貸出確定）・`return`（返却完了）・`swap`（交換）・`restock`（在庫補充）を `10秒未満` で完了します。正規 `powerlink://hold/<pickupCode>/<studentCode>`、旧 `POWERLINK:HOLD:<id>:<pickupCode>`、予約専用の厳格な `PL-xxxx` 照合、8桁学籍番号ウォークイン貸出、および他カウンター横断QR/MSSV返却検索に対応します。
   - **選択式貸出ライフサイクル（`30`–`120分` 既定、上限 `480分` まで設定可）**: 学生は `QuickHoldModal` 内で `requestedLoanMinutes`（既定選択肢 `30`/`60`/`90`/`120`、上限 `maxLoanDurationMinutes`）を選択でき、サーバー側 `dueAt` 基準のライブカウントダウンと **返却期限5分前リマインダー**（5分間予約の `< 60秒` 緊急閾値とは分離）を表示します。カウンターに予備在庫があり `extensionCount < maxExtensions` かつ残り **`5分` ウィンドウ内**（`extensionWindowMinutes`）の場合のみ **1タップ `+30分` / `+60分` 延長** を許可し、期限超過時は `OVERDUE` へ遷移します。
4. **3ロールRBAC・公開閲覧・プロフィール・ミニマルUX（`Round 3`–`Round 24`）**:
   - **メール認証付きHUST登録・パスワード再設定・プロフィール（`/login`・`/verify-email`・`/forgot-password`）**: `[ログイン | クイック登録]` タブを備えた本番準拠の `/login` カード（8桁学籍番号 `^20[1-3][0-9]{5}$` と `HUST_POWER_ALLOWED_EMAIL_DOMAINS` 許可大学メール（既定 `@sis.hust.edu.vn`）必須；`POST /api/v1/auth/register` はセッション発行なしで `201` 認証待ちを返し `/verify-email` の `POST /api/v1/auth/verify-email` で確定、再送API対応）、`.pl-auth-label-row` の「パスワードをお忘れですか？」リンク -> `/forgot-password`、およびアカウントメニュー内の `ProfileModal` + `ChangePasswordModal` による `displayName` 更新・アバター切抜/登録/削除（`<= 2MB`、Cloudinary CDN）・`POST /api/v1/auth/change-password` を提供します。
   - **`GUEST`（公開）および `STUDENT`**（`/map`・`/map/:buildingCode`・`/map/:buildingCode/floor/:floorNumber`・`/map/:buildingCode/:roomCode`・`/lending`・`/verify-email`）：未認証ゲストは `/map*` と `/lending` で全 `14` 棟のフロア優先フロー（`Campus -> Building Cutaway -> Floor Focus -> Room / View-Only Drawer`）および在庫を参照可能（操作時はログイン誘導）。メール認証済み `STUDENT` は座席チェックイン・離席・報告、100Wクイック予約、AIアシスタントのシークレット非保持 **`HOLD_QR` / `LOAN_TIMER`** プレビューカード（`HoldQrModal` 再利用・GPUカウントダウン・SSE/`visibilitychange` 同期、`STAFF`/`ADMIN` には非表示、内部ツール名・`G_*` ID非露出）、およびプロフィール／パスワード管理を行えます。
   - **`STAFF`**（`/staff`・`/staff/terminal`）：5カウンターすべて（`staff_d9`・`staff_tc`・`staff_d4`・`staff_tqb3`・`staff_tqb4`）対応の10秒貸出・返却・交換・補充専用端末。`/admin/*` へのアクセスは `403` で遮断。
   - **`ADMIN`**（`/admin`・`/admin/overview`・`/admin/buildings`・`/admin/users`・`/admin/reports`・`/admin/ai` および全ロール横断アクセス）：システムKPI概要、建物の `powerLinkEnabled` と多言語名称管理、ユーザーCRUD・ロール・担当カウンター割当（最終管理者保護あり）、座席故障報告のトリアージ、およびAI設定・9Router状態・トークン利用分析。

### 5.1 ロール別エンドツーエンド業務フロー

```mermaid
flowchart TD
  Unauth["未認証ユーザー"] -->|"AIウィジェット非表示 / API 401"| AuthGate["/login /verify-email /forgot-password -> HS256 JWT (LOCAL)"]
  AuthGate -->|"ROLE_STUDENT"| Student["学生 - ROLE_STUDENT"]
  AuthGate -->|"ROLE_STAFF"| Staff["窓口スタッフ - ROLE_STAFF"]
  AuthGate -->|"ROLE_ADMIN"| Admin["システム管理者 - ROLE_ADMIN"]
  Student -->|"/map 2D/3D 3階層 + フロアフォーカス"| DeskFlow["チェックイン -> 固定バー -> 離席・報告"]
  Student -->|"/lending 5カウンター"| HoldFlow["5分予約 -> 409 最寄り代替提案"]
  Student -->|"認証限定 AiRobotTrigger"| StudentAI["ReActツール -> pendingAction承認"]
  Staff -->|"/staff/terminal < 10秒"| CounterFlow["QR/学籍番号 貸出 -> 交換 -> 返却 -> 補充"]
  HoldFlow -->|"pickupCode 読取"| CounterFlow
  Admin -->|"/admin/* 8エンドポイント"| AdminFlow["powerLinkEnabled切替 / 報告処理 / ユーザー管理"]
  Admin -->|"/admin/ai"| AiOps["9Router設定・トークン分析"]
```

---

## 6. 非機能要件および不正利用防止ルール

- **3言語ライブ切替とミニマルヘッダー**: ページリロードなしで言語ドロップダウン（`VI`/`EN`/`JA`）、テーマアイコンスイッチ（`role="switch"`）、統合アカウント/ユーティリティメニュー（ログイン時は `ProfileModal`・`ChangePasswordModal` トリガー、未認証で `/map*`/`/lending` 閲覧時はログインCTA）を即時切替。教室番号・在庫数・タイマーには `tabular-nums` を適用します。
- **4デバイス・レスポンシブUXと WCAG 2.2 AA**: `375x812` モバイル、`768x1024` タブレット、`1024–1439px` ノートPC、`1440–1920px+` 外部デスクトップ（`1920x1080` 最適化）の各環境において、ライト／ダーク両テーマで検証します。
- **並行性・不正利用防止の不変条件**:
  - 学生1名（`studentCode`）あたり同時保持可能な仮予約・貸出は最大 `1` 件、利用中座席セッションも最大 `1` 件（PostgreSQL 部分一意インデックスで強制）。
  - 高並列アクセス下でも過剰貸出ゼロ（単一文アトミック `UPDATE ... RETURNING` + `CHECK >= 0`）。
  - 書き込み・認証エンドポイントに対するトークンバケット・レート制限（`Bucket4j` -> HTTP `429` + `Retry-After`）、RFC 7519 HS256 JWT Cookie（`HUST_POWER_SESSION` + `HUST_POWER_REFRESH`）、`user_refresh_tokens` ファミリー失効・`token_version` ログアウト無効化、および全ルートでの Bearer RBAC 保護。

---

**関連仕様**: [技術スタック決定と固定バージョン](../TECH_STACK_DECISIONS.md) | [フロントエンド設計方針](../DESIGN_DIRECTION.md) | [Round 3 調査出典](../research/ROUND3_SOURCES.md)
