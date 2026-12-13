<!-- cspell:words onnx -->
# 05 — Docker Compose スタック・本番VPS構築・デモ手順書（`docs/ja/05-docker-demo-runbook.md`）

**ナビゲーション**: [README](../../README.md) | [01. 製品仕様書](01-product-specification.md) | [02. アーキテクチャ・バックエンド](02-architecture-and-backend.md) | [03. API・データベース設計](03-api-and-database.md) | [04. フロントエンド3D・UI設計](04-frontend-3d-and-design.md) | **05. Dockerデモ手順書** | [English Baseline](../en/05-docker-demo-runbook.md)

---

## 1. 固定バージョン Compose スタック（`compose.yaml`、`name: hust-power`）

**Hust Power**は `D:\GitHub\hust-power-mvp` 配下で非推奨の `version:` キーを省略した Docker Compose Specification を採用し、プロジェクト名を `hust-power` に固定しています。これにより全コンテナ、ブリッジネットワーク（`hust-power-net`）、およびボリューム（`hust_power_pgdata`・`hust_power_m2_cache`）がホスト上の他プロジェクトから完全に分離されます。コード内部の技術識別子（`vn.edu.hust.powerlink`・`powerlink-backend`・`powerLinkEnabled`・`--pl-*`）は互換性のため維持しつつ、Docker・データベース（`hust_power`）・Cookie（`HUST_POWER_SESSION` / `HUST_POWER_REFRESH`）・環境変数（`HUST_POWER_*`）は `hust-power` に統一されています。

### 固定ベースイメージと検証済みダイジェスト（`[EXISTS]`）

| サービス / ステージ | ベースイメージ・タグ | Docker Hub Index SHA256 ダイジェスト | 実行ユーザー |
| --- | --- | --- | --- |
| `db` | `postgres:18.7-alpine3.24` | `sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71` | `postgres`（SCRAM-SHA-256） |
| `backend`（ビルド） | `maven:3.10.2-eclipse-temurin-25-alpine` | `sha256:6b11edc062a0d1e745276f1dc1b62074f9216d3bf26d9588671cd04771c2a41b` | ビルドステージ |
| `backend`（実行） | `eclipse-temurin:25.0.5.1_2-jre-alpine-3.24` | `sha256:69c2a26e9894016e274c880fa542956d005b3755f84db765145185e87405bd89` | `appuser:appgroup`（非root） |
| `ai-service`（実行） | `python:3.12.16-slim-bookworm` | `sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64` | `appuser:appgroup`（非root） |
| `frontend`（ビルド） | `node:26.13.1-alpine3.24` | `sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5` | ビルドステージ |
| `frontend`（実行） | `nginx:1.30.8-alpine3.24` | `sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3` | `nginx`（非root、`cap_net_bind_service=+ep`） |
| `tls-proxy`（`prod`） | `nginx:1.30.8-alpine3.24` | `sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3` | `nginx`（`compose.prod.yaml`） |
| `frontend-dev`（`dev`） | `node:26.13.1-alpine3.24` | `sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5` | 開発コンテナ |
| `backend-dev`（`dev`） | `maven:3.10.2-eclipse-temurin-25-alpine` | `sha256:6b11edc062a0d1e745276f1dc1b62074f9216d3bf26d9588671cd04771c2a41b` | 開発コンテナ |
| `ai-service-dev`（`dev`） | `python:3.12.16-slim-bookworm` | `sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64` | 開発コンテナ |

### 1.1 ローカル Compose vs 本番 VPS トポロジ図

