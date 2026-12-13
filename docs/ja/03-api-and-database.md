# 03 — API仕様書およびデータベーススキーマ（`docs/ja/03-api-and-database.md`）

**ナビゲーション**: [README](../../README.md) | [01. 製品仕様書](01-product-specification.md) | [02. アーキテクチャ・バックエンド](02-architecture-and-backend.md) | **03. API・データベース設計** | [04. フロントエンド3D・UI設計](04-frontend-3d-and-design.md) | [05. Dockerデモ手順書](05-docker-demo-runbook.md) | [English Baseline](../en/03-api-and-database.md)

---

## 1. API共通規約・標準ヘッダと RFC 9457 エラー仕様

- **ベースパス**: `/api/v1`（後方互換性とDockerヘルスチェックのため Round 1 `[EXISTS]` の `GET /api/health` と `GET /actuator/health` を維持）。
- **Content-Type**: 正常応答は `application/json`、すべてのエラー応答は `application/problem+json`（RFC 9457 `ProblemDetail`）。
- **標準HTTPヘッダ**:
  - `Accept-Language: vi | en | ja`（`ProblemDetail.detail` の言語ヒント用。機械可読 `code` フィールドは常に不変）。
  - 学生認証・`X-Student-Code`: `/api/v1/student/**`（およびエイリアス `/api/v1/desks/**`・`/api/v1/holds/**`・`/api/v1/loans/**`・`/api/v1/students/**`）は RFC 7519 HS256 JWT（`HUST_POWER_SESSION` `HttpOnly` Cookie または `Authorization: Bearer`）による `ROLE_STUDENT` / `ROLE_ADMIN` 認証が必須です（未認証時は `401 Unauthorized` / `UNAUTHORIZED_STAFF`、`ROLE_STAFF` は `403 Forbidden`）。`STUDENT` は認証済み `studentCode` を使用し、`ADMIN` で `X-Student-Code` 未指定時は `ADMIN_PROXY` へフォールバックします（`^(20[1-3][0-9]{5}|[A-Za-z0-9_-]{6,20})$` に違反する不正な `X-Student-Code` を渡した場合は **HTTP `400 Bad Request`** / `code: "VALIDATION_ERROR"` と `violations` を返却）。
  - `HUST_POWER_SESSION` / `HUST_POWER_REFRESH` Cookie & `Authorization: Bearer`: `/api/v1/staff/**` は `ROLE_STAFF` または `ROLE_ADMIN` の `HUST_POWER_SESSION` `HttpOnly` Cookie もしくは `Authorization: Bearer <jwt>` を受け付けます（`hasAnyRole("STAFF", "ADMIN")`；未認証・無効トークンは `401 Unauthorized`、`ROLE_STUDENT` 等の権限不足は `403 Forbidden`）。`HUST_POWER_REFRESH`（`Path=/api/v1/auth`）は `/api/v1/auth/refresh` 用の7日間リフレッシュJWTを保持します。
  - CORS（`SecurityConfig`）: `/api/**` は `HUST_POWER_CORS_ALLOWED_ORIGINS` で指定されたオリジンのみを許可します（`allowCredentials: true`、`ETag`・`Retry-After`・`X-RateLimit-Remaining` を公開）。
  - `ETag` / `If-None-Match`: GET `/api/v1/**` 参照ルートにて `ShallowEtagHeaderFilter` により付与（変更なし時は `304 Not Modified`）。
  - `X-RateLimit-Remaining` & `Retry-After`: Bucket4j トークンバケット制限時に付与（超過時は `429 Too Many Requests`）。

### RFC 9457 `ProblemDetail` スキーマ（`[TARGET]`）

- **バリデーションエラー（`400 Bad Request`、`jakarta.validation`）**: `@Valid` DTO、クエリパラメータ、またはヘッダの制約違反（例：不正な `X-Student-Code`、必須項目の欠落、無効な `extendMinutes`、範囲外の数値など）により発生し、`code: "VALIDATION_ERROR"` と任意の `violations` 配列を返します：

```json
{
  "type": "https://hustpower.id.vn/problems/validation-error",
  "title": "Request validation failed",
  "status": 400,
  "detail": "One or more request fields or headers failed validation.",
  "instance": "/api/v1/loans/12/extend",
  "code": "VALIDATION_ERROR",
  "timestamp": "2026-12-01T08:15:00Z",
  "violations": [
    { "field": "extendMinutes", "message": "must be 30 or 60" }
  ]
}
```

- **ドメイン競合（`409 Conflict`、`suggestedAlternatives` 付き）**:

```json
{
  "type": "https://hustpower.id.vn/problems/out-of-stock",
  "title": "Counter out of 100W power banks",
  "status": 409,
  "detail": "Counter TQB-T4 currently has 0 available 100W power banks.",
  "instance": "/api/v1/holds",
  "code": "OUT_OF_STOCK",
  "timestamp": "2026-12-01T08:15:00Z",
  "suggestedAlternatives": [
    {
      "counterId": 4,
      "counterCode": "TQB-T3",
      "buildingCode": "TQB",
      "floorNumber": 3,
      "availableBatteries": 7,
      "availableExtensionCords": 4
    }
  ]
}
```

**HTTPステータスマッピングと不変の機械可読 `code` 値**:

- **`400 Bad Request`**: `VALIDATION_ERROR`（`@Valid` DTO、パラメータ、および `X-Student-Code` ヘッダ制約違反時の `violations` 配列付き）、`INVALID_HUST_EMAIL_DOMAIN`（登録メールアドレスが許可されたHUST学生用ドメイン外の場合）、`EMAIL_STUDENT_CODE_MISMATCH`（`+tag` 除去後のメールローカル部に `studentCode` 下6桁が含まれない場合）、`EMAIL_VERIFICATION_INVALID`（メール認証トークンが無効・使用済み・期限切れの場合）、`INVALID_RESET_CODE`（無効・期限切れ・または5回失敗でロックされたパスワード再設定コード）、`PASSWORD_REUSE`（現パスワードと同一）、`PASSWORD_TOO_WEAK`（72 UTF-8バイト超過・NIST禁止リスト該当・または `username`/`studentCode` を含む場合）。
- **`401 Unauthorized`**: `INVALID_CREDENTIALS`（ユーザー名／パスワード誤り、または無効化済みアカウント）、`CURRENT_PASSWORD_INVALID`（`/api/v1/auth/change-password` での `currentPassword` 不一致）、`UNAUTHORIZED_STAFF`（セッションCookieまたはBearerトークンの欠落・期限切れ・失効）。
- **`403 Forbidden`**: `EMAIL_NOT_VERIFIED`（`ROLE_STUDENT` アカウントでパスワードは正しいが大学メール未認証の場合）、`FORBIDDEN_STUDENT_SCOPE`（IDORによる学生スコープ不一致、またはロール権限不足：`STUDENT` による `/api/v1/staff/**`・`/api/v1/admin/**` アクセス、`STAFF` による `/api/v1/admin/**` アクセス等）、`FORBIDDEN_COUNTER_SCOPE`（`ROLE_STAFF` が担当 `assignedCounterId` 以外のカウンターへアクセス・操作した場合）、`FORBIDDEN_WALK_IN_DISABLED`（`allowWalkInUnregisteredCheckout` が `false` の状態で未登録学生の直接貸出を行った場合）。
- **`404 Not Found`**: `RESOURCE_NOT_FOUND`（存在しない座席・教室・仮予約・貸出・ユーザー・報告・カウンターID）。
- **`409 Conflict`**: `OUT_OF_STOCK`、`NO_FREE_PORTS`、`ACTIVE_LIMIT_REACHED`、`HOLD_EXPIRED`、`CONFLICT_WRONG_COUNTER`（別カウンター作成の `power_holds` 仮予約を現在カウンターで確定しようとした場合）、`EXTENSION_WINDOW_NOT_OPEN`（返却期限まで `extensionWindowMinutes` 超の段階で延長を要求した場合）、`PASSWORD_SETUP_REQUIRED`（ローカルパスワード未設定アカウントが `/forgot-password` 設定前に `/change-password` を呼んだ場合）、`STUDENT_CODE_CONFLICT` / `UNVERIFIED_CONFLICT`、`DUPLICATE_USER`（`/api/v1/admin/users` 重複時）、`INVALID_STATE_TRANSITION`（最終管理者保護・自己無効化防止を含む）。
- **`413 Payload Too Large`**: `PAYLOAD_TOO_LARGE`（画像ファイル `2MB` またはリクエスト `4MB` 上限超過）。
- **`429 Too Many Requests`**: `RATE_LIMIT_EXCEEDED`（`Retry-After` および `X-RateLimit-Remaining` ヘッダを含む）。
- **`503 Service Unavailable`**: データベースまたはレディネスプローブの障害（`GET /api/health`、`GET /actuator/health`）、`/api/v1/auth/forgot-password` でのSMTP送信失敗時の `MAIL_DELIVERY_FAILED`、`MEDIA_UPLOAD_NOT_CONFIGURED`（Cloudinary 環境変数未設定）、または `MEDIA_UPLOAD_FAILED`（Cloudinary 上流エラー）。

---

## 2. 認証およびヘルスチェック・エンドポイント

### 2.1 ヘルスチェック（`[EXISTS]` Round 1）

- **`GET /api/health`** -> `200 OK` | `503 Service Unavailable`（インフラ互換性のため `"service": "powerlink-backend"` は不変）：

  ```json
  {
    "status": "UP",
    "service": "powerlink-backend",
    "database": { "status": "UP", "engine": "PostgreSQL", "version": "18.7" },
    "timestamp": "2026-12-01T08:00:00Z"
  }
  ```

