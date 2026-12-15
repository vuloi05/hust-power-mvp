<!-- cspell:words onnxruntime onnx dfine pyyaml opencv PDPL -->
# 02 — システムアーキテクチャおよびバックエンド設計（`docs/ja/02-architecture-and-backend.md`）

**ナビゲーション**: [README](../../README.md) | [01. 製品仕様書](01-product-specification.md) | **02. アーキテクチャ・バックエンド** | [03. API・データベース設計](03-api-and-database.md) | [04. フロントエンド3D・UI設計](04-frontend-3d-and-design.md) | [05. Dockerデモ手順書](05-docker-demo-runbook.md) | [English Baseline](../en/02-architecture-and-backend.md)

---

## 1. システムアーキテクチャと Round 1–5 の構成（`[EXISTS]`）

**Hust Power**はComposeプロジェクト `hust-power`（`D:\GitHub\hust-power-mvp`、ルートJavaパッケージ `vn.edu.hust.powerlink`）配下のコンテナ多層アーキテクチャで構成されています。

```text
[Student / Staff / Admin Browser]
        |  ローカルHTTP (3000 -> 80) または VPS HTTPS (443 -> tls-proxy -> frontend/backend)
        v
[Nginx 1.30.8-alpine3.24]  -- Static Vite/React 19.3 + Native History API Router
        |                     Dual 2D Blueprint + R3F 3D + 182 static @fontsource/*.woff2
        |                     try_files SPA fallback + Gzip + Immutable Cache + OWASP/HSTS Headers
        |--- /api/v1/ai/* SSE proxy (proxy_buffering off) -> http://ai-service:8000/api/v1/ai/
        |                       [Python 3.12 FastAPI ai-service: Groq/OrcaRouter/OpenRouter + RBAC + RtkCompressor]
        |--- /api/v1/rooms/*/camera*, /events & /api/v1/admin/cameras/* -> http://backend:8080/api/
        |--- /api/* reverse proxy (`backend_pool` keepalive 32) -> http://backend:8080/api/
        v
[Spring Boot 4.2.0 / Java 25 LTS + Build-Time AppCDS (`app.jsa`)]
  |-- Vision Proxy & Fusion (HttpClient + HMAC X-Vision-Secret, fail-safe when vision-service is off)
  |-- Java 25 Virtual Threads (JEP 491) + Bounded HikariCP (max 16)
  |-- Spring Security 7.2.0 + CORS (RFC 7519 HS256 JWT: HUST_POWER_SESSION + HUST_POWER_REFRESH)
  |-- EmailVerificationService (HUST学籍番号・許可ドメイン + SHA-256トークン + POST /verify-email)
  |-- PasswordResetService + PasswordResetMailService + JdkSmtpMailSender (JDK 25 Socket/TLS)
  |-- CloudinaryAvatarService (SHA-1 signed HTTP outside @Transactional) + PasswordPolicyValidator
  |-- Bucket4j 8.23.0 + Caffeine 3.3.1 Rate Limiter (429 + Retry-After) + RefreshTokenService
  |-- Caffeine Cache + ShallowEtagHeaderFilter (304 on public reads) + Gzip
  |-- @Scheduled Sweepers (FOR UPDATE SKIP LOCKED) + Clock (Asia/Ho_Chi_Minh)
        |  JDBC (PostgreSQL 42.7.14, SCRAM-SHA-256, port 5432, DB hust_power)
        v
[PostgreSQL 18.7-alpine3.24 - Container Tuned]
  |-- Flyway 12.11.0 (schema/V1,V3,V5,V7,V9,V11,V13,V15,V17,V19 + seed/V2,V6,V10,V14,V18 + prod/V8)
  |-- Atomic UPDATE ... RETURNING, user_refresh_tokens, password_reset_tokens, email_verification_tokens, ai_* tables
```

### 1.1 システム全体およびマイクロサービスゲートウェイ構成図

```mermaid
flowchart TB
  Browser["ブラウザ - React 19.3 / Vite 8.4"] -->|"HTTP :3000 または HTTPS :443"| Nginx["Nginx 1.30.8 / tls-proxy"]
  Nginx -->|"/ 静的SPA + 182 WOFF2"| Assets["静的Viteバンドル + CSP/OWASPヘッダ"]
  Nginx -->|"/api/v1/ai/* SSE proxy_buffering off"| AiSvc["FastAPI ai-service :8000 - Python 3.12"]
  Nginx -->|"/api/* (keepalive 32) & /actuator/health"| CoreSvc["Spring Boot 4.2.0 :8080 - Java 25 + AppCDS"]
  AiSvc -->|"9Router 6層動的キープール"| LLM["Groq / OrcaRouter / OpenRouter"]
  AiSvc -->|"Caller JWT 転送"| CoreSvc
  AiSvc -->|"psycopg3 Pool + /health 5s TTL"| PG[("PostgreSQL 18.7 :5432 - 24テーブル - V1..V26")]
  CoreSvc -->|"HikariCP max 16 / SCRAM-SHA-256"| PG
  CoreSvc -.->|"内部HTTP + HMAC（任意・フェイルセーフ）"| VisionSvc["FastAPI vision-service :8002 - ONNX D-FINE-N"]
```