```mermaid
flowchart TB
  subgraph Local["ローカル Compose - compose.yaml（127.0.0.1 のみ）"]
    LH["ループバックポート - 127.0.0.1:3000 / :8080 / :8000 / :5432"]
    LDev["Dev プロファイル - 127.0.0.1:5173 / :8081 / :8001"]
  end

  subgraph Prod["本番 VPS - compose.prod.yaml"]
    Internet["公開 HTTPS :443 / HTTP :80 - hustpower.id.vn"] --> TLS["tls-proxy nginx 1.30.8 + Certbot ACME"]
  end

  subgraph Net["Docker Bridge hust-power-net - 本番では ports !reset"]
    FE["frontend nginx :80 - 静的配信 + /api & /api/v1/ai"]
    BE["backend Spring Boot :8080"]
    AI["ai-service FastAPI :8000 - 最小限 x-ai-environment"]
    DB[("db PostgreSQL 18.7 :5432 - 本番は内部 expose のみ")]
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

## 2. 環境変数設定と標準デフォルトポート（`.env.example`）

### 標準ローカルポート割り当てとDB分離

ローカルの `compose.yaml` ではホスト・コンテナとも開発標準値（`5432`・`3000`・`8080`・`8000`・`5173`）を使用し、VPS 本番の `compose.prod.yaml` では `db` に `ports: !reset []` と `expose: ["5432"]` を適用して外部公開を防ぎます：

| 環境変数 | デフォルト値（`.env.example`） | コンテナ側ポート | 用途 |
| --- | --- | --- | --- |
| `POSTGRES_PORT` | `5432` | `5432` | PostgreSQL `18.7`（`hust_power`、`compose.prod.yaml` では `ports: !reset []`） |
| `BACKEND_PORT` | `8080` | `8080` | Spring Boot ランタイム（`compose.prod.yaml` では `ports: !reset []`） |
| `BACKEND_DEV_PORT` | `8081` | `8080` | Maven `spring-boot:run`（`--profile dev`） |
| `AI_SERVICE_PORT` | `8000` | `8000` | Python FastAPI `ai-service`（`compose.prod.yaml` では `ports: !reset []`） |
| `AI_SERVICE_DEV_PORT` | `8001` | `8000` | Uvicorn `--reload` AI 開発サーバー（`--profile dev`） |
| `FRONTEND_PORT` | `3000` | `80` | Nginx 静的SPA + `/api` & `/api/v1/ai` プロキシ（`prod` では `ports: !reset []`） |
| `FRONTEND_DEV_PORT` | `5173` | `5173` | Vite HMR 開発サーバー（`--profile dev`） |

> **シークレット管理規約**: `.env` は厳格に Git 管理外です。`.env`・`*.pem`・`*.key` を閲覧・出力・コミットしないでください。起動前に `cp .env.example .env` で複製し、CSPRNG 秘密鍵をローカルに設定してください。

### `.env.example` 全 `65` 基本変数リファレンス（AI マルチキー自動検出対応）

| 環境変数 | ローカル標準値（`.env.example`） | VPS 本番推奨値（`compose.prod.yaml`） | 用途 |
| --- | --- | --- | --- |
| `POSTGRES_DB` | `hust_power` | `hust_power` | PostgreSQL データベース名 |
| `POSTGRES_USER` | `hust_power` | `hust_power` | PostgreSQL SCRAM-SHA-256 ロール名 |
| `POSTGRES_PASSWORD` | `change_me_local_dev_only` | 強力な CSPRNG（`openssl rand -hex 32`） | 必須DBパスワード |
| `POSTGRES_PORT` | `5432` | 内部専用（`ports: !reset []`） | ホスト側PostgreSQLポート（ローカル `5432:5432`） |
| `BACKEND_PORT` | `8080` | 内部専用（`ports: !reset []`） | ホスト側バックエンドHTTPポート |
| `BACKEND_DEV_PORT` | `8081` | `prod` では未使用 | ホスト側 `backend-dev` ポート |
| `SPRING_PROFILES_ACTIVE` | `docker` | `prod`（`compose.prod.yaml` で強制） | 有効な Spring Boot プロファイル |
| `FRONTEND_PORT` | `3000` | 内部専用（`ports: !reset []`） | ホスト側Nginx HTTPポート |
| `FRONTEND_DEV_PORT` | `5173` | `prod` では未使用 | ホスト側 Vite HMR ポート |
| `HUST_POWER_PUBLIC_URL` | `http://localhost:3000` | `https://<your-domain>` | 正規公開オリジン |
| `HUST_POWER_CORS_ALLOWED_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173,http://127.0.0.1:5173,https://hustpower.id.vn` | `https://<your-domain>` | カンマ区切りCORS許可オリジン |
| `HUST_POWER_FORWARDED_STRATEGY` | `web-server` | `web-server` | 転送ヘッダ処理方式 |
| `HUST_POWER_INTERNAL_PROXIES` | RFC 1918 + `127.0.0.1` 正規表現 | Dockerブリッジ / 信頼プロキシ正規表現 | Tomcat `RemoteIpValve` 対象 |
| `HUST_POWER_AUTH_SECRET` | *(空 -> devでは一時 `SecureRandom`、`/admin/ai` とAIチャット不可)* | `>= 32` 文字の CSPRNG 必須（`/admin/ai` とAIチャットに必須） | `backend` + `ai-service` 共有の HS256 JWT HMAC 署名鍵 |
| `HUST_POWER_JWT_ISSUER` | `hust-power` | `hust-power` | RFC 7519 `iss` クレーム |
| `HUST_POWER_JWT_ACCESS_TTL_MINUTES` | `15` | `15` | Access JWT & `HUST_POWER_SESSION` TTL |
| `HUST_POWER_JWT_REFRESH_TTL_DAYS` | `7` | `7` | Refresh JWT & `HUST_POWER_REFRESH` TTL |
| `HUST_POWER_COOKIE_SECURE` | `auto` | `true`（`compose.prod.yaml` で強制） | Cookie `Secure` 属性 |
| `HUST_POWER_COOKIE_SAME_SITE` | `Lax` | `Lax` | Cookie `SameSite` ポリシー |
| `HUST_POWER_ALLOWED_EMAIL_DOMAINS` | `sis.hust.edu.vn` | `sis.hust.edu.vn`（または `sis.hust.edu.vn,hust.edu.vn`） | 許可する HUST メールドメイン一覧 |
| `HUST_POWER_EMAIL_VERIFICATION_TTL_HOURS` | `24` | `24` | メール認証トークン・リンク有効期限（時間） |
| `HUST_POWER_STUDENT_PASSWORD` | *(空 -> `!BOOTSTRAP_PENDING!` ロック)* | `demoSeedAuthEnabled=false` 時は無視 | 未初期化のシード学生パスワード初回投入（`demoSeedAuthEnabled=true` 時） |
| `HUST_POWER_STAFF_PASSWORD` | *(空 -> `!BOOTSTRAP_PENDING!` ロック)* | 未初期化シード有効時は強固なパスワード設定 | 窓口スタッフ初期パスワード初回投入 |
| `HUST_POWER_ADMIN_PASSWORD` | *(空 -> `!BOOTSTRAP_PENDING!` ロック)* | **未初期化の `prod` では強力な値設定が必須** | `admin_hust` パスワード初回投入 |
| `HUST_POWER_DEMO_SEED_AUTH_ENABLED` | `false` | `false`（`compose.prod.yaml` で強制） | デモ用シードアカウントログインの有効化（オプトイン） |
| `HUST_POWER_SCHEDULER_ENABLED` | `true` | `true` | 予約期限・シフト終了スイーパー有効化 |
| `HUST_POWER_RATE_LIMIT_ENABLED` | `true` | `true` | Bucket4j `429` レート制限有効化 |
| `HUST_POWER_MAX_RESTOCK_DELTA` | `50` | `50`（範囲 `1..500`） | 1回の補充で追加可能な最大台数 |
| `HUST_POWER_MAX_LOAN_DURATION_MINUTES` | `120` | `120`（範囲 `60..480`） | `/admin` で上書きされる前の最大貸出時間（分） |
| `HUST_POWER_LOAN_EXTENSION_WINDOW_MINUTES` | `5` | `5` | `+30m`/`+60m` 延長を許可する返却期限前ウィンドウ（分） |
| `HUST_POWER_LOAN_REMINDER_MINUTES` | `5` | `5` | 期限間近リマインダーを表示する返却期限前分数 |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | *( `.env.example` では空)* | Cloudinary 資格情報（`backend` 専用） | `/profile` の WebP/JPEG アバターアップロードを有効化（未設定時はローカル代替） |
| `HUST_POWER_CLOUDINARY_FOLDER` | *(空 -> `powerlink/<envTag>/avatars`)* | 任意上書き（例：`powerlink/prod/avatars`） | Cloudinary 内のアップロード先フォルダ |
| `HUST_POWER_MAIL_MODE` | `disabled` | `smtp`（`HUST_POWER_PROD_MAIL_MODE` 経由；`prod` では `sandbox` 禁止） | パスワード再設定メール配信モード（`disabled \| sandbox \| smtp`） |
| `HUST_POWER_SMTP_HOST` | *(空)* | SMTPリレーホスト名 | JDK 25 `JdkSmtpMailSender` 向け SMTP ホスト |
| `HUST_POWER_SMTP_PORT` | `587` | `587`（`STARTTLS`）または `465`（暗黙的TLS） | SMTP 接続ポート（`1..65535`） |
| `HUST_POWER_SMTP_USERNAME` | *(空)* | SMTPアカウントユーザー名 | SMTP `AUTH PLAIN` / `AUTH LOGIN` 認証ユーザー名 |
| `HUST_POWER_SMTP_PASSWORD` | *(空)* | SMTPアプリパスワード / 秘密鍵 | SMTP 認証パスワード |
| `HUST_POWER_SMTP_FROM` | `no-reply@hustpower.id.vn` | 検証済み送信元アドレス | パスワード再設定メールの `From` ヘッダアドレス |
| `HUST_POWER_SMTP_STARTTLS` | `true` | `true`（`587`番ポート） | `STARTTLS` 暗号化アップグレードを強制 |
| `HUST_POWER_SMTP_TLS` | `false` | `false`（`465` 番暗黙TLS時は `true`） | 接続開始時からの暗黙的TLSソケットを有効化 |
| `HUST_POWER_DOMAIN` | `hustpower.id.vn` | `hustpower.id.vn` | `compose.prod.yaml`・`vps-tls.conf` 向け本番ドメイン |
| `HUST_POWER_PROD_PUBLIC_URL` | `https://hustpower.id.vn` | `https://hustpower.id.vn` | `compose.prod.yaml` 内の本番公開URL上書き |
| `HUST_POWER_PROD_CORS_ALLOWED_ORIGINS` | `https://hustpower.id.vn,https://www.hustpower.id.vn` | `https://hustpower.id.vn,https://www.hustpower.id.vn` | 本番CORS許可オリジン一覧の上書き |
| `AI_SERVICE_PORT` / `AI_SERVICE_DEV_PORT` | `8000` / `8001` | 内部専用（`ports: !reset []`） | `ai-service` / `ai-service-dev` のホストポート |
| `GROQ_MODEL` / `GROQ_MODEL_FALLBACK` | `openai/gpt-oss-120b` / `qwen/qwen3.8-27b` | 同左または `/admin/ai` で変更 | Groq プライマリ／フォールバックモデル |
| `ORCAROUTER_MODEL` / `OPENROUTER_MODEL` (+ `_FALLBACK`) | `deepseek/deepseek-v4-flash-free` (`tencent/hy4-preview-free`) / `nvidia/nemotron-3-ultra-550b-a55b:free` | 同左または `/admin/ai` で変更 | OrcaRouter / OpenRouter プライマリ／フォールバックモデル |
| `ORCAROUTER_API_URL` / `OPENROUTER_API_URL` | `https://api.orcarouter.ai/v1/chat/completions` / `https://openrouter.ai/api/v1/chat/completions` | 同左 | OrcaRouter & OpenRouter チャット補完エンドポイント |
| `GROQ_REASONING_EFFORT_DEFAULT` | `medium` | `low \| medium \| high` | Groq デフォルト推論強度 |
| `GROQ_API_KEY`, `GROQ_API_KEYS`, `OPENROUTER_API_KEY`, `OPENROUTER_API_KEYS`, `ORCAROUTER_API_KEY`, `ORCAROUTER_API_KEYS` | *( `.env.example` では空)* | `.env` 内の実APIキー（単一キーまたは `*_API_KEYS` のカンマ区切り一覧） | `compose.yaml` 経由で `ai-service` に明示転送されるマルチプロバイダAPIキー（`env_file` を使わず `SMTP_*`/`*_PASSWORD` 等を隔離） |