- **`GET /actuator/health`** -> Spring Boot Actuator ヘルスプローブ（`show-details: never`、`show-components: always`）。

### 2.2 統合JWT認証・HUSTメール認証登録・パスワード再設定・更新（`Round 3`–`Round 24`）

セッションを発行するすべての認証応答は `AuthResponse`（11フィールドの `AuthUserView`（`avatarUrl` 含む）を含む `{ token, expiresAt, user }`）および `Cache-Control: no-store` を返し、`HUST_POWER_SESSION`（`Path=/`、標準TTL `15m`）+ `HUST_POWER_REFRESH`（`Path=/api/v1/auth`、標準TTL `7d`、`SameSite`/`Secure` は `HUST_POWER_COOKIE_*` で制御）の `HttpOnly` Cookieを設定します：

- **`POST /api/v1/auth/login`**:
  - リクエスト: `{ "username": "20235768", "password": "<demo-or-user-password>" }`（`@NotBlank`）
  - レスポンス（`200 OK`）:

    ```json
    {
      "token": "<rfc7519_hs256_jwt>",
      "expiresAt": "2026-12-02T16:15:00Z",
      "user": {
        "id": 2,
        "username": "20235768",
        "role": "ROLE_STUDENT",
        "displayName": "Nguyen Minh Anh",
        "studentCode": "20235768",
        "email": "anh.nm235768@sis.hust.edu.vn",
        "counterId": null,
        "counterCode": null,
        "authProvider": "LOCAL",
        "mustSetPassword": false,
        "avatarUrl": null
      }
    }
    ```

  - エラー応答: `400 VALIDATION_ERROR`、`401 INVALID_CREDENTIALS`（認証状態の列挙防止のためパスワードを先に検証）、`403 EMAIL_NOT_VERIFIED`（正しい資格情報だが学生メール未認証）、`429 RATE_LIMIT_EXCEEDED`。
- **`POST /api/v1/auth/register`**:
  - リクエスト: `{ "username?": "<studentCode と一致必須>", "studentCode": "<^20[1-3][0-9]{5}$>", "displayName": "<2..120>", "email": "<HUST_POWER_ALLOWED_EMAIL_DOMAINS 内の @Email>", "password": "<8..72>" }`。
  - `PasswordPolicyValidator`（脆弱または72 UTF-8バイト超で `400 PASSWORD_TOO_WEAK`）、HUST許可ドメイン（`400 INVALID_HUST_EMAIL_DOMAIN`）、および `StudentCodeEmailMatcher`（`+tag` 除去後のローカル部に学籍番号下6桁を含むことを必須とし不一致は `400 EMAIL_STUDENT_CODE_MISMATCH`）を検証します。
  - **列挙防止・均一 `201` 契約**：BCrypt時間均等化を実行し、新規・未認証アクティブ・認証済みのいずれでも JWT/Cookie を発行せず同一メッセージの **`201 Created`（`Cache-Control: no-store`）** `{ "pendingVerification": true, "studentCode": "20235768", "emailMasked": "an***@sis.hust.edu.vn", "deliveryMode": "sandbox | smtp | disabled", "sandboxPreviewToken": "<non-prod 新規時のみ、競合時は null>", "expiresInHours": 24, "message": "..." }` を返します。新規時は `email_verified = FALSE` の `ROLE_STUDENT`（有効トークンを持たない期限切れ未認証行は `FOR UPDATE ORDER BY id ASC` で上書き）と32バイト `SHA-256` 認証トークン（既定 `24h` TTL）を保存して `{publicUrl}/verify-email?token={rawToken}` を送信し、既存アクティブ/認証済みアカウントと重複する場合は `sandboxPreviewToken: null` で `409 DUPLICATE_USER` を返さず送信先メールアドレス宛てにのみ非同期通知を行います。
- **`POST /api/v1/auth/verify-email`**（メールスキャナのGETプリフェッチ対策としてPOST専用）:
  - リクエスト: `{ "token": "<raw_token>" }`。`PESSIMISTIC_WRITE` で検証し `email_verified = TRUE` へ更新、同ユーザーの他有効トークンを無効化して `200 OK` `{ "verified": true, "message": "..." }` を返します | `400 EMAIL_VERIFICATION_INVALID`。
- **`POST /api/v1/auth/resend-verification`**（公開、`Cache-Control: no-store`、IP + 正規化識別子レート制限）:
  - リクエスト: `{ "identifier": "<studentCode | email>" }`。列挙防止のため常に均一な `200 OK` `{ "accepted": true, "expiresInHours": 24, "deliveryMode": "sandbox | smtp | disabled", "sandboxPreviewToken": "<non-prod sandbox または null>", "message": "..." }` を返します。
- **`GET /api/v1/auth/providers`**:
  - `200 OK` `{ "registrationEnabled": true, "demoQuickLoginEnabled": true, "avatarUploadEnabled": false, "allowedEmailDomains": ["sis.hust.edu.vn"] }`（`Cache-Control: no-store`）を返します。
- **`POST /api/v1/auth/setup-password`**（認証必須・後方互換ガード）：
  - `mustSetPassword` が `false` の場合は `403 FORBIDDEN_STUDENT_SCOPE` を返します（`LOCAL` アカウントは常に `mustSetPassword = false` です）。旧外部OAuth/OIDCエンドポイントは廃止され、`404 RESOURCE_NOT_FOUND`（`application/problem+json`）を返します。
- **`POST /api/v1/auth/forgot-password`**（公開、`Cache-Control: no-store`、`BucketGroup.PASSWORD_RESET` IP単位 `15`/60s）:
  - リクエスト: `{ "identifier": "<username | studentCode | email>" }`（`@NotBlank @Size(max = 254)`、NULバイト拒否）。メール未認証アカウントは静かにスキップし均一応答を維持します。
  - アカウント列挙防止のため常に `200 OK` `{ "accepted": true, "expiresInMinutes": 15, "deliveryMode": "sandbox | smtp | disabled", "sandboxPreviewCode": "<8文字コードまたはnull>", "message": "..." }` を返します。`prod` や `smtp`/`disabled`、`ROLE_STAFF`/`ROLE_ADMIN` 宛て、または未登録/無効/未認証アカウントでは `sandboxPreviewCode` は常に `null` です。エラー：`400 VALIDATION_ERROR`、`429 RATE_LIMIT_EXCEEDED`、`503 MAIL_DELIVERY_FAILED`（SMTP失敗時は発行済みコードを失効）。
- **`POST /api/v1/auth/reset-password`**（公開、`Cache-Control: no-store`、`BucketGroup.PASSWORD_RESET` IP単位 `15`/60s）:
  - リクエスト: `{ "identifier": "<最大254>", "code": "<6..128>", "newPassword": "<8..72、前後空白をトリムしない>" }`。
  - `REQUIRES_NEW` 内でSHA-256ハッシュを定数時間比較（`5` 回失敗でロックし `400 INVALID_RESET_CODE`）。成功時は `BCrypt` 更新・`mustSetPassword=false`・`token_version` 加算・`user_refresh_tokens` およびキャッシュトークンの全失効を実行し、`200 OK` `{ "reset": true, "message": "..." }` を返します。
- **`POST /api/v1/auth/refresh`**:
  - `HUST_POWER_REFRESH` Cookie（または `{ "refreshToken": "..." }`）を読み取り、`user_refresh_tokens` 内でローテーション（リプレイ検知時は `family_id` 全体を失効し `401`）を実行して新しい `200 AuthResponse` とCookieを返します。
- **`POST /api/v1/auth/logout`**:
  - リフレッシュファミリー失効、`app_users.token_version` 増加、Caffeineでのアクセス `jti` 無効化を実行し、`HUST_POWER_SESSION` と `HUST_POWER_REFRESH`（`Max-Age=0`）を削除して `204 No Content`（`Cache-Control: no-store`）を返します。
- **`GET /api/v1/auth/session`**（`permitAll`、`Cache-Control: no-store`、`READ` レート制限バケット）:
  - `HUST_POWER_SESSION` JWT と `HUST_POWER_REFRESH` Cookie を読み取り専用で検証し、未認証ゲストや期限切れセッションCookieに対しても `401` を出さずに `200 OK` `{ "authenticated": true | false, "canRefresh": true | false, "user": AuthUserView | null }` を返します。
- **`GET /api/v1/auth/me`** & **`PATCH /api/v1/auth/me`**:
  - `GET`: JWT Cookieまたは `Authorization: Bearer <jwt>` をライブDBの `app_users`（`enabled`・`role`・`token_version`）と照合し、`200 OK` `{ "user": AuthUserView }`（nullable `avatarUrl` を含み `avatarPublicId` は非公開、`Cache-Control: no-store`）または `401` を返します。
  - `PATCH`: `displayName`（`2..120` 文字トリム済み、ISO制御文字不可）を `findByUsernameForUpdate` 排他ロックで更新し `AUDIT` ログを記録します。`email`・`username`・`studentCode`・`role`・`counterCode`・`authProvider` は厳格に読み取り専用です（`400 VALIDATION_ERROR`）。