### 1.2 Vision AI サイドカーマイクロサービス（`vision-service`・Round 28）

- **障害分離サイドカー（`vision-service` :8002 / dev :8003）**：`python:3.12.16-slim-bookworm` 上で `onnxruntime==1.24.4`（2 vCPU VPS向けスレッド上限設定）および `D-FINE-N`（`dfine-nano-coco` FP32 `15.26 MiB`、`model.onnx`）を、`opencv-python-headless==5.1.0.95`（無改変 LGPL-2.1 FFmpeg 動的ホイール）および `PyYAML==6.0.3`（`calibration/d4_201.yaml` 正規化ポリゴン）と共に実行します。
- **フェイルクローズプライバシー保護（PDPL `91/2025/QH15`）**：既定では「`Video minh họa`」ラベル付きのデモ映像（`source_kind='DEMO'`）のみ配信します。非デモ映像はサーバー側で人物・顔ぼかしを強制するか `503 Service Unavailable` で配信拒否し、実カメラ映像や `.onnx`/`.mp4` バイナリはGit・CIへ一切含めません。
- **セキュリティと状態統合の優先順位**：`vision-service` は PostgreSQL へ直接接続せず、`X-Vision-Secret` HMAC-SHA256 署名付き内部通信のみを行います。`backend` が `room_cameras`・`vision_desk_states`・`vision_audit_events`（`V25`/`V26`）を所有し、`HttpOnly` クッキー `HUST_POWER_SESSION` 限定でカメラAPIとSSEを配信します（URLトークン禁止、優先順位：`MAINTENANCE` > `STUDENT` > `CAMERA`）。`backend` は `vision-service` 停止時も正常に稼働します。

### コードベース境界（`Round 1` -> `Round 2` -> `Round 3` -> `Round 4` -> `Round 5` -> `2フォルダFlyway統合`）

| コンポーネント | `[EXISTS]` Round 1–2 基盤 | `[EXISTS]` Round 3–5 & デプロイ前統合実装（`M1` + `F2`–`F8` + `R5` + `Flyway 2フォルダ`） |
| --- | --- | --- |
| `backend/pom.xml` | `spring-boot-starter-parent:4.2.0`、Java `25`、`flyway-database-postgresql:12.11.0`、`validation`、`security`、`cache` + `caffeine:3.3.1`、`bucket4j_jdk17-*:8.23.0`、`springdoc-openapi:3.2.1`、`testcontainers-postgresql:2.0.5`、`-Xlint:all,-processing -Werror`、Checkstyle `14.5.0`、SpotBugs `4.10.5`、PMD `7.30.0`。 | 新規外部依存追加なし（RFC 7519 JWT、および SMTP/TLS メール送信はすべて JDK `Mac`/`Signature`/`Socket`/`SSLSocketFactory`・Spring `RestClient`・Jackson 3 を使用）。すべてのコンパイラおよび静的解析ゲートで `0 errors, 0 warnings` を維持。 |
| `backend/src/...` | `vn.edu.hust.powerlink` 配下の機能スライス：`config/`・`security/`・`common/`・`topology/`・`outlet/`・`lending/`・`scheduler/`。 | `admin/`、`AppUserEntity`/`AppUserRepository`、`AuthController`、`BearerAuthFilter`、`StaffBootstrapInitializer`、`StudentIdentityResolver`、`BuildingArchitecturalCueRegistry`、`ProblemLocalization`、`HustStudentCode`/`HustStudentCodeValidator`、`TokenService`、`RefreshTokenService`、`EmailVerificationService`、`EmailVerificationTokenEntity`/`Repository`、`TokenCleanupSweeper`、`AuthService`、`SecurityConfig` CORS、`PowerlinkSecurityProperties`、`application-prod.yml`、`mail/`（`PowerlinkMailProperties`・`MailMessage`・`MailDeliveryException`・`MailSender`・`JdkSmtpMailSender`・`PasswordResetMailService`）、`PasswordResetTokenEntity`/`Repository`、`PasswordResetService`、`PasswordResetController`（`/forgot-password`・`/reset-password`）、`PasswordResetInvalidException`、`BucketGroup.PASSWORD_RESET`、`LendingService.normalizeCheckoutLookup`（`HOLD_URI`・`LEGACY_HOLD_URI`・`PICKUP_CODE` 予約専用ガード・`STUDENT_CODE` ウォークイン）+ `LendingRepository.findStudentCodeByQrOrPickup`、および `SecurityHeaders` の `Permissions-Policy: camera=(self)` を追加。Flywayマイグレーションは2フォルダ偶数/奇数方式 `db/migration/schema/`（奇数DDL `V1..V19`）および `db/migration/seed/`（偶数DML `V2..V18`）で管理。 |

### クリーンコードとレイヤリング規約（`[TARGET]`）