### VPS 本番・ランタイム用追加変数（`8` 項目）

| 環境変数 | デフォルト値 | 用途 |
| --- | --- | --- |
| `HUST_POWER_PROD_MAIL_MODE` | `smtp` | `compose.prod.yaml` 内の `HUST_POWER_MAIL_MODE` を制御（`smtp` / `disabled`、`prod` では `sandbox` 禁止） |
| `HUST_POWER_SMTP_CONNECT_TIMEOUT_MS` | `5000` | SMTPソケット接続タイムアウト（ms、上限 `30000`） |
| `HUST_POWER_SMTP_READ_TIMEOUT_MS` | `10000` | SMTPソケット読取タイムアウト（ms、上限 `60000`） |
| `HUST_POWER_TLS_HTTP_PORT` | `80` | `compose.prod.yaml` で `tls-proxy` がバインドするHTTPポート |
| `HUST_POWER_TLS_HTTPS_PORT` | `443` | `compose.prod.yaml` で `tls-proxy` がバインドするHTTPSポート |
| `HUST_POWER_TLS_CERT_DIR` | `./infra/nginx/certs` | `fullchain.pem` と `privkey.pem` を配置するホストディレクトリ（例：`/etc/letsencrypt/live/<domain>`） |
| `HUST_POWER_ACME_WEBROOT` | `./infra/nginx/certbot` | Certbot HTTP-01 更新用 `/.well-known/acme-challenge/` 公開ディレクトリ |
| `HUST_POWER_REGISTRATION_ENABLED` | `true` | `POST /api/v1/auth/register` およびログイン画面のクイック登録タブを制御 |

---

## 3. セキュリティ強化・PostgreSQL 18最適化・JVM コンテナ最適化（`[EXISTS]`）

- **`[EXISTS]` 非root実行 & SCRAM-SHA-256**: `db` は `--auth-host=scram-sha-256 --auth-local=scram-sha-256` とコンテナ最適化済み PostgreSQL 18 フラグ（`shared_buffers=256MB`、`effective_cache_size=768MB`、`work_mem=16MB`、`maintenance_work_mem=128MB`、`max_connections=100`、`idle_in_transaction_session_timeout=15000`、SSD ボリューム向け `random_page_cost=1.1`）で稼働し、`backend` は `appuser:appgroup`、`frontend` は `nginx` ユーザーで動作します。全サービスに `no-new-privileges:true`、`cap_drop: [ALL]`、`read_only: true` + `tmpfs` マウント、および JSON ログローテーション（`10m x 5`）を適用しています。
- **`[EXISTS]` JVM エルゴノミクス & ビルド時 AppCDS**: `compose.yaml` は `JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75.0 -XX:+UseG1GC"` を設定して人為的なCPU・メモリ帯域制限を避け、`spring.threads.virtual.enabled=true` および `hikari.minimum-idle: 16`（`application.yml` の既定値 `4`）と連携します。`backend/Dockerfile` は `-Djarmode=tools extract` 展開後にビルド時 AppCDS 共有アーカイブ（`-XX:ArchiveClassesAtExit=/app/app.jsa`、`chmod a+r`）を生成し、`ENTRYPOINT` で `-XX:SharedArchiveFile=/app/app.jsa` を読み込むため `read_only: true` および非root `uid=100` と完全に両立します。
- **`[EXISTS]` Nginx ハードニング & Docker ビルドコンテキスト（`frontend/Dockerfile`、`.dockerignore`、`frontend/nginx.conf`、`frontend/nginx.security-headers.conf`、`infra/nginx/vps-tls.conf`）**:
  - `frontend` はリポジトリルートコンテキスト（`context: .`、`dockerfile: frontend/Dockerfile`、ルート `.dockerignore` により `Server/`・`.env*`・`backend/`・`ai-service/`・`e2e/`・`node_modules/` を除外し `package.json`・`package-lock.json`・`packages/`・`frontend/` に限定）からビルドし、`tsc --noEmit`・`eslint --max-warnings=0`・`vite build` に先立って `@hust-power/qr-encoder` と `@hust-power/qr-decoder` をビルドします。`--profile dev` の `frontend-dev` もルート `package.json`・`package-lock.json`・`./packages`・`./frontend` と分離した匿名 `node_modules` ボリュームをマウントし、QRパッケージをビルド後に Vite HMR を起動します。
  - `server_tokens off;`、非root用 `/tmp/*_temp` バッファパス、TLS 上の `http2 on;`、`upstream backend_pool`（`keepalive 32`）+ HTTP/1.1 `Connection ""`（`/api/v1/ai/` には `resolver 127.0.0.11 valid=10s ipv6=off;` + 動的 `$ai_service_upstream` を維持）、および JS・CSS・JSON・`application/problem+json`・SVG に対する `gzip on`。
  - `/assets/*` への `Cache-Control: public, max-age=31536000, immutable`、`/index.html` と SPA ルートへの `Cache-Control: no-cache`。
  - `client_max_body_size 4m`（`<= 2MB` アバターアップロード対応）、`(%5c|\\\\|%00)` 正規表現遮断（`400`）、リバースプロキシ転送（`X-Forwarded-For $remote_addr`・`X-Forwarded-Proto`）、`proxy_hide_header` による重複防止、および OWASP ヘッダ（`X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy`、`Permissions-Policy: camera=(self), microphone=(), geolocation=()`、`img-src 'self' data: blob: https://res.cloudinary.com` を含む `Content-Security-Policy`）。