- **`POST /api/v1/auth/me/avatar`** & **`DELETE /api/v1/auth/me/avatar`**（`multipart/form-data`、`file <= 2MB`）:
  - `POST`: マジックバイト検証（`JPEG`・`PNG`・静的 `WebP`）と `ImageIO` 解像度検証（`1..4096`）のうえ、`@Transactional` **外**で SHA-1 署名付き Cloudinary `upload` API（`RestClient`）を呼び出し、短いトランザクションで `avatar_url`/`avatar_public_id` を保存して `{ "user": AuthUserView }` を返します（`413 PAYLOAD_TOO_LARGE`、`503 MEDIA_UPLOAD_NOT_CONFIGURED`、`503 MEDIA_UPLOAD_FAILED`）。`DELETE` はトランザクション外で Cloudinary アセットを破棄し DB カラムを消去します。
- **`POST /api/v1/auth/change-password`**:
  - リクエスト：`{ "currentPassword": "...", "newPassword": "<8..72、前後空白を保持>" }`（ローカルパスワード未設定アカウントは `409 PASSWORD_SETUP_REQUIRED`）。`currentPassword` を定数時間検証（`401 CURRENT_PASSWORD_INVALID`）し、再利用（`400 PASSWORD_REUSE`）と脆弱パスワード（`400 PASSWORD_TOO_WEAK`）を拒否、`token_version` 更新と `user_refresh_tokens` 失効のうえで回転済み Cookie 付き `200 AuthResponse` を返します。
- **公開貸出ポリシー＆フロアマップ**:
  - `GET /api/v1/lending/policy` -> `200 { allowedDurationsMinutes: [30, 60, 90, 120], defaultDurationMinutes: 120, maxLoanDurationMinutes: 120, extensionWindowMinutes: 5, loanReminderMinutes: 5 }`（`Cache-Control: no-cache, private` + `ETag`）。
  - `GET /api/v1/rooms/floor-map?buildingCode=&floorNumber=&shiftCode=` -> `200 FloorMapResponse`（指定階全室の `RoomMapDetailResponse[]`、`SpatialStage` 内の階層2フロアフォーカスサブ状態 `FloorPlanWorld3D` / `FloorBlueprint2D` 用、`Cache-Control: no-cache, private` + `ETag`）。
- **後方互換エンドポイント**:
  - `POST /api/v1/auth/staff-login`（`{ "username": "staff_d9", "password": "<env-or-demo-password>" }` -> `200 { token, role: "ROLE_STAFF", counterCode: "D9-T1", expiresAt }`）。（パスワード不要の `POST /api/v1/auth/student-session` は削除されました。）

### 2.3 認証・HUSTメール認証・パスワード再設定シーケンス

```mermaid
sequenceDiagram
  autonumber
  actor User as "ブラウザ利用者"
  participant Auth as "AuthController / PasswordResetController"
  participant Sec as "EmailVerificationService / MailSender"
  participant DB as "PostgreSQL 18.7"
  User->>Auth: "POST /api/v1/auth/register (学籍番号 + @sis.hust.edu.vn)"
  Auth->>Sec: "email_verified=FALSE & SHA-256トークン生成 (TTL 24h)"
  Sec->>DB: "app_users + email_verification_tokens 保存"
  Auth-->>User: "201 pendingVerification (JWT/Cookieなし) + /verify-email送信"
  User->>Auth: "POST /api/v1/auth/verify-email (token)"
  Auth->>DB: "PESSIMISTIC_WRITE で used_at & email_verified=TRUE 更新"
  Auth-->>User: "200 verified=true -> ログイン可能"
  User->>Auth: "POST /api/v1/auth/login (username + password)"
  Auth->>DB: "BCrypt & email_verified=TRUE 検証"
  Auth-->>User: "200 AuthResponse + HttpOnly SESSION & REFRESH"
  User->>Auth: "POST /api/v1/auth/refresh (HUST_POWER_REFRESH)"
  Auth->>DB: "SELECT FOR UPDATE user_refresh_tokens (REQUIRES_NEW)"
  alt "再利用検知 (revoked_at != null)"
    Auth->>DB: "family_id 全体を失効し 401 返却"
  else "有効トークン"
    Auth-->>User: "200 新Access 15m + Refresh 7d 発行"
  end
  User->>Auth: "POST /api/v1/auth/forgot-password -> /reset-password"
  Auth->>DB: "SHA-256 8文字コード保存 (TTL 15m, max_attempts=5)"
  Auth->>Sec: "SMTP STARTTLS/TLS 送信または sandboxPreviewCode"
  Auth->>DB: "token_version 加算・全リフレッシュトークン失効"
```

---

## 3. シフト判定エンドポイント（`[TARGET]` `M2`）

### `GET /api/v1/shifts/current`

注入された `Clock`（`Asia/Ho_Chi_Minh`）から現在のHUSTシフトを判定し、選択可能な5つの標準シフト（`CA_1`・`CA_2`・`CA_3`・`CA_4`・`SELF_STUDY`）とともに `checkInOpen`（`boolean`）および `activeCheckInShiftCode`（`string | null`、チェックイン対象時間帯と `earlyCheckInGraceMinutes` を反映）を返します。レスポンスには `Cache-Control: no-store` が付与されます。

- **アクティブなシフト中の例（例：ICT `08:00`）**:

  ```json
  {
    "currentShift": {
      "id": 1,
      "code": "CA_1",
      "nameVi": "Ca 1 (Tiết 1–3)",
      "nameEn": "Shift 1 (Periods 1–3)",
      "nameJa": "1限シフト（1〜3時限）",
      "startTime": "06:45",
      "endTime": "09:15",
      "active": true,
      "nextShiftCode": "CA_2"
    },
    "allShifts": [
      { "id": 1, "code": "CA_1", "nameVi": "Ca 1 (Tiết 1–3)", "nameEn": "Shift 1 (Periods 1–3)", "nameJa": "1限シフト（1〜3時限）", "startTime": "06:45", "endTime": "09:15", "active": true },
      { "id": 2, "code": "CA_2", "nameVi": "Ca 2 (Tiết 4–6)", "nameEn": "Shift 2 (Periods 4–6)", "nameJa": "2限シフト（4〜6時限）", "startTime": "09:20", "endTime": "11:50", "active": false },
      { "id": 3, "code": "CA_3", "nameVi": "Ca 3 (Tiết 7–9)", "nameEn": "Shift 3 (Periods 7–9)", "nameJa": "3限シフト（7〜9時限）", "startTime": "12:30", "endTime": "15:00", "active": false },
      { "id": 4, "code": "CA_4", "nameVi": "Ca 4 (Tiết 10–12)", "nameEn": "Shift 4 (Periods 10–12)", "nameJa": "4限シフト（10〜12時限）", "startTime": "15:05", "endTime": "17:35", "active": false },
      { "id": 5, "code": "SELF_STUDY", "nameVi": "Giờ tự học", "nameEn": "Self-Study Window", "nameJa": "自習時間帯", "startTime": "17:45", "endTime": "21:30", "active": false }
    ],
    "checkInOpen": true,
    "activeCheckInShiftCode": "CA_1"
  }
  ```

- **`BETWEEN_SHIFTS` 中の例（例：`09:17` 休み時間や `22:00` 夜間）**:
  `currentShift.id` には安定した合成ID（`0`）を返し、`startTime`/`endTime` は現在の切替時間帯、`active` は `false`、`nextShiftCode` は次期シフトを示し、グレース期間外の `checkInOpen` は `false`（開始前グレース期間中は `true` かつ `activeCheckInShiftCode = nextShiftCode`）、`allShifts` は選択可能な5シフトを保持します：

  ```json
  {
    "currentShift": {
      "id": 0,
      "code": "BETWEEN_SHIFTS",
      "nameVi": "Chuyển tiếp giữa ca",
      "nameEn": "Transition Between Shifts",
      "nameJa": "シフト切替中",
      "startTime": "21:30",
      "endTime": "06:45",
      "active": false,
      "nextShiftCode": "CA_1"
    },
    "allShifts": [ "...5 selectable shifts (CA_1, CA_2, CA_3, CA_4, SELF_STUDY)..." ],
    "checkInOpen": false,
    "activeCheckInShiftCode": null
  }
  ```

---

## 4. キャンパストポロジ・コンセントマップAPI（`[TARGET]` `M2`）

### 4.1 `GET /api/v1/topology/buildings` -> `200 BuildingSummary[]`

全 **14棟のHUST建物**（`powerLinkEnabled: true` の `D9`・`TC`・`D4`・`TQB`、および `powerLinkEnabled: false` の `C1`・`C2`・`C7`・`D3`・`D3-5`・`D5`・`D6`・`D7`・`D8`・`B1`）を返却します。各建物には Floor-First ドリルダウン向けの **`floorFunctions`**（検証済み `building_floors` の階別機能ラベル・コード・`verified` フラグを含む `Map<Integer, FloorFunctionSummary>`）が含まれます：

```json
[
  {
    "code": "D9",
    "nameVi": "Giảng đường D9",
    "nameEn": "Lecture Hall D9",
    "nameJa": "D9講義棟",
    "zone": "SOUTHEAST_LECTURE",
    "powerLinkEnabled": true,
    "floors": 5,
    "mapX": -13.3,
    "mapZ": 15.4,
    "footprintW": 11.4,
    "footprintD": 4.2,
    "height": 4.0,
    "silhouetteType": "LECTURE_SLAB_HIGHLIGHT",
    "architecturalCues": "5-story lecture slab paired behind TQB with D7",
    "architecturalCueKeys": ["d9_south_slab", "d9_t1_counter"],
    "totalDesks": 88,
    "availablePortsCount": 34,
    "nearbyCountersCount": 1,
    "floorFunctions": {
      "1": { "floorNumber": 1, "functionCode": "LOBBY_LENDING", "labelEn": "Floor 1 Lobby & Counter D9-T1", "labelJa": "1階ロビー・D9-T1貸出カウンター", "verified": true }
    }
  }
]
```