- **薄いコントローラ（Thin Controllers）**: HTTPバインディング、`@Valid` バリデーション、サービス層への委譲のみを担当。コントローラ内にSQLや業務ロジックを記述しません。
- **コンストラクタ注入のみ**: 単一コンストラクタのSpring Beanでは冗長な `@Autowired` を省略し、フィールド注入を禁止します。
- **決定論的な時刻処理**: シフト境界、仮予約期限、貸出カウントダウン、自動リセットのすべてに `ZoneId.of("Asia/Ho_Chi_Minh")` で正規化された `java.time.Clock` を注入します。
- **コードの清潔性**: マジックナンバー、`System.out.println`、デッドコード、`TODO` スタブを排除し、コメントは「なぜ（why）」を説明する英語コメントのみとします。

---

## 2. 高スループット並行処理とリソース効率化

### 2.1 Java 25 仮想スレッド（JEP 491）

- `spring.threads.virtual.enabled=true` により有効化します。
- **Java 25 LTS を採用する理由**: OpenJDK **JEP 491**（*Synchronize Virtual Threads without Pinning*）により、従来のJDBCドライバやコネクションプールが使用する `synchronized` ブロック内でも仮想スレッドがキャリアスレッドから安全にアンマウントできるようになり、授業前後の集中アクセス時でもキャリアスレッド枯渇を防ぎます。
- **人為的なスロットリング禁止**: Hust Powerは負荷耐性を装うための `Thread.sleep` やCPU/RAMの過剰制限は一切行わず、軽量な非ブロッキングハンドラ、高速なSQL、および多層キャッシュによって高い実効性能を実現します。

### 2.2 有界 HikariCP プールとトランザクション衛生

HikariCPの最大接続数を仮想スレッド数に合わせて増やすと、PostgreSQL側のコンテキストスイッチとロック競合により性能が劣化します。Hust Powerは `(DB_CPU_Cores * 2) + Effective_Spindle_Count` に厳密に従って接続数を制限します。

```yaml
spring:
  threads:
    virtual:
      enabled: true
  datasource:
    hikari:
      maximum-pool-size: 16
      minimum-idle: 4 # application.yml 既定値（compose.yaml は HIKARI_MINIMUM_IDLE=16）
      connection-timeout: 3000
      leak-detection-threshold: 5000 # dev/test guardrail
  jpa:
    open-in-view: false
    hibernate:
      ddl-auto: validate
```

- **`open-in-view: false`**（`[EXISTS]`）: ビュー層やJSONシリアライズ中に希少なJDBC接続を保持し続けることを防ぎます。
- **極小スコープの `@Transactional`**: トランザクション内は純粋なローカルSQL処理のみに限定し、外部HTTP呼び出しを一切含めません。
- **PostgreSQL セッション保護**: `idle_in_transaction_session_timeout = 15s` および `lock_timeout = 3s` を設定し、停止したクライアントが在庫行をロックし続ける事態を防ぎます。

---

## 3. PostgreSQL 18.7 マイグレーション・競合安全なSQL・インデックス（`[TARGET]`）

### 3.1 2フォルダ偶数/奇数・不変 Flyway 運用規約（`12.11.0`、`schema/V1` + `seed/V2`）

- Spring Boot 4.x でモジュール分割された `spring-boot-starter-flyway` と PostgreSQL 18 方言対応の `org.flywaydb:flyway-database-postgresql:12.11.0` を組み合わせ、`spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed` で2フォルダを読み込みます。
- **2フォルダ偶数/奇数分割**:
  - `db/migration/schema/`（奇数バージョン `V1, V3, V5...`、DDL専用）：`schema/V1__init_schema.sql` に全 `20` テーブル・`CHECK` 制約・外部キー・明示的 `27` インデックス（部分/一意/`INCLUDE` カバリング）・`ai_config.guest_chat_enabled BOOLEAN NOT NULL DEFAULT FALSE` を統合定義し、`schema/V3__hardening_constraints.sql` で部分一意インデックス `ux_power_loans_active_battery`（計 `28` インデックス）および `5` つの時系列 `CHECK` 制約（`chk_class_shifts_time_order`・`chk_desk_sessions_time_order`・`chk_power_holds_time_order`・`chk_power_loans_time_order`・`chk_user_refresh_tokens_time_order`）を追加します。
  - `db/migration/seed/`（偶数バージョン `V2, V4, V6...`、DML専用）：`seed/V2__seed_initial_data.sql` に `14` 棟（対応棟 `4` + 周辺 `10`）、`5` `class_shifts`、`17` `rooms`、`287` `desks`（全 `CENTER_NO_OUTLET` に `extension_cord_recommended = TRUE` を付与）、`288` `outlet_ports`、`1` `desk_session`、`5` `lending_counters`（`TQB-T4 = 0/10`）、`46` `battery_units`（`AVAILABLE` 数を保つため `-07` `CHARGING` を使用）、`1` `staff_users` + `13` `app_users`（`!BOOTSTRAP_PENDING!`）、`3` `power_holds`、`4` `power_loans`、`4` `desk_reports`、`ai_config(id=1, guest_chat_enabled=FALSE)`、`rtk_stats(id=1)` を統合投入します。