---

## 4. ワンコマンド起動およびスモーク確認

```bash
cp .env.example .env
docker compose config
docker compose up -d --build --wait
```

`docker compose up -d --build --wait` により2フォルダ偶数/奇数方式の Flyway マイグレーション（`schema/V1`..`schema/V19` + `seed/V2`..`seed/V18`、`prod` プロファイル時は `prod/V8` も適用：全 `21` テーブル（`email_verification_tokens` を含み、さらに `schema/V19` でレガシー外部ログイン保留テーブルと関連カラムを削除して `chk_app_users_auth_provider` を `'LOCAL'` のみに限定）・`idx_desk_reports_open_expires` および `idx_email_verification_tokens_user_active` を含む明示 `28+` インデックス・`5` つの時系列 `CHECK` 制約・`email_verified` 列・`ai_config.guest_chat_enabled = FALSE`、`seed/V2__seed_initial_data.sql` + `seed/V6` + `seed/V10` + `seed/V14` + `seed/V18`：`14` 棟のHUST建物（対応棟 `4`）、**`17` 教室**、`5` シフト、**`287` 座席**、**`288` コンセント口**、`1` 件のアクティブな座席セッション、`5` か所の100W貸出カウンター（`TQB-T4 = 0/10`）、**`46` バッテリー**、**`5` 名の窓口スタッフ + `counter_staff`**、**`6` 名の学生**、`!BOOTSTRAP_PENDING!` 設定済み `admin_hust`、`3` 件の予約、`4` 件のサンプル貸出、`V10` により `60` 分 `expires_at` が補完された `4` 件の `desk_reports`、`V11` による `120` 分の `lending_settings` 既定値、および `V18` による旧外部認証専用アカウント整理）が自動適用されます。

### 起動後スモークチェック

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

期待される確認結果：

- `docker compose ps` で `db`・`backend`・`ai-service`・`frontend` のすべてが `healthy` であること。
- 3コンテナすべての `id` コマンドで非root（`uid != 0`）が確認できること。
- `/api/v1/ai/health`（`8000` および `3000` 経由）がステータス専用の `{ "status": "UP", "service": "ai-service", "timestamp": "..." }` を返すこと（プロバイダ名・モデル・キー数は非公開）。
- `localhost:3000` 経由の `/api/v1/topology/buildings` が `ETag`、`gzip`（`Accept-Encoding: gzip` 指定時）、および Nginx OWASP セキュリティヘッダを返すこと。
- `/api/v1/counters` が5つのカウンター（`D9-T1`・`TC-T1`・`D4-T1`・`TQB-T3`・`TQB-T4`）を返すこと。
- `http://localhost:3000/` と `http://127.0.0.1:3000/` が `Permissions-Policy: camera=(self), microphone=(), geolocation=()` を返すこと。

### 新規インストール後にデモアカウント・AI機能を有効化する手順

1. `.env` に `HUST_POWER_DEMO_SEED_AUTH_ENABLED=true`、`HUST_POWER_STUDENT_PASSWORD`・`HUST_POWER_STAFF_PASSWORD`・`HUST_POWER_ADMIN_PASSWORD`、および共通の `HUST_POWER_AUTH_SECRET`（`>= 32` 文字、`/admin/ai` と認証済みAIチャットに必須）を設定します。
2. すでに `.env.example` の初期値のまま一度起動していた場合（シードアカウントが自動ロックされている状態）は、`docker compose up -d --force-recreate` を実行して `backend` と `ai-service` に新しい `.env` を読み込ませ、ブートストラップ無効化されたデモアカウントを再有効化します（管理者が手動無効化したアカウントは無効のまま維持されます）。

---

## 5. クライアント向けライブデモ進行スクリプト & E2Eテスト（`[EXISTS]` Round 4–6）

### シード済みローカルアカウント（`seed/V2__seed_initial_data.sql`）

| ロール | ユーザー名 | パスワードソース（`.env`） | スコープおよび初期ルート |
| --- | --- | --- | --- |
| **学生**（`STUDENT`） | `20235768`, `20225678`, `20219999`, `20235769`, `20215432`, `20245123` | `HUST_POWER_STUDENT_PASSWORD`（`HUST_POWER_DEMO_SEED_AUTH_ENABLED=true` が必要） | `/map`・`/lending`（`/login` のメール認証付きクイック登録で新規作成も可能） |
| **窓口スタッフ**（`STAFF`） | `staff_d9`（`D9-T1`）, `staff_tc`（`TC-T1`）, `staff_d4`（`D4-T1`）, `staff_tqb3`（`TQB-T3`）, `staff_tqb4`（`TQB-T4`）, `counter_staff`（`D9-T1`） | `HUST_POWER_STAFF_PASSWORD` | `/staff`・`/staff/terminal` |
| **システム管理者**（`ADMIN`） | `admin_hust` | `HUST_POWER_ADMIN_PASSWORD`（`prod` では必須） | `/admin/overview`・`/admin/buildings`・`/admin/users`・`/admin/reports`・`/admin/ai` + 全ロール横断アクセス |

ブラウザで `http://localhost:3000` または `http://127.0.0.1:3000`（既定で `/map` の公開読み取り専用画面が開き、`AiRobotTrigger` と `AiAssistantDrawer` は `/map`・`/lending`・`/staff`・`/admin` へログイン後にのみ表示されます）を開き、以下の手順で一連の体験を実演します：

### パート A — 本番準拠認証（`/login`）・メール認証（`/verify-email`）・パスワード再設定（`/forgot-password`）・3階層＋フロアフォーカス デュアル2D/3Dマップ