### 4.2 `GET /api/v1/rooms`

クエリパラメータ：`buildingCode`、`shiftCode`、`onlyAvailable`、`minFreePorts`（`>= 1`）、`outletType`（`TWO_PIN` | `THREE_PIN` | `USB_C`）、`query`（教室コード検索）。不正なフィルタ値（例：`minFreePorts < 1` や未知の `outletType`）を指定した場合は `400 Bad Request`（`VALIDATION_ERROR`、`violations` 付き）を返します。各 `RoomSummary` には `viewOnly`、`sourceRef`、null許容の `capacitySeats`、`totalDesks`、`availableDesks`（`availableDesksCount`）、`freePorts`、`totalPorts`、`outletTypes` が含まれます。

- **`BETWEEN_SHIFTS` 時の自動フォールバック**: `BETWEEN_SHIFTS` 時間帯に `shiftCode` が省略された場合、バックエンドは `nextShiftCode`（夜間は `CA_1`、`09:15–09:20` は `CA_2` 等）の空き状況を解決して返し、夜間デモでも空データを防ぐため `resolvedShiftCode` および `previewNextShift: true` を付与します。
- **フィルタ時の表示専用教室除外（`excludedViewOnlyCount`）**: 空き状況・電源フィルタ（`onlyAvailable=true`・`minFreePorts != null`・`outletType != null`）が有効な場合、SQL述語（`r.view_only = FALSE`）により表示専用教室を自動除外し、0件として混在させません。レスポンスには `excludedViewOnlyCount` を含め、UIに明示バナーを表示します。
- **HUST教室コード正規化・周辺棟ガイダンス**: 大文字・小文字を区別しないインデックス `idx_rooms_upper_code`（`UPPER(code)`）と `RoomCodeNormalizer` により、`D3,5-201` -> `D3-5-201`、`c7-614m` -> `C7-614M`、`B1-hoi-truong` -> `B1-HOI-TRUONG`、`TQB-P301` -> `TQB-301` を正規化します。シード済み表示専用教室に一致した場合はその教室（`viewOnly: true`）とともに `contextualGuidance`（`requestedQuery`・`normalizedCode`・`landmarkBuildingCode`・`landmarkNameVi/En/Ja`・`nearestActiveBuildingCode`・`guidanceVi/En/Ja`・`distanceMeters`・`walkMinutes`）を返却し、未シード教室（例：`C7-E301`）検索時も最寄りの PowerLink 棟への案内を返します。

### 4.3 `GET /api/v1/rooms/{roomCode}/map?shiftCode=` -> `200 RoomMapDetail` | `400 Bad Request` | `404 Not Found`

返却フィールド：

- `room`: `{ code, nameVi, nameEn, nameJa, buildingCode, floorNumber, roomProfile, capacitySeats, layoutWidth, layoutHeight, noiseLevel, hasNearWindow, viewOnly, sourceRef }`
  （`roomProfile`: `LECTURE_TIERED` | `CLASSROOM_COMPACT` | `LIBRARY_STUDY` | `LIBRARY_GROUP` | `OFFICE_LAB` | `AUDITORIUM`；HUST公式定員が未検証の室では `capacitySeats` を `null` とし推測補完しません）
- `desks`: `DeskNode[]`（`viewOnly: true` の表示専用室では `[]`；PowerLink 室では `id`、`deskCode`、`gridX`、`gridY`、`elevationLevel`、`zone`: `WALL_OUTLET` | `WINDOW_OUTLET` | `CENTER_NO_OUTLET`、`hasOutlet`、`status`: `AVAILABLE` | `IN_USE` | `NO_OUTLET` | `MAINTENANCE`、`totalPorts`、`freePorts`、`outletTypes`、`extensionCordRecommended`、`activeHolderMasked`、`lastVerifiedAt`、`ports`: `OutletPort[]`）
- `nearbyAvailableRooms`: `RoomSummary[]`（同階または同棟内の空き電源あり PowerLink 教室）。

### 4.3a `GET /api/v1/rooms/floor-map?buildingCode=&floorNumber=&shiftCode=` -> `200 FloorMapResponse`

`SpatialStage`（`FloorPlanWorld3D` / `FloorBlueprint2D`）の Level 2 階別フォーカス向けに、全14棟（`C1`..`B1`・`D6` 1–4階を含む表示専用棟も対象）の指定階全室をバッチSQL＋Caffeineキャッシュ（`Cache-Control: no-cache, private` + `ETag`）で `{ buildingCode, floorNumber, resolvedShiftCode, previewNextShift, viewOnly, floorMeta, rooms: RoomMapDetailResponse[] }` として返却します。`floorMeta` は `{ floorNumber, functionCode, labelVi, labelEn, labelJa, verified, sourceRef }` を持ち、`60` 検証済み階と `26` 未検証階（`verified: false`）を厳格に区別します。

### 4.4 学生向け座席アクション・利用中セッション（`STUDENT` または `ADMIN`、IDOR保護）

正規の `/api/v1/student/**` ルートおよび互換エイリアス `/api/v1/desks/**`・`/api/v1/students/**` はいずれも `ROLE_STUDENT` または `ROLE_ADMIN` を必須とし（未認証 `401`、`ROLE_STAFF` またはIDOR不一致 `403`）、`@Valid` ペイロード検証（`400 VALIDATION_ERROR`）とレート制限（`429 RATE_LIMIT_EXCEEDED`）を実施します：

- **`POST /api/v1/student/desks/{deskId}/check-in`**（エイリアス `/api/v1/desks/{deskId}/check-in`）-> `201 DeskSessionResponse`（`sessionId`、`deskId`、`deskCode`、`roomCode`、`status: "ACTIVE"`、`checkedInAt`、`autoResetAt`、`endedAt: null`）| `409 Conflict`（`NO_FREE_PORTS` または `ACTIVE_LIMIT_REACHED`）。
- **`POST /api/v1/student/desks/{deskId}/leave`**（エイリアス `/api/v1/desks/{deskId}/leave`）-> `200 DeskSessionResponse`（`status: "LEFT"`、`endedAt` タイムスタンプ付き、1タップ **「Rời chỗ」**（離席する）でポートをアトミックに解放）。
- **`POST /api/v1/student/desks/{deskId}/report`**（エイリアス `/api/v1/desks/{deskId}/report`）-> `200 DeskNode`（現場報告により `lastVerifiedAt` を更新し `desk_reports` へ `'OPEN'` レコードを登録。コンセント無し座席では `status: "NO_OUTLET"`・`freePorts: 0`・`hasOutlet: false` を維持）。
- **`GET /api/v1/student/active-desk`**（および `GET /api/v1/students/{studentCode}/active-desk`）-> `200 DeskSessionResponse` | `204 No Content`。
  **IDOR検証**: `{studentCode}` が認証済み呼び出し元の主体と一致しない場合は `403 Forbidden`（`FORBIDDEN_STUDENT_SCOPE`）を返します。

---

## 5. 100Wモバイルバッテリー・延長コード貸出API（`[TARGET]` `M2`）

### 5.1 公開カウンター在庫参照

- **`GET /api/v1/counters?buildingCode=`** -> `200 CounterSummary[]`:
  `id`、`code`（`D9-T1`・`TC-T1`・`D4-T1`・`TQB-T3`・`TQB-T4`）、`buildingCode`、`floorNumber`、`locationNoteVi`、`locationNoteEn`、`locationNoteJa`、`availableBatteries`、`totalBatteries`、`availableExtensionCords`、`totalExtensionCords`、`spec`（`{ wattage: 100, ports: "2x USB-C PD + 1x USB-A", cablesIncluded, roundPinAdapterAvailable, gaming180wAdvisory }`）、および `availableBatteries == 0` の場合に自動設定される `nearestAvailableCounter` を含みます。

### 5.2 学生の仮予約・延長・状況照会（`STUDENT` または `ADMIN`）

すべての `/api/v1/student/**` 貸出ルートおよび互換エイリアスは `ROLE_STUDENT` または `ROLE_ADMIN` を必須とします：

- **`POST /api/v1/student/holds`**（エイリアス `/api/v1/holds`）（`{ counterId, studentCode?, needExtensionCord, laptopBatteryPercent?, requestedLoanMinutes? }`）
  -> `201 HoldResponse`（`holdId`、`pickupCode`、`qrPayload`（正規形式 `powerlink://hold/<pickupCode>/<studentCode>`、`quietZone >= 4` の ISO/IEC 18004 SVG で描画）、`counterCode`、`status: "HELD"`、`needExtensionCord`、`requestedLoanMinutes`、`heldAt`、`expiresAt` = `+5m`）| `400 VALIDATION_ERROR`（`requestedLoanMinutes` が `30..maxLoanDurationMinutes` 範囲外）| `409 Conflict`（`OUT_OF_STOCK` + `suggestedAlternatives`、または `ACTIVE_LIMIT_REACHED`）。
- **`DELETE /api/v1/student/holds/{holdId}`**（エイリアス `/api/v1/holds/{holdId}?studentCode=`）-> `200 HoldResponse`（`status: "CANCELLED"`、カウンター在庫をアトミックに復元）。
- **`POST /api/v1/student/loans/{loanId}/extend`**（エイリアス `/api/v1/loans/{loanId}/extend`）（`{ studentCode?, extendMinutes: 30 | 60 }`）
  -> `200 LoanResponse`（返却期限まで `<= 5分` のウィンドウ内であり、カウンターに予備バッテリー在庫があり、`extensionCount < maxExtensions` の場合に `dueAt` を延長）| `409 EXTENSION_WINDOW_NOT_OPEN`（残り `5分` 超の場合）。