- **不変性ルール**: デプロイ前統合後、適用済みマイグレーションは決して編集・改名せず、DDL追加は奇数バージョン（`schema/V5`・`V7`・`V9`・`V11`・`V13`・`V15`・`V17`・`V19`：`schema/V19` でレガシー外部ログイン保留テーブルと関連カラムを削除し、`chk_app_users_auth_provider` を `'LOCAL'` のみに限定）、シード／バックフィルは偶数バージョン（`seed/V6`・`V10`・`seed/V14` で既存アカウントへ `email_verified = TRUE` を設定、さらに `seed/V18` で `V19` 適用前に外部ログイン専用行を整理）として追加します。

### 3.2 過剰貸出ゼロの並行制御パターン（TOCTOU排除）

在庫数や空きポート数に対して、Java側で読み取り後にチェックして書き込む（`findById` -> `if (available > 0)` -> `save`）実装は厳禁です。

1. **単一文アトミック条件付き更新（クイック予約・チェックイン・貸出・延長）**:
   PostgreSQL `READ COMMITTED` 分離レベルのもとで単一SQL文を実行します：

   ```sql
   UPDATE lending_counters
   SET available_batteries = available_batteries - 1
   WHERE id = :counterId
     AND available_batteries > 0
   RETURNING available_batteries;
   ```

   PostgreSQLが行ロックを取得し、先行トランザクションのコミット後に `WHERE available_batteries > 0` を再評価するため、データベース側の `CHECK (available_batteries >= 0)` と合わせて **負の在庫を完全に防止** します。`available_extension_cords > 0` や `free_ports >= :portCount` にも同等のアトミック条件を適用します。
2. **非ブロッキング定期スイーパー（`FOR UPDATE SKIP LOCKED`）**:
   5分間クイック予約の期限切れ（`status = 'HELD' AND expires_at < :now`）やシフト終了時の講義室座席リセットを行うバックグラウンドバッチは、通常の学生リクエストをブロックしないよう `SKIP LOCKED` で処理対象を取得します：

   ```sql
   SELECT id, counter_id, need_extension_cord
   FROM power_holds
   WHERE status = 'HELD' AND expires_at < :now
   ORDER BY id ASC
   LIMIT 100
   FOR UPDATE SKIP LOCKED;
   ```

3. **決定的ロック順序（`ORDER BY id ASC`）**:
   複数行を更新するトランザクション（バッテリー交換 `swap`、`hold -> loan` 貸出確定、離席とセッション更新）では、常に `id` 昇順で行ロックを取得しデッドロックを根絶します。

### 3.3 部分インデックスおよびカバリング（`INCLUDE`）インデックス

- **部分インデックス（Partial Indexes）**: ホットなアクティブ行のみを対象にインデックスを構築し（`WHERE status IN ('HELD', 'ACTIVE')`、`WHERE status = 'HELD'`、`WHERE status = 'ACTIVE'`）、さらに学生1名（`student_code`）あたり有効な仮予約・貸出・座席セッションをそれぞれ最大 `1` 件に制限する部分一意インデックスを設けます。
- **カバリングインデックス（`INCLUDE`）**: 講義室・座席・カウンター・コンセント参照の頻出射影列を `INCLUDE` 句に含め（`schema/V1` + `[TARGET]` `schema/V5__performance_indexes.sql` の `idx_outlet_ports_desk_cover`・`idx_power_loans_active_counter_checkout`・`idx_power_holds_active_qr_lower`）、PostgreSQL 18.7 の **Index-Only Scan** で高速に応答します（`EXPLAIN (ANALYZE, BUFFERS)` により検証）。
- **Round 11 SQL & スイーパー効率化（`[TARGET]`）**: `TopologyQueryRepository`・`DeskMutationRepository` で集計前に `buildingId` 述語をプッシュダウンし、`AdminRepository.OVERVIEW_SQL` の16個のスカラサブクエリを `FILTER (WHERE ...)` CTE へ統合、`DeskAutoResetSweeper` を座席単位 `ROW_NUMBER()` 上限付きバッチSQL化し、`ai-service/app/services/usage_service.py` の集計クエリを集約します。

---

## 4. 多層キャッシュ・ETag・圧縮（`[TARGET]`）

| レイヤ | 技術 | 動作およびキャッシュ無効化 |
| --- | --- | --- |
| **インメモリキャッシュ** | `spring-boot-starter-cache` + 同期型 `CaffeineCacheManager`（`Caffeine 3.3.1`） | `application.yml` と `CacheConfig` で `buildings`・`shifts`・`rooms`・`counters` を設定（`maximumSize=1000`、`expireAfterWrite=60s`、`setAllowNullValues(false)`、`recordStats()`）。座席チェックイン・離席・報告やカウンター在庫変更時は `@CacheEvict` で対象エントリを即座に破棄。 |
| **HTTP条件付きキャッシュ** | `ShallowEtagHeaderFilter` | GET 公開参照エンドポイント `/api/v1/**` に適用し（`Cache-Control: no-store` が付与される `/api/v1/auth/**`・`/api/v1/student/**`・`/api/v1/staff/**`・`/api/v1/admin/**` 等の動的/機密ルートは除外し、公開参照コントローラが `CacheControl.noCache().cachePrivate()` -> `Cache-Control: no-cache, private` を返却して常にオリジン再検証を強制）、`ETag` ヘッダ発行および `304 Not Modified` 応答を実現。 |
| **レスポンス圧縮** | `server.compression.enabled=true` + Nginx `gzip on` | JSON（`application/json`、`application/problem+json`）および静的アセットを圧縮。 |
| **N+1 クエリ根絶** | Spring Data JPA DTO射影 & `@EntityGraph` | リポジトリは専用の `record` 射影を返却し、JPAエンティティの直接シリアライズを禁止。 |