1. **中央単一カード・メール認証付き登録・パスワード再設定（`/login`, `/verify-email`, `/forgot-password`）**: クリーンな本番カード（`HustPowerLogo`・学生向けプレースホルダー）を確認し、`[ログイン | クイック登録]` タブを切替（`^20[1-3][0-9]{5}$`、`@sis.hust.edu.vn`、および `+tag` 除去後のメールローカル部に学籍番号下6桁を含むことを検証）。登録後に均一な `201` `pendingVerification` 応答から `/verify-email` で認証し、「**パスワードをお忘れですか？**」から `/forgot-password` へ遷移（認証済み学生で再設定コード発行 -> ローカル `sandboxPreviewCode` 取得 -> 新パスワード設定 -> 旧セッション失効確認および再ログイン成功）を実行します。
2. **ミニマルヘッダーとデュアル `'3d'` / `'2d'` 空間ステージ**: コンパクトな **言語ドロップダウン**（`VI`/`EN`/`JA`）、**テーマアイコンスイッチ**（`role="switch"`）、統合 **アカウント/ユーティリティメニュー**（`HealthBadge` は `down` 時のみ上部に表示）を確認し、**17教室**を擁する4対応棟（`D9`・`TC`・`D4`・`TQB`）と周辺10棟を **3D Campus** / **2D Blueprint** で切り替えます。
3. **周辺棟ガード誘導**: `C7` または `C1` をクリックして建築情報カードを表示し、**1タップジャンプ** で `D9` へ遷移します（`searchQuery` がクリアされることを確認）。
4. **3言語切替・テーマ・4チャネル色覚バリアフリー凡例**: 言語ドロップダウンで `vi` -> `en` -> `ja`、アイコンスイッチでライト <-> ダークを切り替え、アカウントメニューから **4チャネル凡例** および **3ステップ簡単ガイド** を開きます。
5. **3階層＋フロアフォーカスドリルダウン（`キャンパス -> 建物 -> フロアフォーカス -> 教室`）・対話型カウンター＆教室2D/3Dブループリント**: `/map` -> `/map/D9`（第2階層フロア選択） -> `/map/D9/floor/4`（第2階層フロアフォーカスサブ状態 `FloorBlueprint2D` / `FloorPlanWorld3D` で廊下向き扉と貸出カウンターを配置） -> `/map/D9/D9-401` または `/map/TQB/TQB-501`（第3階層教室設計図）へ進み（または第2階層・フロアフォーカス内の貸出カウンターをクリックして `/lending` へ選択状態で遷移）、`onlyAvailable` と `minFreePorts >= 2` で絞り込み、**チェックイン**、折りたたみ式 `DeskInspectorDrawer` 現場報告フォーム、1タップ **「Rời chỗ」（離席する）** を実演します。

### パート B — 学生側 100W 5分間クイック予約＆最寄りカウンター案内（`/lending`）

1. **在庫切れフォールバック**: `TQB-T4`（`0/10`）を選択し、`409 Conflict` とともに **最寄り在庫カウンター提案**（`TQB-T4` -> `TQB-T3`）が表示されることを確認します。
2. **5分間クイック予約**: `D9-T1` を選択し、バッテリー残量（初期値空欄 `''`）と **延長コード** を指定して `pickupCode`、QRペイロード、`05:00` カウントダウンを取得します。

### パート C — カウンタースタッフ窓口端末（`/staff/terminal`）& 2時間貸出ライフサイクル

1. 任意の窓口スタッフ（`staff_d9`..`staff_tqb4`）でログインし、単一カウンター選択を備えた `/staff` を開きます。
2. **QRスキャン**（`QrScannerModal`：`getUserMedia` ライブカメラ・画像アップロード読取・HIDウェッジ対応）または `powerlink://hold/<pickupCode>/<studentCode>` / 8桁学籍番号（`20235776` 等のウォークイン貸出含む）で `10秒未満` の **貸出確定（Checkout）** を実行し、学生側で **選択済み `dueAt` カウントダウン**（`30m`–`120m` 既定・最大 `480m`、既定 `120m`）・**5分前リマインダー**・残り `5分` ウィンドウ内（`extensionWindowMinutes`）の **`+30分` 延長** を確認した後、返却／交換セクションでQR/MSSVをスキャン（他カウンター横断検索対応）して **交換（Swap）** および **返却（Return）** を完了します。

### パート D — 管理者コンソール（`/admin/*`）& RBAC ルートガード

1. `admin_hust` でログインし、`/admin/overview`（ライブKPIと5カウンター一覧）を開きます。
2. `/admin/buildings`（`powerLinkEnabled` や多言語名称更新）、`/admin/users`（**ユーザー作成モーダル**と最終管理者保護）、`/admin/reports`（`'OPEN'` 報告のトリアージ）を実演します。
3. RBACガード確認：`STUDENT` で `/staff` または `/admin` を開くと `/403` へ、未知のURLは `/404` へ遷移します。

### ブラックボックス E2E スイート（`39` ファイル・`288` テスト）— `76` 件 `ai-service` pytest（`5` ファイル）

> **恒久ルール：AI無料枠スパム禁止ポリシー**: 自動単体テスト・結合テスト・E2E・負荷試験・自動 `/browser` 監査から本番LLMプロバイダAPIキー（`GROQ_API_KEY*`・`OPENROUTER_API_KEY*`・`ORCAROUTER_API_KEY*`・9Router）へ連続送信・スパムテストを行うことは**厳禁**です。AI関連の自動テストはすべてモック／フェイク（`e2e npm run test:mock`、`ai-service pytest` フェイククライアント）で実行し、実スタックへの負荷試験では `/api/v1/ai/chat` を必ず除外してください（手動スモーク確認もAI設定変更が明示指示された場合のみ各ラウンド最大 `1` 回まで）。

```bash
# モック／オフラインでの AI & E2E 検証（実LLMリクエストゼロ）:
cd ai-service && ruff check . && mypy app && pytest -q
cd ../e2e && npm run typecheck && npm run lint && npm run test:mock

# ライブDockerスタック（http://localhost:3000 & http://localhost:8080、AIチャット負荷除外）向け:
# npm test
```

---

## 6. 本番VPSデプロイ・TLS・バックアップ／リストア手順書

### 6.1 VPS `.env` 準備と本番セキュリティガードレール

1. VPS上で `.env.example` を `.env` にコピーし（`cp .env.example .env`）、権限を `chmod 600 .env` に設定します。
2. `POSTGRES_PASSWORD` および `HUST_POWER_AUTH_SECRET` に強力なCSPRNG文字列（`openssl rand -hex 32`）を設定します（`prod` では `HUST_POWER_AUTH_SECRET` `>= 32` 文字が必須、不足時は `TokenService` が起動拒否）。
3. `HUST_POWER_ADMIN_PASSWORD`（`admin_hust` が `!BOOTSTRAP_PENDING!` のとき `prod` で `StaffBootstrapInitializer` が必須検証）および `HUST_POWER_STAFF_PASSWORD` に強力なパスワードを設定し、`HUST_POWER_DOMAIN=hustpower.id.vn` / `HUST_POWER_PROD_*` を設定します。
4. `.env` に公開HTTPSおよびHUSTメール認証設定を記入します：
   - `SPRING_PROFILES_ACTIVE=prod`
   - `HUST_POWER_PUBLIC_URL=https://<your-domain>`
   - `HUST_POWER_CORS_ALLOWED_ORIGINS=https://<your-domain>`
   - `HUST_POWER_COOKIE_SECURE=true`
   - `HUST_POWER_ALLOWED_EMAIL_DOMAINS=sis.hust.edu.vn`（既定）、`HUST_POWER_EMAIL_VERIFICATION_TTL_HOURS=24`
   - `HUST_POWER_DEMO_SEED_AUTH_ENABLED=false`（`compose.prod.yaml` と `application-prod.yml` でも自動強制）。
   - パスワード再設定用のSMTPメール設定（`HUST_POWER_PROD_MAIL_MODE=smtp` または `disabled`；`prod` では `sandbox` を厳禁・自動拒否）：`HUST_POWER_SMTP_HOST`、`HUST_POWER_SMTP_PORT`（`STARTTLS` 時は `587` + `HUST_POWER_SMTP_STARTTLS=true`、暗黙TLS時は `465` + `HUST_POWER_SMTP_TLS=true`）、`HUST_POWER_SMTP_USERNAME`、`HUST_POWER_SMTP_PASSWORD`、`HUST_POWER_SMTP_FROM`。
   - *（任意：`ProfileModal` のアバターアップロード用）* `.env` に Cloudinary 設定（`CLOUDINARY_CLOUD_NAME`、`CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`、任意の `HUST_POWER_CLOUDINARY_FOLDER`、`backend` 専用で `frontend`/`VITE_*` には非公開）を記入し、必要に応じて `HUST_POWER_MAX_LOAN_DURATION_MINUTES=120`、`HUST_POWER_LOAN_EXTENSION_WINDOW_MINUTES=5`、`HUST_POWER_LOAN_REMINDER_MINUTES=5` を調整します。