- **`GET /api/v1/student/lending-status`**（および `GET /api/v1/students/{studentCode}/lending-status`）-> `200 { activeHold: HoldResponse|null, activeLoan: LoanResponse|null, history: LoanResponse[] }`。
  **IDOR検証**: `{studentCode}` が呼び出し元IDと一致しない場合は `403 Forbidden`（`FORBIDDEN_STUDENT_SCOPE`）を返します。

### 5.3 カウンタースタッフ窓口端末（`STAFF` または `ADMIN`）

すべての `/api/v1/staff/**` エンドポイントは `ROLE_STAFF`（`assignedCounterId` に厳格スコープ制限、不一致時は `403 FORBIDDEN_COUNTER_SCOPE`。ただし限定的な他カウンター横断検索および返却／交換を除く）または `ROLE_ADMIN` を必須とし（未認証 `401`、`ROLE_STUDENT` `403`）、`@Valid` DTO検証失敗時は `400`（`VALIDATION_ERROR`）、レート制限超過時は `429`（`RATE_LIMIT_EXCEEDED`）を返します：

- **`GET /api/v1/staff/loans?counterId=&status=&studentCode=`** -> `200 LoanResponse[]`（窓口キュー向けの貸出一覧を取得。`ROLE_STAFF` は担当カウンター分のみ取得可能）。
- **`GET /api/v1/staff/loans/lookup?studentCode=&loanQr=`**（`Cache-Control: no-store`）-> `200 StaffLoanLookupView[]`（`loanId`・`studentCode`・`counterId`・`counterCode`・`batterySerial`・`status`・`checkedOutAt`・`dueAt`・`hasExtensionCord`；`conditionNote` と `RETURNED` 履歴は除外）。`ACTIVE` / `OVERDUE` 貸出のみを対象とする限定的な他カウンター横断検索で、完全一致 `studentCode` または `loanQr`（`powerlink://hold/<PL-...>/<studentCode>`・旧 `powerlink:hold:...`・`PL-...` 予約コード）の**どちらか一方のみ**必須（両方未指定または両方指定時は `400 VALIDATION_ERROR`）。`GET /api/v1/staff/loans` のカウンタースコープ制限を維持したまま他カウンター返却／交換に対応します。
- **`GET /api/v1/staff/holds?counterId=&studentCode=&status=HELD`** -> `200 StaffHoldView[]`（担当カウンターの5分間仮予約キュー一覧を取得）。
- **`GET /api/v1/staff/counters/{counterId}/units`** & **`PATCH /api/v1/staff/counters/{counterId}/units/{unitId}`**（`{ status: "AVAILABLE" | "CHARGING" | "DAMAGED" | "MAINTENANCE", chargePercent?: 0..100 }`）-> バッテリーユニット一覧取得・状態更新を行い、`lending_counters.available_batteries` を `AVAILABLE` 数と厳格同期します。
- **`POST /api/v1/staff/loans/checkout`**（`{ studentCodeOrQr, counterId, holdId?, needExtensionCord?, requestedLoanMinutes? }`）
  -> `201 LoanResponse` (`loanId`, `studentCode`, `counterCode`, `batterySerial`, `batteryChargePercent`, `hasExtensionCord`, `status: "ACTIVE"`, `checkedOutAt`, `dueAt` = `+requestedLoanMinutes`（既定 `120m`）, `extensionCount`, `maxExtensions`) | `400 VALIDATION_ERROR`（未登録の `PL-xxxx` 予約コード。ウォークイン貸出へフォールバックしません）| `403 FORBIDDEN_COUNTER_SCOPE`（担当外カウンター指定）| `403 FORBIDDEN_WALK_IN_DISABLED`（`allowWalkInUnregisteredCheckout=false` 時の未登録ウォークイン）| `409 Conflict`（`CONFLICT_WRONG_COUNTER` / `OUT_OF_STOCK` / `ACTIVE_LIMIT_REACHED` / `HOLD_EXPIRED` / `INVALID_STATE_TRANSITION`）。`LendingService.normalizeCheckoutLookup` は正規 `powerlink://hold/<pickupCode>/<studentCode>`、旧 `POWERLINK:HOLD:<id>:<pickupCode>`、`PL-xxxx` 予約コード、および有効な8桁HUST学籍番号を受け付けます。
- **`POST /api/v1/staff/loans/{loanId}/return`**（`{ counterId, conditionNote?, returnedUnitStatus?, returnedChargePercent? }`）-> `200 LoanResponse`（`status: "RETURNED"`）。`returnedUnitStatus` の既定値は `CHARGING`（`returnedChargePercent=20`、`CHARGING` | `DAMAGED` | `AVAILABLE` 対応）、`AVAILABLE` 指定時のみ貸出可能在庫を復元します。
- **`POST /api/v1/staff/loans/{loanId}/swap`**（`{ counterId, returnedUnitStatus?, returnedChargePercent? }`）-> `200 LoanResponse`（`ORDER BY id ASC` ロック順で消耗済みバッテリーを満充電100W機とアトミック交換し、返却機は既定で `CHARGING` へ遷移）。
- **`POST /api/v1/staff/counters/{counterId}/restock`**（`{ addedBatteries?, addedExtensionCords? }`）-> `200 CounterSummary`（上限は `HUST_POWER_MAX_RESTOCK_DELTA`、既定 `50`）。

### 5.4 100Wバッテリー貸出ステートマシン（`power_holds` & `power_loans`）

```mermaid
stateDiagram-v2
  [*] --> HELD: "POST /api/v1/student/holds (TTL 5m)"
  [*] --> ACTIVE: "窓口直接 POST /api/v1/staff/loans/checkout"
  HELD --> CANCELLED: "DELETE /api/v1/student/holds/{id} (在庫復元)"
  HELD --> EXPIRED: "HoldExpirySweeper 15s SKIP LOCKED (在庫復元)"
  HELD --> CONVERTED: "スタッフ pickupCode 読取 -> 貸出作成"
  CONVERTED --> ACTIVE: "battery_unit LOANED 割当 (dueAt +120m)"
  ACTIVE --> ACTIVE: "POST /loans/{id}/extend +30/+60m または /swap"
  ACTIVE --> OVERDUE: "OverdueLoanSweeper 30s (due_at <= now)"
  ACTIVE --> RETURNED: "POST /api/v1/staff/loans/{id}/return (他カウンター返却可)"
  OVERDUE --> RETURNED: "POST /api/v1/staff/loans/{id}/return (在庫復元)"
```

---

## 6. 管理者コンソールAPI（`/api/v1/admin/**`、`ROLE_ADMIN` 専用）

全8件の `/api/v1/admin/**` エンドポイントは `ROLE_ADMIN` のみを許可し（未認証 `401`、`ROLE_STUDENT`/`ROLE_STAFF` `403`）、常に `Cache-Control: no-store` を付与します：

- **`GET /api/v1/admin/overview`** -> `200 AdminOverviewResponse`（`totalBuildings`・`enabledBuildings`・`currentShiftCode`・`totalDesks`・`desksWithOutlets`・`totalOutletPorts`・`freeOutletPorts`・`maintenanceDesksCount`・`activeDeskSessions`・`activeHolds`・`activeLoans`・`overdueLoans`・`openReportsCount`・`totalBatteries`・`availableBatteries`・`totalExtensionCords`・`availableExtensionCords`・`counters[]`）。
- **`GET /api/v1/admin/buildings`** -> `200 { buildings: AdminBuildingView[] }`。
- **`PATCH /api/v1/admin/buildings/{buildingCode}`**（`{ powerLinkEnabled?, nameVi?, nameEn?, nameJa?, architecturalCues? }`）-> `200 AdminBuildingView`（コミット後にトポロジCaffeineキャッシュ `buildings`・`rooms` を自動破棄）。
- **`GET /api/v1/admin/users`** -> `200 { users: AdminUserView[] }`（`id`・`username`・`role`・`displayName`・`studentCode`・`email`・`counterId`・`counterCode`・`authProvider`・`mustSetPassword`・`enabled`・`createdAt`）。
- **`POST /api/v1/admin/users`**（`{ username, password, role, displayName, studentCode?, counterId?, counterCode?, enabled? }`）-> `201 AdminUserView` | `400 VALIDATION_ERROR` | `409 DUPLICATE_USER`。
- **`PATCH /api/v1/admin/users/{id}`**（`{ password?, role?, displayName?, studentCode?, counterId?, counterCode?, enabled? }`）-> `200 AdminUserView` | `409 INVALID_STATE_TRANSITION`（自己無効化・自己降格・最終アクティブ管理者の無効化／降格を禁止）。
- **`GET /api/v1/admin/reports?status=OPEN|RESOLVED|DISMISSED`** -> `200 { reports: AdminReportView[] }`。
- **`PATCH /api/v1/admin/reports/{id}`**（`{ status: "RESOLVED"|"DISMISSED", deskStatusAction?: "KEEP"|"SET_AVAILABLE"|"SET_MAINTENANCE", resolutionNote? }`）-> `200 AdminReportView`（ロック順 `desks -> desk_sessions -> outlet_ports -> desk_reports` と `NO_OUTLET` 不変条件を保持し、座席状態変更時にキャッシュ破棄）。
- **`GET /api/v1/admin/lending-settings`** & **`PATCH /api/v1/admin/lending-settings`**（`{ allowWalkInUnregisteredCheckout?, maxLoanDurationMinutes?, loanReminderMinutes?, extensionWindowMinutes? }`）-> シングルトン `lending_settings`（`id=1`）と現在の `maxRestockDelta`・時間制約（`60..480` / `1..60` / `1..30`）を参照・更新。