---

## 5. セキュリティ・統合RBAC・IDOR対策・レート制限（`[EXISTS]`）

### 5.1 認証と3ロール分離（`Spring Security 7.2.0`）

- **公開参照・認証入口エンドポイント**: `GET /api/health`、`GET /actuator/health`、`GET /api/v1/topology/**`、`GET /api/v1/rooms/**`、`GET /api/v1/counters/**`、`GET /api/v1/shifts/current`、`GET /api/v1/lending/policy`、`GET /api/v1/auth/session`、`GET /api/v1/auth/providers`、および `POST /api/v1/auth/{login,register,verify-email,resend-verification,forgot-password,reset-password,refresh,logout,staff-login}`。認証済みユーザー共通ルートとして `GET/PATCH /api/v1/auth/me`、`POST/DELETE /api/v1/auth/me/avatar`、および `POST /api/v1/auth/change-password` を提供します。
- **RFC 7519 HS256 JWT・リフレッシュ回転・HUSTメール認証・ライブDB検証（`TokenService`、`RefreshTokenService`、`EmailVerificationService`、`AuthController`、`BearerAuthFilter`）**:
  - `POST /api/v1/auth/login` は `app_users`（および `staff_users` フォールバック）を `BCryptPasswordEncoder(10)` で*先に*検証し（不一致時は `401 INVALID_CREDENTIALS`）、未認証の `ROLE_STUDENT`（`!email_verified`）には `403 EMAIL_NOT_VERIFIED` を返します。成功時は RFC 7519 3部構成 HS256 アクセスJWT（`HUST_POWER_SESSION`、`HttpOnly`、`Path=/`、TTL `15m`）とリフレッシュJWT（`HUST_POWER_REFRESH`、`HttpOnly`、`Path=/api/v1/auth`、TTL `7d`）を発行し、SHA-256ハッシュを `user_refresh_tokens` に保存して `{ token, expiresAt, user }`（`Cache-Control: no-store`）を返します。
  - `POST /api/v1/auth/register` は `@HustStudentCode`（`^20[1-3][0-9]{5}$`）および `HUST_POWER_ALLOWED_EMAIL_DOMAINS`（既定 `sis.hust.edu.vn`、`400 INVALID_HUST_EMAIL_DOMAIN`）を検証し、`ORDER BY id ASC` で候補行をロックして有効トークンを持たない期限切れ未認証行を安全に上書きし（認証済み・特権・有効トークン残存時はアカウント列挙防止の一律 `201` 応答を返し `sandboxPreviewToken: null`）、`email_verified = FALSE` と `email_verification_tokens`（32バイト乱数の SHA-256 ハッシュ、TTL `24h`）を保存して `/verify-email?token=...` を送信し、JWT/Cookieを発行せず `201 Created`（`pendingVerification: true`）を返します。
  - `POST /api/v1/auth/verify-email`（メールスキャナの事前取得を防ぐため POST 専用）は `PESSIMISTIC_WRITE` で1回限り検証し `email_verified = TRUE` へ更新します（無効・使用済み・期限切れ時は `400 EMAIL_VERIFICATION_INVALID`）。`POST /api/v1/auth/resend-verification` は IP と正規化識別子の両方でレート制限し（`AuthRateLimiter`）、アカウント列挙防止の一律 `200 OK` を返します。`TokenCleanupSweeper` は期限切れトークンおよび有効トークンを持たない期限切れ未認証学生行を削除します。
  - `POST /api/v1/auth/forgot-password` & `POST /api/v1/auth/reset-password`（`PasswordResetController`・`PasswordResetService`・`PasswordResetMailService`・`JdkSmtpMailSender`）：`forgot-password` は未認証メールのアカウントを静かに無視し（一律 `200 OK`）、外部SMTPソケットを開く*前*に短い `REQUIRES_NEW` トランザクションで8文字・有効期限 `15` 分のSHA-256コードを発行し（SMTP送信失敗時は別の `REQUIRES_NEW` で即座に失効し `503 MAIL_DELIVERY_FAILED` を返却）、アカウント列挙防止の一律 `200 OK` を返します（`prod` 有効時は `sandbox` / `sandboxPreviewCode` を厳禁）。`reset-password` は `REQUIRES_NEW` 内で定数時間比較 `MessageDigest.isEqual` を実行し（誤入力で `attempts` を加算し `5` 回でロック）、`newPassword` の前後空白を保持したまま `BCrypt` 更新・`must_set_password` 解除・`token_version` 加算・`user_refresh_tokens` およびメモリキャッシュの全トークン失効を行います。
  - `POST /api/v1/auth/refresh` はリフレッシュトークンをアトミックに回転させ、リプレイ検知時に `family_id` 全体を失効させます。
  - `POST /api/v1/auth/logout` はリフレッシュファミリーを失効させ、`app_users.token_version` をインクリメントし、Caffeineで `jti` を無効化して `HUST_POWER_SESSION` と `HUST_POWER_REFRESH` の双方を削除します（`204 No Content`）。
  - `GET /api/v1/auth/me` および `BearerAuthFilter` は `appUserRepository.findAccountByUsername(...)` によりライブDBの `enabled`・`role`・`token_version` を検証します（`am="student_session"` トークンは常に `401` で拒否し、削除済み `app_users` のJWTも即時拒否します）。
  - `StaffBootstrapInitializer` は有効なBCryptハッシュを持たない待機アカウント（`!BOOTSTRAP_PENDING!`）のみに `HUST_POWER_STUDENT_PASSWORD`（`HUST_POWER_DEMO_SEED_AUTH_ENABLED=true` 時）・`HUST_POWER_STAFF_PASSWORD`・`HUST_POWER_ADMIN_PASSWORD` を初回投入し、再起動時に変更済みパスワードを上書きしません（`prod` で `admin_hust` が未設定かつ環境変数空の場合は fail-fast 起動拒否、`HUST_POWER_DEMO_SEED_AUTH_ENABLED=false` 時は未設定待機アカウントを無効化）。`matchesUsableHash(...)` は `!BOOTSTRAP_PENDING!` を `BCryptPasswordEncoder` の警告なしでクリーンに拒否（`401`）します。