### 6.2 TLS証明書・`compose.prod.yaml`・`infra/nginx/vps-tls.conf`

1. `fullchain.pem` と `privkey.pem` を `./infra/nginx/certs/` に配置します（または `HUST_POWER_TLS_CERT_DIR=/etc/letsencrypt/live/<your-domain>` および `HUST_POWER_ACME_WEBROOT=/var/www/certbot` を指定）。
2. `compose.prod.yaml` は `db`・`backend`・`ai-service`・`vision-service`・`frontend` に `ports: !reset []` を適用し（`db` は内部 `expose: ["5432"]` を維持）`0.0.0.0` への直接公開を遮断します。既定では `vision-service` を `profiles: ["vision"]` 配下に置き（`2 vCPU / 2-4 GiB RAM` VPS ではデフォルト無効、`--profile vision` と `HUST_POWER_VISION_ENABLED=true` 指定時のみ起動）、`tls-proxy`（`nginx:1.30.8-alpine3.24`）のみを `80` / `443` で公開します。HTTP->HTTPS `301` リダイレクト、`/healthz`、`/.well-known/acme-challenge/`、TLS `1.2`/`1.3`、HSTS、OWASP `security-headers.conf`、SSE `/api/v1/ai/` ルーティング、および `backend:8080` への `/api/`・`/actuator/health` 直接プロキシを行います。
3. 本番VPSスタックの起動・更新：

   ```bash
   docker compose -f compose.yaml -f compose.prod.yaml up -d --build --wait
   docker compose -f compose.yaml -f compose.prod.yaml ps
   ```

### 6.3 PostgreSQL バックアップ・保持管理・オフサーバー複製・リストア（`scripts/backup-db.sh`・`scripts/restore-db.sh`）

- **SHA-256 チェックサム付き圧縮バックアップ作成（`0600` 権限・自動世代整理）**:

  ```bash
  ./scripts/backup-db.sh
  ```

  `hust-power` の `db` コンテナ上で `umask 077` 下にて `pg_dump -Fc --no-owner --no-privileges` を実行し、`0600` 権限の `./backups/hust_power_<UTC_TIMESTAMP>.dump` と `.dump.sha256` を生成します。`BACKUP_RETENTION_DAYS`（既定 `14` 日）を超過した古いダンプは、最新の `BACKUP_MIN_KEEP`（既定 `7` 世代）を必ず残したうえで自動削除されます。

- **VPS 日次 systemd スケジュール（`hust-power-backup.service`・`hust-power-backup.timer`）**:
  `scripts/deploy/vps-setup.sh` が `hust-power-backup.service`（新規ダンプ作成時から `0600` 権限を保証するため `[Service]` に `UMask=0077` を設定）と `hust-power-backup.timer` を `/etc/systemd/system/` へ配置し、毎日 `02:15:00` に `User=deploy` で `/opt/hust-power/scripts/backup-db.sh` を自動実行します。保持期間による自動削除（`BACKUP_RETENTION_DAYS`・`BACKUP_MIN_KEEP`）は更新済み `scripts/backup-db.sh` の本番デプロイ後に有効になります（`systemctl list-timers hust-power-backup.timer` および `journalctl -u hust-power-backup.service -n 20` で確認可能）。

- **オフサーバー複製およびリストア検証訓練**:
  日次バックアップ完了後、`/opt/hust-power/backups/*.dump*` を暗号化された外部ストレージ（`aws s3 sync` / `rclone sync` によるサーバー側暗号化バケット、または別ホストからの `rsync` / `scp` プル取得）へ複製し、単一VPS障害時にも復旧可能にします。月次で分離された検証用 PostgreSQL コンテナにて `sha256sum -c` + `pg_restore` + `SELECT COUNT(*)` のリストア確認訓練を実施してください。

- **検証済みバックアップの安全なリストア（ローカル開発 / 本番 Compose 両対応）**:

  ```bash
  # ローカル開発スタック:
  ./scripts/restore-db.sh backups/hust_power_<UTC_TIMESTAMP>.dump --yes

  # 本番VPSスタック（tls-proxy 稼働時は自動検出も可）:
  ./scripts/restore-db.sh backups/hust_power_<UTC_TIMESTAMP>.dump --prod --yes
  ```

  `.sha256` を検証し、`backend` と `ai-service` を停止したうえで（`--prod` 時は `--profile dev` を使わず `-f compose.yaml -f compose.prod.yaml` で実行）`pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction` を実行し、停止サービスを再起動します。

### 6.4 ローカル Docker CI ゲートと Pre-Push フック（`compose.ci.yaml`・`scripts/ci/run-ci-docker.*`・`.githooks/pre-push`）

1. **分離された CI Compose スタック（`compose.ci.yaml`、`name: hust-power-ci`）**: ローカルの `hust-power` スタックおよび `hust_power_pgdata` に一切触れず、固定コンテナ群（5つのJSワークスペースすべてに匿名 `node_modules` ボリュームを分離した `ci-node` `node:26.13.1-alpine3.24`、`ci-python` `python:3.12.16-slim-bookworm`（`ai-service`）、`ci-vision` `python:3.12.16-slim-bookworm`（モデル・動画ダウンロード無しの `vision-service` 用 `ruff + mypy + pytest`）、`/var/run/docker.sock` と `hust_power_ci_m2_cache` をマウントした `ci-maven` `maven:3.10.2-eclipse-temurin-25-alpine`、および `ci-docs` `node:26.13.1-alpine3.24`）内で検証スイート全体を実行します。
2. **ワンコマンド ローカル Docker CI**:

   ```bash
   # Linux / macOS / Git Bash:
   ./scripts/ci/run-ci-docker.sh
   ```

   ```powershell
   # Windows PowerShell:
   ./scripts/ci/run-ci-docker.ps1
   ```

   フェイルファスト順で以下を実行します：`.gemini` == `.claude`（`18/18` SHA-256）一致検証および追跡対象シークレット／禁止ファイル検査 -> `packages` + `frontend`（`tsc`・`eslint --max-warnings=0`・`svgo:check`・`test`・`build`） -> `e2e`（`typecheck`・`lint`・`test:mock`） -> `ai-service`（`ruff check .`・`mypy app`・`pytest -q`） -> `vision-service`（`ruff check .`・`mypy app`・`pytest -q` 合成フィクスチャ検証） -> `backend`（Testcontainers `postgres:18.7-alpine3.24` による `mvn -B clean verify`） -> ドキュメント検証（`markdownlint-cli2` >= `0.18.1` + `cspell` `8.17.5`） -> 本番イメージビルド検証（`docker compose -f compose.yaml -f compose.prod.yaml build`） -> `hust-power-ci` クリーンアップ。