### 6.1 AIマイクロサービス API（`/api/v1/ai/*`、`ai-service` 内部 `8000` / ホスト `8000`）

`/api/*` より優先して Nginx 経由（SSE 用 `proxy_buffering off`）でプロキシされます：

- **`GET /api/v1/ai/health`**（公開）-> `200 { status, service: "ai-service", timestamp }`（ステータスのみ返却し、プロバイダ名・モデル・キー数は非公開）。
- **`POST /api/v1/ai/chat`**（認証済みJWT/Cookie必須 -> `ROLE_STUDENT` | `ROLE_STAFF` | `ROLE_ADMIN`；未認証および不正JWT時は `401 UNAUTHORIZED_STAFF`；`[TARGET]` で `Cache-Control: no-store` および `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'` を返却）-> `{ message, conversationId?, language, stream?, context? }`。JSON（`reply`・`toolsUsed`・`pendingAction`・`stateChanged`・`links`・`usage`）または SSE（`event: meta`・`status`・`delta`・`action`・`done`・`error`）を返却。自動テストおよび `/browser` 監査ではモック／フェイク（`npm run test:mock`・`pytest` フェイク）を使用し、本番LLMへのスパム送信は厳禁です。
- **`GET /api/v1/ai/history?conversationId=`** & **`POST /api/v1/ai/actions/confirm`**（`{ actionId, conversationId? }`）-> 認証済みユーザー専用（未認証 `401 UNAUTHORIZED_STAFF`・IDOR `403`・再実行/期限切れ `409`；`[TARGET]` で `Cache-Control: no-store` を返却）。Zero-Trust トークン転送により `backend` 上で確定処理を実行。
- **`GET/PUT /api/v1/ai/admin/config`**、**`GET /api/v1/ai/admin/router-status`**、**`GET /api/v1/ai/admin/usage?range=24h|7d|30d`** -> `ROLE_ADMIN` 専用（その他は `403`）。

---

## 7. 2フォルダ偶数/奇数 Flyway スキーマ（`schema/V1` + `seed/V2`）・デモアカウント・インデックス

スキーマ定義（DDL）とシードデータ（DML）は `spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed` による2フォルダ偶数/奇数方式へ分離され、`spring.jpa.hibernate.ddl-auto=validate` によって検証されます：

- `backend/src/main/resources/db/migration/schema/V1__init_schema.sql`（奇数バージョン `V1, V3, V5...`、DDL専用）：全 `20` テーブル、外部キー、`CHECK` 制約、明示的 `27` インデックス（部分/一意/`INCLUDE` カバリング）、および `ai_config.guest_chat_enabled BOOLEAN NOT NULL DEFAULT FALSE` を統合定義し、`schema/V3__hardening_constraints.sql` で部分一意インデックス `ux_power_loans_active_battery`（計 `28` インデックス）と `5` つの時系列 `CHECK` 制約（`chk_class_shifts_time_order`・`chk_desk_sessions_time_order`・`chk_power_holds_time_order`・`chk_power_loans_time_order`・`chk_user_refresh_tokens_time_order`）を追加。
- `backend/src/main/resources/db/migration/seed/V2__seed_initial_data.sql`（偶数バージョン `V2, V4, V6...`、DML専用）：初期データ（`14` 棟、`5` `class_shifts`、`17` `rooms`、`287` `desks`（全 `CENTER_NO_OUTLET` に `extension_cord_recommended = TRUE`）、`288` `outlet_ports`、`1` `desk_session`、`5` `lending_counters`（`TQB-T4 = 0/10`）、`46` `battery_units`（`AVAILABLE` 数を保つため `-07` `CHARGING` を使用）、`1` `staff_users` + `13` `app_users`（`!BOOTSTRAP_PENDING!`）、`3` `power_holds`、`4` `power_loans`、`4` `desk_reports`、`ai_config(id=1, guest_chat_enabled=FALSE)`、`rtk_stats(id=1)`）を統合投入。
- 統合後の不変性ルール：すべての適用済みマイグレーション（`V1`–`V19` および `prod/V8`）は厳格に不変です。DDL追加は奇数バージョン（`schema/V5__performance_indexes.sql`、`schema/V7__r13_hardening.sql`、`schema/V9__r14_hardening.sql`、`schema/V11__r19_profile_and_lending_duration.sql`、`schema/V13`・`V15`・`V17`、`'LOCAL'` のみへ限定する `schema/V19`、および `building_floors`・`rooms.view_only`・`rooms.source_ref`・null許容 `rooms.capacity_seats`・拡張 `room_profile` 制約・`idx_rooms_upper_code`・`ai_messages.cards` を追加し計 **`22` テーブル構成**とする Round 27 `schema/V23__r27_building_floors_and_ai_cards.sql`）、シード／バックフィル追加は偶数バージョン（`seed/V6`・`seed/V10`・`seed/V14`・`seed/V18`、および `D6` を4階へ較正し `86` 階データと `183` 表示専用教室を投入する Round 27 `seed/V24__r27_contextual_building_floors.sql`）、本番専用のデモ運用データ削除は `db/migration/prod/V8__clean_prod_demo_operational_data.sql`（`application-prod.yml` のみで有効）として追加します。

### 7.1 主要テーブル・統合ユーザー・トークン・AIテーブル・空間カラム（`schema/V1` + `schema/V23`）

| テーブル | 主要カラムおよびドメイン制約 |
| --- | --- |
| `buildings` | `id`、`code`（UNIQUE）、`name_vi`、`name_en`、`name_ja`、`zone`、**`powerlink_enabled`**、**`map_x`**、**`map_z`**、**`footprint_w`**、**`footprint_d`**、**`floor_count`**、`height`、**`silhouette_type`**、`architectural_cues`。 |
| `building_floors` | `id`、`building_id`（FK）、`floor_number`（`>= 1`）、`function_code`、`label_vi`、`label_en`、`label_ja`、`verified`（`BOOLEAN NOT NULL DEFAULT FALSE`）、`source_ref`、`UNIQUE (building_id, floor_number)`（`schema/V23`）。 |
| `rooms` | `id`、`building_id`（FK）、`code`（UNIQUE + `idx_rooms_upper_code`）、`name_vi`、`name_en`、`name_ja`、`floor_number`、**`room_profile`**（`LECTURE_TIERED` \| `CLASSROOM_COMPACT` \| `LIBRARY_STUDY` \| `LIBRARY_GROUP` \| `OFFICE_LAB` \| `AUDITORIUM`）、`capacity_seats`（未検証時は null 許容）、`layout_width`、`layout_height`、`noise_level`、`has_near_window`、**`view_only`**（`BOOLEAN NOT NULL DEFAULT FALSE`）、**`source_ref`**（`schema/V23`）。 |
| `desks` | `id`、`room_id`（FK）、`desk_code`、`grid_x`、`grid_y`、**`elevation_level`**、`zone`、`has_outlet`、`status`、`total_ports`、`free_ports`、`extension_cord_recommended`、`last_verified_at`、`CHECK (free_ports >= 0 AND free_ports <= total_ports)`。 |
| `outlet_ports` | `id`、`desk_id`（FK）、`port_index`、`outlet_type`（`TWO_PIN` \| `THREE_PIN` \| `USB_C`）、`status`。 |
| `class_shifts` | `id`、`code`（UNIQUE: `CA_1`..`CA_4`, `SELF_STUDY`）、`name_vi`、`name_en`、`name_ja`、`start_time`、`end_time`、`sort_order`。 |
| `desk_sessions` | `id`、`desk_id`（FK）、`student_code`、`shift_id`（FK）、`port_count`、`status`（`ACTIVE` \| `LEFT` \| `AUTO_RESET`）、`checked_in_at`、`auto_reset_at`、`ended_at`。 |
| `desk_reports` | `id`、`desk_id`（FK）、`student_code`、`reported_status`、`note`、`created_at`、およびトリアージ列：`status`（`OPEN` \| `RESOLVED` \| `DISMISSED`）、`resolved_at`、`resolved_by`、`resolution_note`。 |
| `lending_counters` | `id`、`code`（UNIQUE）、`building_id`（FK）、`floor_number`、`location_note_vi/en/ja`、`available_batteries`、`total_batteries`、`available_extension_cords`、`total_extension_cords`、`wattage`、`ports_spec`、`cables_included`、`round_pin_adapter_available`、`gaming_180w_advisory`、`CHECK (available_batteries >= 0 AND available_batteries <= total_batteries)`、`CHECK (available_extension_cords >= 0 AND available_extension_cords <= total_extension_cords)`。 |
| `battery_units` | `id`、`counter_id`（FK）、`serial_code`（UNIQUE）、`charge_percent`、`status`（`AVAILABLE` \| `LOANED` \| `CHARGING` \| `MAINTENANCE` \| `DAMAGED`）。 |
| `power_holds` | `id`、`counter_id`（FK）、`student_code`、`pickup_code`（UNIQUE）、`qr_payload`、`need_extension_cord`、`laptop_battery_percent`、`status`（`HELD` \| `CONVERTED` \| `CANCELLED` \| `EXPIRED`）、`held_at`、`expires_at`。 |
| `power_loans` | `id`、`counter_id`（FK）、`battery_unit_id`（FK）、`hold_id`（nullable FK）、`student_code`、`has_extension_cord`、`status`（`ACTIVE` \| `RETURNED` \| `OVERDUE`）、`checked_out_at`、`due_at`、`returned_at`、`extension_count`、`max_extensions`、`condition_note`。 |
| `app_users` | `id`、`username`（UNIQUE）、`password_hash`（BCryptまたは `!BOOTSTRAP_PENDING!`）、`role`（`ROLE_STUDENT` \| `ROLE_STAFF` \| `ROLE_ADMIN`）、`display_name`、`student_code`（UNIQUE）、`email`（`ux_app_users_email_lower`）、`email_verified`、`email_verified_at`、`auth_provider`（`V19` 以降は `'LOCAL'` のみ）、`must_set_password`（`FALSE`）、`token_version`（`>= 1`）、`avatar_url`、`avatar_public_id`、`assigned_counter_id`（FK）、`enabled`、`created_at`、`updated_at`、`chk_app_users_role_fields`。（互換性のため `staff_users` も保持。） |
| `user_refresh_tokens` | `id`、`user_id`（FK `ON DELETE CASCADE`）、`jti`（UNIQUE）、`family_id`、`token_hash`（SHA-256 hex、UNIQUE）、`issued_at`、`expires_at`、`revoked_at`、`replaced_by_jti`。 |
| `password_reset_tokens` | `id`、`user_id`（FK `ON DELETE CASCADE`）、`token_hash`（SHA-256 hex、UNIQUE）、`created_at`、`expires_at`、`used_at`、`attempts`（`>= 0`）、`max_attempts`（`5`、`CHECK (attempts <= max_attempts)`）、`chk_password_reset_expiry`（`expires_at > created_at`）。 |
| `email_verification_tokens` | `id`、`user_id`（FK `ON DELETE CASCADE`）、`token_hash`（SHA-256 hex、UNIQUE）、`created_at`、`expires_at`、`used_at`、`chk_email_verification_expiry`（`expires_at > created_at`、`schema/V13`）。 |
| `ai_config` & `rtk_stats` | AIランタイム設定のシングルトン表（`id = 1`：`primary_provider IN ('groq','openrouter','orcarouter')`・`groq_model*`・`orcarouter_model*`・`openrouter_model*`・`reasoning_effort`・`temperature`・`max_tokens`・`max_tool_steps`・`guest_chat_enabled`（既定 `FALSE`）・`student_auto_tools_enabled`・`rtk_compression_enabled`・`rate_limit_rpm_*`・`custom_system_notes`）および `rtk_stats` 累計カウンタ。 |
| `ai_conversations`・`ai_messages`・`ai_usage_logs` | ユーザー別会話スレッド（`username`・`user_role`・`language`）、メッセージ履歴（`pending_action` JSONB、`cards` JSONB `DEFAULT '[]'::jsonb` 秘密トークン除外 `V23`、`tools_used`・`state_changed`・`links`）、および9Router利用ログ（`provider`・`model`・`key_slot`・`prompt_tokens`・`completion_tokens`・`total_tokens`・`rtk_chars_saved`・`latency_ms`・`status`・`failover_used`）。 |