- **学生向けエンドポイント**（`/api/v1/student/desks/**`・`/api/v1/student/holds/**`・`/api/v1/student/loans/**`・`/api/v1/student/active-desk`・`/api/v1/student/lending-status`、および互換エイリアス `/api/v1/desks/**`・`/api/v1/holds/**`・`/api/v1/loans/**`・`/api/v1/students/**`）:
  `hasAnyRole("STUDENT", "ADMIN")` を必須とします（未認証は `401`、`ROLE_STAFF` は `403`）。`StudentIdentityResolver` がIDORスコープ検証（不一致時 `403 FORBIDDEN_STUDENT_SCOPE`）を実施します。
- **スタッフ窓口端末（`/api/v1/staff/**`）**:
  `hasAnyRole("STAFF", "ADMIN")` を必須とします（`ROLE_STUDENT` は `403`）。署名鍵は `HUST_POWER_AUTH_SECRET` から読み込み（`prod` では `>= 32` 文字をfail-fast必須、ローカル開発・デモ時のみ `SecureRandom` フォールバック）、認証・スタッフ・管理者レスポンスには `Cache-Control: no-store` を付与します。
- **管理者コンソール（`/api/v1/admin/**`）**:
  `hasRole("ADMIN")` のみを許可します（`ROLE_STUDENT`・`ROLE_STAFF` は `403`）。ユーザー名／学籍番号重複時の `409 DUPLICATE_USER`、自己無効化・自己降格の禁止、および最終アクティブ管理者の保護（`409 INVALID_STATE_TRANSITION`）を強制します。`SecurityConfig` は `HUST_POWER_CORS_ALLOWED_ORIGINS` からCORSを設定します。

### 5.2 トークンバケット・レート制限（`Bucket4j 8.23.0` + `Caffeine`）

- 仮想スレッド環境で安全なロックフリーCAS実装である `com.bucket4j:bucket4j_jdk17-core:8.23.0` および `com.bucket4j:bucket4j_jdk17-caffeine:8.23.0` を採用します。
- 書き込み・認証エンドポイントに対しクライアントIPおよび `studentCode` 単位でレート制限を適用します（`/forgot-password`・`/reset-password` は IP 単位の `BucketGroup.PASSWORD_RESET` で `15` 回 / `60s`）。
- バケット枯渇時は HTTP `429 Too Many Requests`（`ProblemDetail` の `code: "RATE_LIMIT_EXCEEDED"`）とともに `Retry-After` および `X-RateLimit-Remaining` ヘッダを返します。

### 5.3 バリデーション・RFC 9457 `ProblemDetail`・OWASPヘッダ

- すべてのリクエストDTOおよび学生ヘッダ／クエリパラメータに `jakarta.validation`（`@Valid`、`@NotBlank`、`@Pattern`、`@Min`、`@Max`）を適用します。不正な `X-Student-Code` ヘッダ、必須項目の欠落、範囲外の `extendMinutes`（`30 | 60` 以外）、範囲外の `portCount` などの制約違反またはバインディング失敗時は、すべて **HTTP `400 Bad Request`**（`application/problem+json`、`code: "VALIDATION_ERROR"`、および任意で `violations` 配列）を返します。
- エラー応答はスタックトレース・SQLState・内部パスを一切露出せず、不変の機械可読 `code` フィールドを持つ `application/problem+json`（`ProblemDetail`）で統一します。
- Spring Securityは `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: strict-origin-when-cross-origin`、`Permissions-Policy: camera=(self), microphone=(), geolocation=()`、および `Content-Security-Policy` を送出します（`SecurityHeaders.java`・`frontend/nginx.security-headers.conf`・`ai-service/app/main.py` 間で `img-src 'self' data: blob: https://res.cloudinary.com;`・`worker-src 'self'`・`base-uri 'self'`・`form-action 'self'`・`frame-ancestors 'none'`・`object-src 'none'` と `/api/v1/ai/chat`・`/api/v1/ai/actions/*` の `Cache-Control: no-store` を統一し、カメラ＋Web Worker QRスキャナと Cloudinary アバター画像が同一基準で安全に動作するよう構成；`infra/nginx/vps-tls.conf` は `http2 on;`、`client_max_body_size 4m;` を設定し `default_server` で不正な `Host` を遮断）。