3. **実 LLM 呼び出しゼロ・実カメラゼロ**: `compose.ci.yaml`、`scripts/ci/run-ci-docker.*`、`.githooks/pre-push` のいずれも `GROQ_API_KEY*`・`OPENROUTER_API_KEY*`・`ORCAROUTER_API_KEY*`・`.onnx` 重み・`.mp4` 動画を渡さず、すべての AI・Vision・E2E 検証をモック／合成フィクスチャのみで完結させます。
4. **バージョン管理された Pre-Push フック**: クローンごとに1度有効化し、`git push` 前にシークレット検査・`.gemini`/`.claude` 一致確認・ローカル Docker CI を自動実行します：

   ```bash
   git config core.hooksPath .githooks
   ```

5. **ワークスペース別スタンドアロン検証コマンド（ローカル直接実行時）**:

   ```bash
   npm ci && npm run build:packages && npm run typecheck:packages && npm run lint:packages && npm run test:packages
   npm --workspace=frontend exec -- tsc --noEmit && npm run lint --workspace=frontend && npm run svgo:check --workspace=frontend && npm test --workspace=frontend && npm run build --workspace=frontend
   cd backend && mvn -B clean verify
   cd ai-service && ruff check . && mypy app && pytest -q
   cd e2e && npm run typecheck && npm run lint && npm run test:mock
   ```

### 6.5 GitHub Actions CI & CD パイプライン（`.github/workflows/ci.yml`・`.github/workflows/cd.yml`）

1. **CI パイプライン（`.github/workflows/ci.yml`、`CI`）**: `pull_request`（`main`）・`push`（`main`）・`workflow_dispatch` を契機に、`ubuntu-24.04` 上の最小権限（`contents: read`）で `node-packages-frontend`、`e2e-mock`、`ai-service`、`backend`（`mvn -B clean verify` + `~/.m2` キャッシュ）、`hygiene-and-docs`（一致検証・シークレット検査・`markdownlint-cli2`・`cspell`）、`docker-build`（`compose.yaml` + `compose.prod.yaml`）を固定イメージかつ実 LLM キーゼロで実行します。
2. **CD パイプライン — `main` ブランチ限定デプロイ（`.github/workflows/cd.yml`、`CD`）**: CD は **厳格に `main` ブランチのみからデプロイ**します（PR やフィーチャーブランチからは一切デプロイしません）。`workflow_run`（`workflows: ["CI"]`、`types: [completed]`）で `event == 'push'`・`head_branch == 'main'`・`conclusion == 'success'`・`head_repository.full_name == github.repository` を満たす場合、または `github.ref == 'refs/heads/main'` で保護された手動 `workflow_dispatch` のみで起動します。PR 用 `CI` ジョブから本番 SSH 鍵を完全に分離し、検証済み 40 桁 `TARGET_SHA` を VPS デプロイスクリプトへ渡します（VPS 側でも `origin/main` の到達可能性を再検証）。
3. **暗号化リポジトリシークレットと直列制御**: `VPS_HOST`、`VPS_USER`、`VPS_SSH_KEY`、`VPS_SSH_KNOWN_HOSTS` は暗号化リポジトリシークレットとして管理します（非管理者コラボレータの `PUT /environments/production` `403` を回避するため `environment:` は省略）。ジョブは `concurrency: group: deploy-production`（`cancel-in-progress: false`）で直列化し、`StrictHostKeyChecking=yes` で接続して `~/.ssh/deploy_key`（`0600`）を `if: always()` で確実に削除します。

```mermaid
flowchart LR
  Trigger["PR / main へ Push / 手動実行"] --> CI["CI ワークフロー - ubuntu-24.04"]
  subgraph CIGates["コンテナ化 CI ゲート - 実 LLM 呼び出しゼロ"]
    Node["node-packages-frontend - node:26.13.1"]
    E2E["e2e-mock - test:mock"]
    AI["ai-service - ruff + mypy + pytest"]
    BE["backend - mvn clean verify + Testcontainers"]
    Docs["hygiene-and-docs - parity + secrets + md + cspell"]
    Build["docker-build - compose + compose.prod"]
  end
  CI --> CIGates
  CIGates -->|"main 限定: push + success（または refs/heads/main 手動実行）"| Gate["workflow_run main限定ゲート + SHA検証"]
  Gate --> CD["CD ワークフロー - concurrency: deploy-production"]
  Secrets["暗号化シークレット: VPS_HOST, VPS_USER, VPS_SSH_KEY, VPS_SSH_KNOWN_HOSTS"] --> CD
  CD -->|"SSH StrictHostKeyChecking=yes"| VPS["VPS /opt/hust-power deploy.sh --sha SHA"]
```

### 6.6 VPS ブートストラップ・TLS 自動更新・自動デプロイ／ロールバック・Flyway 前進専用方針