> **空間カラム整合性確認**: HUST 3Dに必須の9つの空間カラム（`map_x`・`map_z`・`footprint_w`・`footprint_d`・`floor_count`・`silhouette_type`・`powerlink_enabled`・`room_profile`・`elevation_level`）に加え、Round 27 の `building_floors` と `rooms.view_only` が `DESIGN_DIRECTION.md § 5` と1対1で対応します。

### 7.2 シードデータ・デモアカウント（`seed/V2` + `seed/V24` + `StaffBootstrapInitializer`）

- **14棟・`86` 階情報（`building_floors`）**: Hust Power対応棟4棟（`D9`・`TQB`・`D4`・`TC`）+ 周辺表示専用棟10棟（`C1`・`C2`・`C7`・`D3`・`D3-5`・`D5`・`D6`・`D7`・`D8`・`B1`；`D6` は4階建てへ較正）を `hustCampusLayout.ts` の正確な OSM 座標へ同期。全 `86` 階のうち `60` 階は一次資料検証済みの機能メタデータ（`verified = TRUE`）、`26` 階は未検証フラグ（`verified = FALSE`）を誠実に保持。
- **5シフト**: `CA_1`、`CA_2`、`CA_3`、`CA_4`、`SELF_STUDY`。
- **合計 `310` 教室（PowerLink `127` 室 + 表示専用 `183` 室）・基準 `287` 座席**: `WALL_OUTLET`・`WINDOW_OUTLET`・`CENTER_NO_OUTLET`（`extension_cord_recommended = TRUE`）・`MAINTENANCE` コンセント、`1` 件のアクティブな `desk_session`、全6種の `roomProfile` を網羅。`seed/V24` では検証済み出典に基づく `183` の表示専用室（`C1`: `32`、`C2`: `5`、`C7`: `6`、`D3`: `14`、`D3-5`: `8`、`D5`: `18`、`D6`: `20`、`D7`: `26`、`D8`: `32`、`B1`: `22`）を追加し、`view_only = TRUE`・座席 `0`・未検証定員は `capacity_seats = NULL`（`57` 室が `NULL`、`C7-E301` 等の未検証コードは除外）。
- **5貸出カウンター・`46` バッテリー**: `D9-T1`・`TC-T1`・`D4-T1`・`TQB-T3`・`TQB-T4`（在庫切れフォールバックテスト用に `TQB-T4 = 0/10`）、`3` 件の `power_holds`、`4` 件の `power_loans`（`20235768`/`20225678` の `RETURNED` 履歴、`20215432` の `ACTIVE` 貸出、`20245123` の `OVERDUE` 貸出は `AVAILABLE` 数を維持するため `-07` `CHARGING` ユニットを使用）、および `4` 件の `desk_reports`（`2` `'OPEN'`・`1` `'RESOLVED'`・`1` `'DISMISSED'`）。
- **シード済みデモアカウント（`HUST_POWER_DEMO_SEED_AUTH_ENABLED=false` の `prod` 環境では無効化）**:
  - `seed/V2` は全 `13` シードアカウント（`staff_*`・`counter_staff`・学生・`admin_hust`）を `password_hash = '!BOOTSTRAP_PENDING!'` として初期化し、SQL内に弱い固定BCryptハッシュを残しません。
  - 学生（`6` 名）：`20235768`・`20225678`・`20219999`・`20235769`・`20215432`・`20245123`（`ROLE_STUDENT`、`HUST_POWER_DEMO_SEED_AUTH_ENABLED=true` 時に `HUST_POWER_STUDENT_PASSWORD` から投入；未設定時は `!BOOTSTRAP_PENDING!` でロック）
  - 窓口スタッフ（`5` カウンター）：`staff_d9`（`D9-T1`）・`staff_tc`（`TC-T1`）・`staff_d4`（`D4-T1`）・`staff_tqb3`（`TQB-T3`）・`staff_tqb4`（`TQB-T4`）および `counter_staff`（`D9-T1`）（`HUST_POWER_STAFF_PASSWORD` から投入；未設定時は `!BOOTSTRAP_PENDING!` でロック）
  - システム管理者：`admin_hust`（`ROLE_ADMIN`、`HUST_POWER_ADMIN_PASSWORD` から投入、待機時は `prod` で必須）

### 7.3 インデックス設計（明示的 `28` インデックス）および並行性保証

- **部分一意インデックス（不正利用防止・本人確認）**:
  - `ux_desk_sessions_active_student` on `desk_sessions(student_code) WHERE status = 'ACTIVE'`
  - `ux_power_holds_active_student` on `power_holds(student_code) WHERE status = 'HELD'`
  - `ux_power_loans_active_student` on `power_loans(student_code) WHERE status IN ('ACTIVE', 'OVERDUE')`
  - `ux_power_loans_active_battery` on `power_loans(battery_unit_id) WHERE status IN ('ACTIVE', 'OVERDUE')`（`schema/V3`）
  - `ux_app_users_email_lower` on `app_users(LOWER(email)) WHERE email IS NOT NULL`
- **部分・カバリングインデックス（`schema/V1` + `V3` + `V13` + `V19`）**:
  - `idx_app_users_active_login` on `app_users(username) INCLUDE (password_hash, role, display_name, student_code, assigned_counter_id) WHERE enabled = TRUE`
  - `idx_app_users_role_id` on `app_users(role, id ASC)` & `idx_app_users_unverified_created` on `app_users(created_at ASC, id ASC) WHERE email_verified = FALSE`（`V13`）
  - `idx_user_refresh_tokens_user_active`（`user_id, expires_at DESC WHERE revoked_at IS NULL`）& `idx_user_refresh_tokens_family`（`family_id WHERE revoked_at IS NULL`）
  - `idx_password_reset_tokens_user_active`（`user_id, expires_at DESC WHERE used_at IS NULL`）& `idx_password_reset_tokens_expires_active`（`expires_at ASC WHERE used_at IS NULL`）
  - `idx_email_verification_tokens_user_active`（`user_id, expires_at DESC WHERE used_at IS NULL`）& `idx_email_verification_tokens_expires_active`（`expires_at ASC WHERE used_at IS NULL`、`V13`）
  - `idx_desk_reports_status_created` on `desk_reports(status, created_at DESC, id DESC)`
  - `idx_power_holds_expiry`（`status = 'HELD'`）、`idx_desk_sessions_autoreset`（`status = 'ACTIVE'`）、`idx_power_loans_due`（`status = 'ACTIVE'`）
  - `idx_rooms_building_cover`、`idx_desks_room_cover`、`idx_counters_building_cover`（Index-Only Scan 用 `INCLUDE` カバリングインデックス）
  - `idx_ai_conversations_user_updated`（`INCLUDE`）、`idx_ai_messages_conv_created`、`idx_ai_usage_logs_created_cover`（`INCLUDE`）、`idx_ai_usage_logs_role_created`、`idx_ai_usage_logs_provider_model_created`