### 5.4 バックエンド リクエスト・セキュリティ・レート制限・キャッシュ処理パイプライン

```mermaid
flowchart LR
  Req["HTTPリクエスト"] --> F1["TraceMethodFilter - TRACE 405 遮断"]
  F1 --> F2["NoStoreHeaderFilter - auth/staff/admin/student に no-store"]
  F2 --> F3["RateLimitFilter - Bucket4j 7グループ 429"]
  F3 --> F4["BearerAuthFilter - HS256 JWT + DB token_version"]
  F4 --> F5["ShallowEtagHeaderFilter - Weak ETag 304 + Gzip"]
  F5 --> Ctrl["Controller - @Valid & DTO"]
  Ctrl --> Svc["Service + Caffeine キャッシュ 60s"]
  Svc --> Repo["Repository - HikariCP max 16 + SKIP LOCKED"]
  Repo --> PG[("PostgreSQL 18.7")]
```

### 5.5 AI ReActループ & IDOR対策 `pendingAction` 承認シーケンス

```mermaid
sequenceDiagram
  autonumber
  actor User as "認証済みユーザー"
  participant UI as "AiAssistantDrawer"
  participant AI as "FastAPI ai-service"
  participant LLM as "9Router LLMプール"
  participant DB as "PostgreSQL 18.7"
  participant SB as "Spring Boot Core"
  User->>UI: "D9-T1での100Wバッテリー予約を依頼"
  UI->>AI: "POST /api/v1/ai/chat (Bearer JWT / Cookie)"
  AI->>DB: "token_version検証・会話履歴読込"
  AI->>LLM: "ReAct Step 1 (ツール + 現行シフト状態)"
  LLM-->>AI: "create_hold_5m ツール呼出"
  AI->>AI: "HMAC-SHA256署名付き pendingAction 生成 (TTL 300s)"
  AI->>DB: "ai_messages へ登録 (pending_action status=PENDING)"
  AI-->>UI: "SSE event: action (HMAC除外)"
  User->>UI: "アクション承認ボタンをクリック"
  UI->>AI: "POST /api/v1/ai/actions/confirm (actionId)"
  AI->>DB: "所有者 + HMAC検証 + 原子的 PENDING -> EXECUTING"
  AI->>SB: "POST /api/v1/student/holds (Caller Bearer JWT)"
  SB-->>AI: "201 HoldResponse"
  AI->>DB: "EXECUTED確定・toolメッセージ追記"
  AI-->>UI: "200 実行結果 + stateChanged"
```

---

## 6. HUST 24時間シフトステートマシン（`Clock`、`Asia/Ho_Chi_Minh`）

すべてのシフト判定とスイーパー実行ウィンドウは `ZoneId.of("Asia/Ho_Chi_Minh")`（`ICT`、UTC+7）に基づき、重複しない10個の半開区間 `[start, end)` で評価されます。

| 時間帯 `[start, end)`（ICT） | `code` | `active` | `nextShiftCode` | スイーパーおよび `/api/v1/rooms` の動作 |
| --- | --- | --- | --- | --- |
| `06:45 – 09:15` | `CA_1` | `true` | `CA_2` | 1限シフト（1〜3時限）。 |
| `09:15 – 09:20` | `BETWEEN_SHIFTS` | `false` | `CA_2` | `CA_1` の座席自動リセットを実行（`SKIP LOCKED`）。UIは `CA_2` をプレビュー表示。 |
| `09:20 – 11:50` | `CA_2` | `true` | `SELF_STUDY` | 2限シフト（4〜6時限）。 |
| `11:50 – 12:30` | `SELF_STUDY` | `true` | `CA_3` | 昼休み・自習時間帯。`CA_2` の講義室座席をリセットしつつ `TQB` を維持。 |
| `12:30 – 15:00` | `CA_3` | `true` | `CA_4` | 3限シフト（7〜9時限）。 |
| `15:00 – 15:05` | `BETWEEN_SHIFTS` | `false` | `CA_4` | `CA_3` の座席自動リセットを実行。UIは `CA_4` をプレビュー表示。 |
| `15:05 – 17:35` | `CA_4` | `true` | `SELF_STUDY` | 4限シフト（10〜12時限）。 |
| `17:35 – 17:45` | `BETWEEN_SHIFTS` | `false` | `SELF_STUDY` | `CA_4` の講義室座席自動リセットを実行。UIは夜間 `SELF_STUDY` をプレビュー表示。 |
| `17:45 – 21:30` | `SELF_STUDY` | `true` | `CA_1` | 夜間図書館・自習時間帯（`TQB` 3〜5階および開放自習室）。 |
| `21:30 – 06:45` | `BETWEEN_SHIFTS` | `false` | `CA_1` | `21:30` に日次リセットを実行。`shiftCode` なしの `GET /api/v1/rooms` は `nextShiftCode`（`CA_1`）を解決し `previewNextShift: true` を設定。 |