1. **べき等 VPS ブートストラップ（`scripts/deploy/vps-setup.sh`）**: Ubuntu 24.04（`x86_64`）上に `unattended-upgrades`、UFW（`default deny incoming`、`22/tcp`・`80/tcp`・`443/tcp` 許可）、`fail2ban`、`4G` `/swapfile`（`vm.swappiness=10`）、公式 Docker Engine + Compose v2（`json-file` `10m x 5` ログローテーション）、`docker` グループ所属の非 root `deploy` ユーザー、`main` のみを追跡（`remote.origin.fetch` を `main` に限定）する `/opt/hust-power` への読み取り専用 HTTPS チェックアウト、`/etc/hust-power/certs/`、`/var/www/certbot`、`chmod 600 /opt/hust-power/.env`、および日次バックアップ `hust-power-backup.timer` を構築します。
2. **Let's Encrypt TLS と自動更新フック**: `hustpower.id.vn`・`www.hustpower.id.vn` の DNS `A` レコードがホストの公開 IPv4 と一致することを確認後、`certbot certonly`（`--webroot -w /var/www/certbot` または `--standalone`）で証明書を発行し、実体ファイルとして `fullchain.pem`（`0644`）と `privkey.pem`（`deploy:deploy` `0640`）を `/etc/hust-power/certs/` へ配置します。`certbot.timer` 連動の `/etc/letsencrypt/renewal-hooks/deploy/hust-power-reload.sh` が証明書を再配置し、`cd /opt/hust-power` のうえで `docker compose -p hust-power -f compose.yaml -f compose.prod.yaml exec -T tls-proxy nginx -s reload || true` を実行します。
3. **アトミックデプロイ・`origin/main` 祖先検証・SHA-256 `tls-proxy` 同期・スモーク検証・イメージ整理・自動ロールバック（`scripts/deploy/deploy.sh`）**: `ssh ... bash -s` 実行に対応するため `DEPLOY_DIR="${DEPLOY_DIR:-/opt/hust-power}"` と `cd "${DEPLOY_DIR}"` を用い、排他ロック `flock`（`/var/lock/hust-power-deploy.lock`）下で動作します。`.env` 秘密値と TLS ファイルを事前検証し、`origin` から `main` を取得後、**`git merge-base --is-ancestor <sha> origin/main` により `origin/main` から到達不可能なコミット SHA を拒否**します。そのうえで `PREV_SHA` 記録とサービス別 `:rollback` タグ付けを行い、`db` 稼働中なら `./scripts/backup-db.sh` を実行してから `TARGET_SHA` をチェックアウトし、`compose.yaml` + `compose.prod.yaml` をビルド・起動（`--wait`）します。続いて `sync_tls_proxy` が単一ファイルマウントされた2つの Nginx 設定（`infra/nginx/vps-tls.conf` <-> `/etc/nginx/conf.d/default.conf` および `frontend/nginx.security-headers.conf` <-> `/etc/nginx/snippets/security-headers.conf`）のローカルとコンテナ内 SHA-256 を比較し、コンテナ不在やハッシュ不一致時（`git checkout --force` 後の古い inode 残留を防止）は `up -d --no-deps --force-recreate --wait tls-proxy` を実行し、一致時のみ `exec -T tls-proxy nginx -s reload` を実行します（`|| true` によるエラー握りつぶしなし）。全5サービスの健全性と HTTPS スモーク（`301` HTTP->HTTPS、`Content-Security-Policy` に `img-src 'self' data: blob: https://res.cloudinary.com` を含む OWASP ヘッダ、稼働中 `tls-proxy` の `location = /api/v1/me/lending/events` ブロック内の `proxy_buffering off;`、`/actuator/health`、`/api/v1/ai/health`、`/api/v1/topology/buildings`、`--simulate-failure` 対応）が成功すれば `:rollback` を残して旧イメージを整理し、失敗時は `PREV_SHA` と `:rollback`（`up -d --no-build --wait` + `sync_tls_proxy`）へ自動ロールバックして復旧・スモーク再確認後に非ゼロ終了します。
4. **Flyway 前進専用（Forward-Only）ロールバック方針**: Flyway マイグレーション（`V1`..`V19` および `prod/V8`）は厳格に前進専用であり、ダウングレードは行いません。通常のアプリロールバックは前方互換な DB 状態を維持し、将来の破壊的 DDL を含むリリースを戻す場合のみ事前に取得したバックアップを復元してから旧アプリを起動します：

   ```bash
   ./scripts/restore-db.sh backups/hust_power_<UTC_TIMESTAMP>.dump --prod --yes
   ```

5. **PR 単位のデプロイ留意事項（PR-Level Deploy Notes）**:
   - `infra/nginx/vps-tls.conf`・`frontend/nginx.security-headers.conf`・`scripts/deploy/deploy.sh` を変更する PR は `scripts/ci/test-backup-restore.sh`（設定変更時の `tls-proxy` 再作成・未変更時の `nginx -s reload`・再作成失敗時のロールバック・CSP `https://res.cloudinary.com` 欠落時の失敗＋ロールバックの4ケース）を通過する必要があります。
   - CD は引き続き `main` ブランチ限定で起動し、`main` へマージ後は `deploy.sh` が単一ファイルマウント設定の差分を検知して自動的に `tls-proxy` を再作成するため、VPS 上の手動作業は不要です。

```mermaid
flowchart TB
  Start["deploy.sh --sha TARGET_SHA"] --> Lock["flock 取得 + cd /opt/hust-power"]
  Lock --> Preflight[".env・TLS証明書・TARGET_SHA & merge-base --is-ancestor origin/main 検証"]
  Preflight --> Tag["PREV_SHA 記録 + :rollback タグ付与"]
  Tag --> DbUp{"db コンテナ稼働中?"}
  DbUp -->|"はい"| Backup["./scripts/backup-db.sh 実行"]
  DbUp -->|"いいえ - 初回"| BuildUp
  Backup --> BuildUp["git checkout TARGET_SHA + compose build + up -d --wait"]
  BuildUp --> SyncTLS["sync_tls_proxy: SHA-256 一致 -> reload / 不一致 -> --force-recreate tls-proxy"]
  SyncTLS --> Smoke["5 コンテナ healthy + HTTPS スモーク + CSP Cloudinary + SSE proxy_buffering off"]
  Smoke --> Green{"すべて正常?"}
  Green -->|"はい"| Prune["不要イメージ整理 - :rollback は保持"]
  Prune --> Done(["デプロイ完了 - exit 0"])
  Green -->|"いいえ"| HasPrev{"PREV_SHA / :rollback 有?"}
  HasPrev -->|"なし - 初回失敗"| FailInit(["診断出力 - exit 1"])
  HasPrev -->|"あり"| Rollback["PREV_SHA 復元 + :rollback を :latest へ + up -d --no-build --wait + sync_tls_proxy"]
  Rollback --> SchemaNote["Flyway 前進専用: 破壊的 DDL 時のみ restore-db.sh を併用"]
  SchemaNote --> VerifyRB["復旧後ヘルス + HTTPS スモーク再検証"]
  VerifyRB --> FailRB(["ロールバック検証完了 - exit 1 で CD 通知"])
```

---

## 7. データ永続化確認・クリーン終了・安全規約

- **再起動時のデータ永続化確認**:

  ```bash
  docker compose down
  docker compose up -d --wait
  ```

  `hust_power_pgdata` 内のデータが保持されていることを確認します。

- **クリーンな後片付け（`hust-power` スコープ限定）**:

  ```bash
  docker compose --profile dev down -v
  docker ps -a --filter "name=hust-power"
  docker volume ls --filter "name=hust_power"
  ```

  両方のフィルタ出力が空であることを確認します。`hust-power` 以外のコンテナ・ボリュームへの影響を避けるため、**`docker system prune` は絶対に実行しないでください**。

- **Windows ホスト `:5432` ポート競合確認とライブコンテナログ**:
  - ホスト側の PostgreSQL や Windows の除外ポート範囲が `:5432` と競合する場合は、ホスト側サービスを停止するか `.env` の `POSTGRES_PORT` を変更し、`netsh interface ipv4 show excludedportrange protocol=tcp` で確認してください。
  - 各サービスのリアルタイムログは `docker compose logs -f db backend ai-service frontend` で追跡できます。

---

**関連仕様**: [技術スタック決定と固定バージョン](../TECH_STACK_DECISIONS.md) | [フロントエンド設計方針](../DESIGN_DIRECTION.md) | [Round 3 調査出典](../research/ROUND3_SOURCES.md)