- **Round 11 & Round 27 パフォーマンスインデックス（`schema/V5`・`schema/V23`）**:
  - `idx_outlet_ports_desk_cover` on `outlet_ports (desk_id, port_index) INCLUDE (outlet_type, status, id)`
  - `idx_power_loans_active_counter_checkout` on `power_loans (counter_id, checked_out_at DESC, id DESC) WHERE status IN ('ACTIVE', 'OVERDUE')`
  - `idx_power_holds_active_qr_lower` on `power_holds (LOWER(qr_payload)) WHERE status = 'HELD'`
  - `idx_building_floors_building_floor` on `building_floors (building_id, floor_number) INCLUDE (function_code, label_vi, label_en, label_ja, verified, source_ref)`（`schema/V23`）
  - `idx_rooms_upper_code` on `rooms (UPPER(code))`（`schema/V23`、`C7-614M`・`D3-5-101`・`B1-HOI-TRUONG` の大文字・小文字無視検索で `Index Scan` を検証済み）
- **検証結果**: ホットクエリ（`building_floors` 結合・`UPPER(code)` 検索）およびスイーパー述語は実PostgreSQL `18.7` で `EXPLAIN (ANALYZE, BUFFERS)` により検証済みです。

### 7.4 全22テーブル データベースER図（`schema/V1` + `V13` + `V19` + `V23`）

```mermaid
erDiagram
  buildings ||--o{ building_floors : "describes"
  buildings ||--o{ rooms : "contains"
  buildings ||--o{ lending_counters : "hosts"
  rooms ||--o{ desks : "contains"
  desks ||--o{ outlet_ports : "provides"
  desks ||--o{ desk_sessions : "tracks"
  class_shifts ||--o{ desk_sessions : "schedules"
  desks ||--o{ desk_reports : "receives"
  lending_counters ||--o{ battery_units : "stocks"
  lending_counters ||--o{ power_holds : "reserves"
  lending_counters ||--o{ power_loans : "issues"
  battery_units ||--o{ power_loans : "assigned_to"
  power_holds |o--o| power_loans : "converts_to"
  lending_counters |o--o{ staff_users : "legacy_staff"
  lending_counters |o--o{ app_users : "assigned_counter"
  app_users ||--o{ user_refresh_tokens : "rotates"
  app_users ||--o{ password_reset_tokens : "resets"
  app_users ||--o{ email_verification_tokens : "verifies_email"
  app_users |o--o{ ai_conversations : "owns"
  ai_conversations ||--o{ ai_messages : "stores"
  ai_conversations |o--o{ ai_usage_logs : "logs"
  app_users |o--o{ ai_usage_logs : "attributes"

  buildings {
    bigint id PK
    varchar code UK
    boolean powerlink_enabled
    integer floor_count
  }
  building_floors {
    bigint id PK
    bigint building_id FK
    integer floor_number
    boolean verified
  }
  rooms {
    bigint id PK
    bigint building_id FK
    varchar code UK
    varchar room_profile
    boolean view_only
  }
  desks {
    bigint id PK
    bigint room_id FK
    varchar desk_code
    varchar zone
    varchar status
    integer free_ports
  }
  outlet_ports {
    bigint id PK
    bigint desk_id FK
    integer port_index
    varchar outlet_type
    varchar status
  }
  class_shifts {
    bigint id PK
    varchar code UK
    time start_time
    time end_time
  }
  desk_sessions {
    bigint id PK
    bigint desk_id FK
    bigint shift_id FK
    varchar student_code
    varchar status
  }
  desk_reports {
    bigint id PK
    bigint desk_id FK
    varchar reported_status
    varchar status
  }
  lending_counters {
    bigint id PK
    bigint building_id FK
    varchar code UK
    integer available_batteries
    integer available_extension_cords
  }
  battery_units {
    bigint id PK
    bigint counter_id FK
    varchar serial_code UK
    integer charge_percent
    varchar status
  }
  power_holds {
    bigint id PK
    bigint counter_id FK
    varchar pickup_code UK
    varchar student_code
    varchar status
  }
  power_loans {
    bigint id PK
    bigint counter_id FK
    bigint battery_unit_id FK
    bigint hold_id FK
    varchar student_code
    varchar status
  }
  staff_users {
    bigint id PK
    bigint counter_id FK
    varchar username UK
    varchar role
  }
  app_users {
    bigint id PK
    bigint assigned_counter_id FK
    varchar username UK
    varchar role
    integer token_version
  }
  user_refresh_tokens {
    bigint id PK
    bigint user_id FK
    varchar jti UK
    varchar family_id
  }
  password_reset_tokens {
    bigint id PK
    bigint user_id FK
    varchar token_hash UK
    integer attempts
  }
  email_verification_tokens {
    bigint id PK
    bigint user_id FK
    varchar token_hash UK
    timestamptz expires_at
  }
  ai_config {
    integer id PK
    varchar primary_provider
    boolean guest_chat_enabled
    boolean rtk_compression_enabled
  }
  rtk_stats {
    integer id PK
    bigint total_chars_saved
    bigint total_compressions
  }
  ai_conversations {
    uuid id PK
    bigint user_id FK
    varchar username
    varchar user_role
  }
  ai_messages {
    bigint id PK
    uuid conversation_id FK
    varchar role
    jsonb pending_action
    jsonb cards
  }
  ai_usage_logs {
    bigint id PK
    uuid conversation_id FK
    bigint user_id FK
    varchar provider
    varchar status
  }
  room_cameras {
    bigint id PK
    bigint room_id FK
    varchar camera_code UK
    varchar source_kind
    boolean is_demo
    boolean enabled
  }
  vision_desk_states {
    bigint id PK
    bigint desk_id FK
    bigint camera_id FK
    varchar vision_status
    double confidence
    timestamptz observed_at
  }
  vision_audit_events {
    bigint id PK
    bigint camera_id FK
    varchar actor_username
    varchar action
    timestamptz created_at
  }
```

### 6.2 Vision AI 教室カメラエンドポイント（`Round 28`・クッキー専用）

- **`GET /api/v1/rooms/{roomCode}/camera` -> `200 RoomCameraMetadataResponse`（未認証 `401`）**：`HttpOnly` セッションクッキー `HUST_POWER_SESSION` のみを受け付け、`roomCode`・`cameraCode`・`sourceKind`（`DEMO`）・`isDemo`・`blurEnforced`・`enabled`・`healthStatus`・`loopDurationMs`・`loopEpochAt`・`serverNow`・`privacyNotice`・`disclaimerLabel`（`"Video minh họa"`）・`streamUrl`・`eventsUrl` および `[0..1]` 正規化ポリゴン付き `overlays`（`CAMERA` | `STUDENT` | `ADMIN` | `NONE`）を返します。
- **`GET /api/v1/rooms/{roomCode}/camera/stream` -> `200` / `206 Partial Content`（`video/mp4`）**：クッキー専用の `HTTP Range` プロキシ（`Accept-Ranges: bytes`、`Cache-Control: private, no-store`、URLの `?token=` は無視・拒否）。無効化・Vision停止・ぼかし未保証の非デモ入力時は `503 Service Unavailable`（`VISION_UNAVAILABLE` / `VISION_NON_DEMO_REFUSED`）を返します。
- **`GET /api/v1/rooms/{roomCode}/events`（`text/event-stream`・クッキー専用）**：教室スコープのSSEストリーム（`vision-desk-update`・`camera-status-update`）を `RoomCameraPanel` および `OutletMapWorkspace` へ配信します。
- **`POST /api/v1/admin/cameras/{roomCode}/toggle`（`ROLE_ADMIN`、`STUDENT`/`STAFF` は `403`）**：教室カメラを有効／無効化し（`{ "enabled": boolean }`）、`vision_audit_events` 記録後に `camera-status-update` を配信します。
- **内部取り込み `POST /api/v1/internal/vision/observations`**（`X-Vision-Secret` HMAC）：`D-FINE-N` 推論結果を受領し、`observedAt`/`confidence` を検証後に `vision_desk_states` へ保存し、`MAINTENANCE` > `STUDENT` > `CAMERA` の優先順で実効状態を統合します。
- **マイグレーション `V25` & `V26`**：`schema/V25__r28_vision_cameras_and_desk_state.sql` で3テーブル（`room_cameras`・`vision_desk_states`・`vision_audit_events`）を作成し、`seed/V26__r28_demo_camera_seed.sql` で `D4-201` のデモカメラ `CAM-D4-201`（初期状態 `UNKNOWN`）と初期監査イベントを投入します。

---

**関連仕様**: [フロントエンド設計方針](../DESIGN_DIRECTION.md) | [技術スタック決定と固定バージョン](../TECH_STACK_DECISIONS.md) | [Round 3 調査出典](../research/ROUND3_SOURCES.md)