---

## 7. OpenAPI上の留意点・静的リントゲート・テスト戦略（`[TARGET]`）

### 7.1 `springdoc-openapi-starter-webmvc-ui:3.2.1`

- Spring Boot `4.2.0` および Jackson 3（`tools.jackson`）と互換性があります。
- Nginxリバースプロキシ配下では、非推奨となった `server.forward-headers-strategy` に代わり、`server.request.header.forwarded.use-prefix=false` および `server.request.header.forwarded.strategy` を設定します。
- Swagger UIは厳格な `Content-Security-Policy` と競合するインラインスクリプト・スタイルを必要とするため、強化済み本番プロファイルではSwagger UIを無効化（または `/swagger-ui/**` のみCSPを分離）し、`docs/*/03-api-and-database.md` を正本の静的API契約書として扱います。

### 7.2 JDK 25 ゼロ警告静的リント3本柱（`0 errors, 0 warnings`）

| ゲート | Mavenプラグイン・エンジン | 固定バージョン | 備考（ビルド時のみ使用） |
| --- | --- | --- | --- |
| **コンパイラ警告** | `maven-compiler-plugin` | `3.16.0` | `<release>25</release>`、`-Xlint:all`、`-Xlint:-processing`、`-Werror`。 |
| **スタイル・クリーンコード** | `maven-checkstyle-plugin` + `checkstyle` | `3.6.0` + `14.5.0` | Java 25完全文法対応（`_` 無名パターン、レコード、switch式）。`config/checkstyle/checkstyle.xml` で違反 `0` 件。 |
| **バイトコードバグ解析** | `spotbugs-maven-plugin` + `spotbugs` | `4.10.5.0` + `4.10.5` | **JDK 25 クラスファイルメジャーバージョン69** に対応する ASM `9.11+` を使用。Java `record` DTO、`Instant`、`List.copyOf(...)` で `EI_EXPOSE_REP` を防止。 |
| **ソース静的解析** | `maven-pmd-plugin` + `pmd-java` | `3.28.0` + `7.30.0` | 未使用コード、循環的複雑度、バグ誘発パターン、並行処理ルールを検証（違反 `0` 件）。 |

> **ビルド時ライセンスに関する注記**: Checkstyle（`LGPL-2.1-or-later`）および SpotBugs（`LGPL-2.1`）は Maven `mvn verify` 実行時のみ動作し、実行用 `app.jar` には **一切同梱されません**。

### 7.3 テスト戦略（実PostgreSQL・単体テスト・結合テスト・50スレッド並行負荷試験）

- **単体テスト（Surefire）**: `Clock.fixed` を用いた10シフト時間帯・境界遷移（`09:14:59` -> `09:15:00` -> `09:20:00`）・教室番号正規化、`TokenServiceTest`（RFC 7519 HS256 JWT・パディングなしBase64url・`prod` 秘密鍵検証）、`JdkSmtpMailSenderTest`、`PasswordResetMailServiceTest`、`PasswordResetServiceTest`、`SweeperUnitTest`、および `ProdSecurityGuardrailsTest`。
- **API・セキュリティ結合テスト（Failsafe + Testcontainers）**: `@AutoConfigureRestTestClient` / `MockMvc` と `spring-boot-starter-security-test` を使用し、`/login`・`/register`・`/verify-email`・`/resend-verification`・`/providers`・`/setup-password`（`LOCAL` ユーザーは `403`）・`/forgot-password`・`/reset-password`・`/refresh`・`/logout`・`/me`、`HUST_POWER_SESSION` + `HUST_POWER_REFRESH` ローテーションとリプレイファミリー失効、`401`、`STUDENT`/`STAFF`/`ADMIN` 間の `403` RBAC/IDOR、`/api/v1/admin/**`、`429` + `Retry-After`、`ProblemDetail` を検証（`AuthJwtIT`・`EmailVerificationIT`・`PasswordResetIT`・`RateLimitIT`・`FlywaySchemaAndSeedIT`・`ProdFlywayCleanupIT` 等）。
- **Testcontainers `2.0.5`（`postgres:18.7-alpine3.24`）**: `spring-boot-testcontainers`、`testcontainers-postgresql:2.0.5`、`testcontainers-junit-jupiter:2.0.5`、および非ジェネリック型の `org.testcontainers.postgresql.PostgreSQLContainer` を使用（H2インメモリDBによる代替は禁止）。
- **並行ストレス実証**: 残り1台のバッテリーを巡る50並列スレッド競合テスト（`1` 件 HTTP `201`、`49` 件 HTTP `409 Conflict`、最終在庫 `== 0 >= 0`）、座席チェックイン競合テスト、および `EXPLAIN (ANALYZE, BUFFERS)` による実行計画検証。

---

**関連仕様**: [技術スタック決定と固定バージョン](../TECH_STACK_DECISIONS.md) | [フロントエンド設計方針](../DESIGN_DIRECTION.md) | [Round 3 調査出典](../research/ROUND3_SOURCES.md)
