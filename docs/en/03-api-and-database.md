# 03 — API Contract & Database Schema (`docs/en/03-api-and-database.md`)

**Navigation**: [README](../../README.md) | [01. Product Spec](01-product-specification.md) | [02. Architecture & Backend](02-architecture-and-backend.md) | **03. API & Database** | [04. Frontend 3D & Design](04-frontend-3d-and-design.md) | [05. Docker & Demo Runbook](05-docker-demo-runbook.md)

---

## 1. General API Conventions, Headers & RFC 9457 Error Contract

- **Base Path**: `/api/v1` (preserving Round 1 `[EXISTS]` `GET /api/health` and `GET /actuator/health` for backwards compatibility and Docker healthchecks).
- **Content Types**: `application/json` for success responses; `application/problem+json` (RFC 9457 `ProblemDetail`) for all errors.
- **Standard Headers**:
  - `Accept-Language: vi | en | ja` (optional hint for localized `ProblemDetail.detail`; machine-readable `code` fields remain invariant).
  - Student Authentication & `X-Student-Code`: `/api/v1/student/**` (and aliases `/api/v1/desks/**`, `/api/v1/holds/**`, `/api/v1/loans/**`, `/api/v1/students/**`) require authenticated `ROLE_STUDENT` or `ROLE_ADMIN` via RFC 7519 HS256 JWT (`HUST_POWER_SESSION` `HttpOnly` cookie or `Authorization: Bearer`); unauthenticated requests return `401 Unauthorized` (`UNAUTHORIZED_STAFF`) and `ROLE_STAFF` returns `403 Forbidden`. `STUDENT` uses the authenticated `studentCode`, while `ADMIN` without `X-Student-Code` falls back to `ADMIN_PROXY`; passing a malformed `X-Student-Code` (`^(20[1-3][0-9]{5}|[A-Za-z0-9_-]{6,20})$`) returns **HTTP `400 Bad Request`** (`ProblemDetail` with `code: "VALIDATION_ERROR"` and `violations`).
  - `HUST_POWER_SESSION` / `HUST_POWER_REFRESH` Cookies & `Authorization: Bearer`: `/api/v1/staff/**` accepts `HUST_POWER_SESSION` `HttpOnly` cookie or `Authorization: Bearer <jwt>` with `ROLE_STAFF` or `ROLE_ADMIN` (`hasAnyRole("STAFF", "ADMIN")`; unauthenticated/invalid tokens return `401 Unauthorized`, wrong roles such as `ROLE_STUDENT` return `403 Forbidden`). `HUST_POWER_REFRESH` (`Path=/api/v1/auth`) carries the 7-day refresh JWT used by `/api/v1/auth/refresh`.
  - CORS (`SecurityConfig`): `/api/**` allows explicit origins from `HUST_POWER_CORS_ALLOWED_ORIGINS` (`allowCredentials: true`, exposing `ETag`, `Retry-After`, and `X-RateLimit-Remaining`).
  - `ETag` / `If-None-Match`: emitted on GET `/api/v1/**` read routes via `ShallowEtagHeaderFilter` (returns `304 Not Modified`).
  - `X-RateLimit-Remaining` & `Retry-After`: emitted by Bucket4j token-bucket throttling (`429 Too Many Requests`).

### RFC 9457 `ProblemDetail` Schema (`[TARGET]`)

- **Validation Failure (`400 Bad Request`, `jakarta.validation`)**: Triggered by `@Valid` DTO, query-parameter, or header constraint failures (e.g., malformed `X-Student-Code`, missing fields, invalid `extendMinutes`, or out-of-range numeric bounds), returning `code: "VALIDATION_ERROR"` and an optional `violations` array:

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

- **Domain Conflict (`409 Conflict`, with `suggestedAlternatives`)**:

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

**Status Mapping & Invariant Machine-Readable `code` Values**:

- **`400 Bad Request`**: `VALIDATION_ERROR` (with `violations` array for `@Valid` DTO, parameter, and `X-Student-Code` header constraint failures), `INVALID_HUST_EMAIL_DOMAIN` (registration email outside allow-listed HUST student domains), `EMAIL_STUDENT_CODE_MISMATCH` (email base local part before optional `+tag` does not contain the 6-digit student code suffix), `EMAIL_VERIFICATION_INVALID` (invalid, already used, or expired email verification token), `INVALID_RESET_CODE` (invalid, expired, or 5-attempt-exhausted password reset code), `PASSWORD_REUSE` (new password matches current password), `PASSWORD_TOO_WEAK` (exceeds 72 UTF-8 bytes, NIST blocklist, or contains `username`/`studentCode`).
- **`401 Unauthorized`**: `INVALID_CREDENTIALS` (bad username/password or disabled account), `CURRENT_PASSWORD_INVALID` (wrong `currentPassword` on `/api/v1/auth/change-password`), `UNAUTHORIZED_STAFF` (missing/expired/revoked session cookie or Bearer token).
- **`403 Forbidden`**: `EMAIL_NOT_VERIFIED` (`ROLE_STUDENT` account verified password successfully but has not yet verified its school email), `FORBIDDEN_STUDENT_SCOPE` (IDOR student scope mismatch or insufficient role: e.g., `STUDENT` hitting `/api/v1/staff/**` or `/api/v1/admin/**`, `STAFF` hitting `/api/v1/admin/**`, or `/setup-password` when `mustSetPassword` is `false`), `FORBIDDEN_COUNTER_SCOPE` (`ROLE_STAFF` attempting to access or mutate a counter other than `assignedCounterId`), `FORBIDDEN_WALK_IN_DISABLED` (unregistered student walk-in checkout rejected when `allowWalkInUnregisteredCheckout` is `false`).
- **`404 Not Found`**: `RESOURCE_NOT_FOUND` (unknown desk, room, hold, loan, user, report, counter ID, or retired auth route regardless of `Accept` header).
- **`409 Conflict`**: `OUT_OF_STOCK`, `NO_FREE_PORTS`, `ACTIVE_LIMIT_REACHED`, `HOLD_EXPIRED`, `EXTENSION_WINDOW_NOT_OPEN` (extension attempted with `> extensionWindowMinutes` remaining before `dueAt`), `PASSWORD_SETUP_REQUIRED` (account with `must_set_password = TRUE` attempting `/change-password` before setting a local password via `/setup-password` or `/forgot-password`), `CONFLICT_WRONG_COUNTER` (converting a `power_holds` reservation created at a different counter), `DUPLICATE_USER` (`/api/v1/admin/users` duplicate username/studentCode), `INVALID_STATE_TRANSITION` (including last-admin or self-disable protection).
- **`413 Payload Too Large`**: `PAYLOAD_TOO_LARGE` (multipart upload exceeds `2 MB` file / `4 MB` request limits).
- **`429 Too Many Requests`**: `RATE_LIMIT_EXCEEDED` (includes `Retry-After` and `X-RateLimit-Remaining`).
- **`503 Service Unavailable`**: Database or readiness probe failure (`GET /api/health`, `GET /actuator/health`), `MAIL_DELIVERY_FAILED` when outbound SMTP dispatch fails on `/api/v1/auth/forgot-password`, `MEDIA_UPLOAD_NOT_CONFIGURED` (Cloudinary env vars unconfigured), or `MEDIA_UPLOAD_FAILED` (Cloudinary upstream/network error).

---

## 2. Authentication & Health Endpoints

### 2.1 Health (`[EXISTS]` Round 1)

- **`GET /api/health`** -> `200 OK` | `503 Service Unavailable` (`service: "powerlink-backend"` remains immutable for infrastructure compatibility):

  ```json
  {
    "status": "UP",
    "service": "powerlink-backend",
    "database": { "status": "UP", "engine": "PostgreSQL", "version": "18.7" },
    "timestamp": "2026-12-01T08:00:00Z"
  }
  ```

- **`GET /actuator/health`** -> Spring Boot Actuator health probe (`show-details: never`, `show-components: always`).

### 2.2 Unified JWT Auth, Verified HUST Sign-Up, Password Reset & Refresh (`Round 3`–`Round 24`)

All session-issuing Auth responses return `AuthResponse` (`{ token, expiresAt, user }` with the 11-field `AuthUserView` including `avatarUrl`), set `Cache-Control: no-store`, and emit `HUST_POWER_SESSION` (`Path=/`, default TTL `15m`) + `HUST_POWER_REFRESH` (`Path=/api/v1/auth`, default TTL `7d`) `HttpOnly` cookies (`SameSite` and `Secure` driven by `HUST_POWER_COOKIE_*`):

- **`POST /api/v1/auth/login`**:
  - Request: `{ "username": "20235768", "password": "<demo-or-user-password>" }` (`@NotBlank`)
  - Response (`200 OK`):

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

  - Errors: `400 VALIDATION_ERROR`, `401 INVALID_CREDENTIALS` (checked prior to email verification status to avoid unauthenticated enumeration), `403 EMAIL_NOT_VERIFIED` (valid student credentials with unverified email), `429 RATE_LIMIT_EXCEEDED`.
- **`POST /api/v1/auth/register`**:
  - Request: `{ "username?": "<must match studentCode>", "studentCode": "<^20[1-3][0-9]{5}$>", "displayName": "<2..120>", "email": "<@Email in HUST_POWER_ALLOWED_EMAIL_DOMAINS>", "password": "<8..72>" }`.
  - Validates `PasswordPolicyValidator` (`400 PASSWORD_TOO_WEAK` when weak or >72 UTF-8 bytes), allowed HUST domains (`400 INVALID_HUST_EMAIL_DOMAIN`), and `StudentCodeEmailMatcher` local-part binding (email base local part before optional `+tag` must contain the 6-digit student code suffix -> `400 EMAIL_STUDENT_CODE_MISMATCH`).
  - **Anti-Enumeration Uniform `201` Contract**: Executes BCrypt timing-equalization and returns identical `201 Created` (`Cache-Control: no-store`, WITHOUT JWT or cookies) across new, existing pending-active, and existing verified accounts: `{ "pendingVerification": true, "studentCode": "20235768", "emailMasked": "an***@sis.hust.edu.vn", "deliveryMode": "sandbox | smtp | disabled", "sandboxPreviewToken": "<non-prod new registration only, else null>", "expiresInHours": 24, "message": "..." }`. New registrations persist an unverified `ROLE_STUDENT` (`email_verified = FALSE`), safely overwrite expired unverified rows lacking active tokens under `FOR UPDATE ORDER BY id ASC`, store a 32-byte `SHA-256` token in `email_verification_tokens` (`24h` default TTL), and dispatch `{publicUrl}/verify-email?token={rawToken}`; existing active/verified collisions set `sandboxPreviewToken: null` and dispatch an async informational notice only to the submitted address without leaking `409 DUPLICATE_USER`.
- **`POST /api/v1/auth/verify-email`** (POST-only to defend against mail scanner GET prefetching):
  - Request: `{ "token": "<raw_token>" }`. Validates under `PESSIMISTIC_WRITE`, sets `email_verified = TRUE`, invalidates sibling active tokens, and returns `200 OK` `{ "verified": true, "message": "..." }` | `400 EMAIL_VERIFICATION_INVALID`.
- **`POST /api/v1/auth/resend-verification`** (Public, `Cache-Control: no-store`, IP + normalized identifier rate-limited):
  - Request: `{ "identifier": "<studentCode | email>" }`. Always returns uniform anti-enumeration `200 OK`: `{ "accepted": true, "expiresInHours": 24, "deliveryMode": "sandbox | smtp | disabled", "sandboxPreviewToken": "<non-prod sandbox or null>", "message": "..." }`.
- **`GET /api/v1/auth/providers`**:
  - Returns `200 OK` `{ "registrationEnabled": true, "demoQuickLoginEnabled": true, "avatarUploadEnabled": false, "allowedEmailDomains": ["sis.hust.edu.vn"] }` (`Cache-Control: no-store`).
- **`POST /api/v1/auth/setup-password`** (Authenticated):
  - Sets a local BCrypt password (`8..100` chars) for `LOCAL` accounts whose `mustSetPassword` is `true` (accounts lacking an initial password hash), clears `must_set_password = FALSE`, increments `token_version`, revokes prior refresh tokens, and returns `200 AuthResponse`; rejects with `403 FORBIDDEN_STUDENT_SCOPE` whenever `mustSetPassword` is `false`.
- **`POST /api/v1/auth/forgot-password`** (Public, `Cache-Control: no-store`, `BucketGroup.PASSWORD_RESET` `15`/60s per IP):
  - Request: `{ "identifier": "<username | studentCode | email>" }` (`@NotBlank @Size(max = 254)`, NUL-byte rejected). Unverified accounts are silently skipped while preserving the uniform response.
  - Returns uniform anti-enumeration `200 OK`: `{ "accepted": true, "expiresInMinutes": 15, "deliveryMode": "sandbox | smtp | disabled", "sandboxPreviewCode": "<8-char code or null>", "message": "..." }`. `sandboxPreviewCode` is strictly `null` in `prod` and `smtp`/`disabled` modes, for `ROLE_STAFF`/`ROLE_ADMIN`, or for non-existent/disabled/unverified accounts. Errors: `400 VALIDATION_ERROR`, `429 RATE_LIMIT_EXCEEDED`, `503 MAIL_DELIVERY_FAILED` (revokes issued token on SMTP failure).
- **`POST /api/v1/auth/reset-password`** (Public, `Cache-Control: no-store`, `BucketGroup.PASSWORD_RESET` `15`/60s per IP):
  - Request: `{ "identifier": "<max 254>", "code": "<6..128>", "newPassword": "<8..72, untrimmed>" }`.
  - Compares SHA-256 hash in constant time inside `REQUIRES_NEW` (`5`-attempt lockout -> `400 INVALID_RESET_CODE`). On success: updates `BCrypt`, clears `mustSetPassword`, keeps `authProvider = 'LOCAL'`, increments `token_version`, revokes all `user_refresh_tokens` and cached access tokens, and returns `200 OK` `{ "reset": true, "message": "..." }`.
- **`POST /api/v1/auth/refresh`**:
  - Reads `HUST_POWER_REFRESH` cookie (or optional `{ "refreshToken": "..." }`), rotates the refresh token in `user_refresh_tokens`, revokes the entire `family_id` on replay detection (`401`), and returns `200 AuthResponse` with new cookies.
- **`POST /api/v1/auth/logout`**:
  - Revokes the refresh family, increments `app_users.token_version`, revokes access `jti` in Caffeine, clears `HUST_POWER_SESSION` & `HUST_POWER_REFRESH` (`Max-Age=0`), and returns `204 No Content` (`Cache-Control: no-store`).
- **`GET /api/v1/auth/session`** (`permitAll`, `Cache-Control: no-store`, `READ` rate-limit bucket):
  - Performs a read-only check of the `HUST_POWER_SESSION` JWT and `HUST_POWER_REFRESH` cookie, returning `200 OK` `{ "authenticated": true | false, "canRefresh": true | false, "user": AuthUserView | null }` with zero `401` errors for guests or expired session cookies.
- **`GET /api/v1/auth/me`**:
  - Validates the JWT cookie or `Authorization: Bearer <jwt>` against live DB `app_users` (`enabled`, `role`, and `token_version`), returning `200 OK` `{ "user": AuthUserView }` (including nullable `avatarUrl`, never exposing `avatarPublicId`, `Cache-Control: no-store`) or `401`.
- **`PATCH /api/v1/auth/me`** (Authenticated `STUDENT | STAFF | ADMIN`, `Cache-Control: no-store`, rate-limited):
  - Updates `displayName` (`2..120` chars trimmed, no ISO control chars) with `findByUsernameForUpdate` last-write-wins semantics and `AUDIT` log. `email`, `username`, `studentCode`, `role`, `counterCode`, and `authProvider` are strictly read-only (`400 VALIDATION_ERROR` if mutated).
- **`POST /api/v1/auth/change-password`** (Authenticated `STUDENT | STAFF | ADMIN`, `Cache-Control: no-store`, per-IP + per-account rate-limited):
  - Body: `{ "currentPassword": "...", "newPassword": "..." }`. Verifies `currentPassword` in constant time (`401 CURRENT_PASSWORD_INVALID`), rejects reuse (`400 PASSWORD_REUSE`), enforces NIST blocklist/identity check (`400 PASSWORD_TOO_WEAK`), routes passwordless accounts (`409 PASSWORD_SETUP_REQUIRED`), updates `app_users` and `staff_users` under pessimistic lock, increments `token_version`, revokes all prior refresh & reset tokens, notifies via mail service, and returns `200 AuthResponse` with rotated session cookies.
- **`POST /api/v1/auth/me/avatar` & `DELETE /api/v1/auth/me/avatar`** (Authenticated `STUDENT | STAFF | ADMIN`, `Cache-Control: no-store`, rate-limited):
  - `POST` (`multipart/form-data`, field `file`, max `2 MB` / `4 MB` request): verifies magic bytes (JPEG, PNG, static non-animated WebP) and `ImageIO` metadata dimensions (`1..4096`), executes SHA-1 signed Cloudinary `upload` (`powerlink/<envTag>/avatars/user_<id>`, incoming `transformation` `c_fill,g_auto,w_256,h_256` with `f_auto,q_auto` applied in the stored delivery URL) **outside** `@Transactional`, updates `avatar_url`/`avatar_public_id` in a short DB tx, and returns `200 { "user": AuthUserView }` (errors: `413 PAYLOAD_TOO_LARGE`, `503 MEDIA_UPLOAD_NOT_CONFIGURED`, `503 MEDIA_UPLOAD_FAILED`). `DELETE` destroys the Cloudinary asset (if `avatar_public_id` is set) outside tx and clears `avatar_url`/`avatar_public_id`.
- **Legacy Compatibility Endpoint**:
  - `POST /api/v1/auth/staff-login` (`{ "username": "staff_d9", "password": "<env-or-demo-password>" }` -> `200 { token, role: "ROLE_STAFF", counterCode: "D9-T1", expiresAt }`). (Passwordless `POST /api/v1/auth/student-session` has been removed.)

### 2.3 Auth, Email Verification & Forgot-Password Sequence

```mermaid
sequenceDiagram
  autonumber
  actor User as "Browser User"
  participant Auth as "AuthController / PasswordResetController"
  participant Sec as "EmailVerificationService / MailSender"
  participant DB as "PostgreSQL 18.7"
  User->>Auth: "POST /api/v1/auth/register (MSSV + @sis.hust.edu.vn)"
  Auth->>Sec: "Set email_verified=FALSE & SHA-256 token (TTL 24h)"
  Sec->>DB: "Insert app_users + email_verification_tokens"
  Auth-->>User: "201 pendingVerification (0 JWT/cookie) + /verify-email link"
  User->>Auth: "POST /api/v1/auth/verify-email (token)"
  Auth->>DB: "PESSIMISTIC_WRITE mark used_at & email_verified=TRUE"
  Auth-->>User: "200 verified=true -> allow login"
  User->>Auth: "POST /api/v1/auth/login (studentCode | username | email + password)"
  Auth->>DB: "Verify BCrypt & email_verified=TRUE"
  Auth-->>User: "200 AuthResponse + HttpOnly SESSION & REFRESH"
  User->>Auth: "POST /api/v1/auth/refresh (HUST_POWER_REFRESH)"
  Auth->>DB: "SELECT FOR UPDATE user_refresh_tokens (REQUIRES_NEW)"
  alt "Reuse Detected (revoked_at != null)"
    Auth->>DB: "Revoke entire family_id & return 401"
  else "Valid Token"
    Auth-->>User: "200 Rotated Access 15m + Refresh 7d"
  end
  User->>Auth: "POST /api/v1/auth/forgot-password -> /reset-password"
  Auth->>DB: "Store SHA-256 8-char code (TTL 15m, max_attempts=5)"
  Auth->>Sec: "Send SMTP STARTTLS/TLS or sandboxPreviewCode"
  Auth->>DB: "Increment token_version & revoke all refresh tokens"
```

---

## 3. Shift Resolution Endpoint (`[TARGET]` `M2`)

### `GET /api/v1/shifts/current`

Resolves the current HUST shift from the injected `Clock` (`Asia/Ho_Chi_Minh`) and returns all 5 selectable academic shifts (`CA_1`, `CA_2`, `CA_3`, `CA_4`, `SELF_STUDY`), together with `checkInOpen` (`boolean`) and `activeCheckInShiftCode` (`string | null`, honoring active check-in windows plus `earlyCheckInGraceMinutes`). Responses emit `Cache-Control: no-store`.

- **During an Active Shift (e.g., `08:00` ICT)**:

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

- **During `BETWEEN_SHIFTS` (e.g., `09:17` break or `22:00` overnight)**:
  `currentShift.id` returns a synthetic stable ID (`0`), `startTime`/`endTime` reflect the active transition window, `active` is `false`, `nextShiftCode` identifies the upcoming shift, `checkInOpen` is `false` outside grace windows (or `true` with `activeCheckInShiftCode = nextShiftCode` during the pre-shift grace window), and `allShifts` preserves the 5 selectable shifts:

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

## 4. Campus Topology & Outlet Map Endpoints (`[TARGET]` `M2`)

### 4.1 `GET /api/v1/topology/buildings` -> `200 BuildingSummary[]`

Returns all **14 HUST buildings** (`D9`, `TC`, `D4`, `TQB` with `powerLinkEnabled: true`; `C1`, `C2`, `C7`, `D3`, `D3-5`, `D5`, `D6`, `D7`, `D8`, `B1` with `powerLinkEnabled: false`), each now carrying **`floorFunctions`** (`Map<Integer, FloorFunctionSummary>` with verified `building_floors` function labels/codes + `verified` flags for the Floor-First drill-down):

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

Query parameters: `buildingCode`, `shiftCode`, `onlyAvailable`, `minFreePorts` (`>= 1`), `outletType` (`TWO_PIN` | `THREE_PIN` | `USB_C`), `query` (room-code search). Invalid filter values (e.g., `minFreePorts < 1` or unknown `outletType`) return `400 Bad Request` (`VALIDATION_ERROR` with `violations`). Each `RoomSummary` includes `viewOnly`, `sourceRef`, nullable `capacitySeats`, `totalDesks`, `availableDesks` (`availableDesksCount`), `freePorts`, `totalPorts`, and `outletTypes`.

- **Automatic `BETWEEN_SHIFTS` Fallback**: When `shiftCode` is omitted during any `BETWEEN_SHIFTS` window, the backend resolves availability against `nextShiftCode` (`CA_1` overnight, `CA_2` at `09:15–09:20`, etc.) and returns `resolvedShiftCode` + `previewNextShift: true` so evening/night demos stay populated.
- **Filter Exclusion & `excludedViewOnlyCount`**: When any availability/outlet filter is active (`onlyAvailable=true`, `minFreePorts != null`, or `outletType != null`), view-only rooms (`viewOnly: true`) are automatically excluded via SQL predicate (`r.view_only = FALSE`) rather than returned with `0` outlets, and the response reports `excludedViewOnlyCount` so the UI displays an explicit notice (`"Contextual view-only rooms excluded from active outlet filters"`).
- **HUST Room-Code Normalization & Contextual Guidance**: Case-insensitive index `idx_rooms_upper_code` (`UPPER(code)`) plus `RoomCodeNormalizer` normalizes variant formats (`D3,5-201` -> `D3-5-201`, `c7-614m` -> `C7-614M`, `B1-hoi-truong` -> `B1-HOI-TRUONG`, `TQB-P301` -> `TQB-301`, plus verified `C1-101..318`, `C2`, `D3`, `D3-5`, `D5`, `D6`, `D7`, `D8`, `B1` rooms). Resolving a seeded view-only room returns that room (`viewOnly: true`) along with `contextualGuidance` (`requestedQuery`, `normalizedCode`, `landmarkBuildingCode`, `landmarkNameVi/En/Ja`, `nearestActiveBuildingCode`, `guidanceVi/En/Ja`, `distanceMeters`, `walkMinutes`). Unseeded contextual queries (such as unseeded `C7-E301`) still resolve `contextualGuidance` pointing to the nearest active PowerLink building.

### 4.3 `GET /api/v1/rooms/{roomCode}/map?shiftCode=` -> `200 RoomMapDetail` | `400 Bad Request` | `404 Not Found`

Returns:

- `room`: `{ code, nameVi, nameEn, nameJa, buildingCode, floorNumber, roomProfile, capacitySeats, layoutWidth, layoutHeight, noiseLevel, hasNearWindow, viewOnly, sourceRef }`
  (`roomProfile`: `LECTURE_TIERED` | `CLASSROOM_COMPACT` | `LIBRARY_STUDY` | `LIBRARY_GROUP` | `OFFICE_LAB` | `AUDITORIUM`; `capacitySeats` is nullable when official HUST seating is unverified, and must never be fabricated)
- `desks`: `DeskNode[]` (`[]` for `viewOnly: true` rooms; for PowerLink rooms: `id`, `deskCode`, `gridX`, `gridY`, `elevationLevel`, `zone`: `WALL_OUTLET` | `WINDOW_OUTLET` | `CENTER_NO_OUTLET`, `hasOutlet`, `status`: `AVAILABLE` | `IN_USE` | `NO_OUTLET` | `MAINTENANCE`, `totalPorts`, `freePorts`, `outletTypes`, `extensionCordRecommended`, `activeHolderMasked`, `lastVerifiedAt`, `ports`: `OutletPort[]`)
- `nearbyAvailableRooms`: `RoomSummary[]` (closest PowerLink rooms on the same floor or building with free ports).

### 4.3a `GET /api/v1/rooms/floor-map?buildingCode=&floorNumber=&shiftCode=` -> `200 FloorMapResponse`

Returns `{ buildingCode, floorNumber, resolvedShiftCode, previewNextShift, viewOnly, floorMeta, rooms: RoomMapDetailResponse[] }` for **all 14 buildings** (including contextual view-only buildings such as `C1`..`B1`, `D6` floors `1..4`) via batched SQL + Caffeine caching (`Cache-Control: no-cache, private` + `ETag`), powering Level 2 Floor Focus directly inside `SpatialStage` (`FloorPlanWorld3D` / `FloorBlueprint2D`). `floorMeta` carries `{ floorNumber, functionCode, labelVi, labelEn, labelJa, verified, sourceRef }`, distinguishing `60` verified floors from `26` honest unverified floors (`verified: false`).

### 4.4 Student Desk Actions & Active Session (`STUDENT` or `ADMIN`, IDOR Guard)

Both canonical `/api/v1/student/**` routes and legacy `/api/v1/desks/**` & `/api/v1/students/**` aliases require `ROLE_STUDENT` or `ROLE_ADMIN` (`401` unauthenticated, `403` for `ROLE_STAFF` or IDOR mismatch), validate `@Valid` payloads (`400 VALIDATION_ERROR`), and enforce rate limiting (`429 RATE_LIMIT_EXCEEDED`):

- **`POST /api/v1/student/desks/{deskId}/check-in`** (alias `/api/v1/desks/{deskId}/check-in`) -> `201 DeskSessionResponse` (`sessionId`, `deskId`, `deskCode`, `roomCode`, `status: "ACTIVE"`, `checkedInAt`, `autoResetAt`, `endedAt: null`) | `409 Conflict` (`NO_FREE_PORTS` or `ACTIVE_LIMIT_REACHED`).
- **`POST /api/v1/student/desks/{deskId}/leave`** (alias `/api/v1/desks/{deskId}/leave`) -> `200 DeskSessionResponse` (`status: "LEFT"`, `endedAt` timestamp, 1-tap **"Rời chỗ" (Leave Desk)** releasing ports atomically).
- **`POST /api/v1/student/desks/{deskId}/report`** (alias `/api/v1/desks/{deskId}/report`) -> `200 DeskNode` (crowd-sourced verification updating `lastVerifiedAt` and creating an `'OPEN'` report in `desk_reports`; desks without outlets preserve `status: "NO_OUTLET"`, `freePorts: 0`, and `hasOutlet: false`).
- **`GET /api/v1/student/active-desk`** (and `GET /api/v1/students/{studentCode}/active-desk`) -> `200 DeskSessionResponse` | `204 No Content`.
  **IDOR Check**: Returns `403 Forbidden` (`FORBIDDEN_STUDENT_SCOPE`) if `{studentCode}` mismatches the authenticated caller identity.

---

## 5. 100W Power Bank & Extension Cord Lending Endpoints (`[TARGET]` `M2`)

### 5.1 Public Counter Inventory

- **`GET /api/v1/counters?buildingCode=`** -> `200 CounterSummary[]`:
  Includes `id`, `code` (`D9-T1`, `TC-T1`, `D4-T1`, `TQB-T3`, `TQB-T4`), `buildingCode`, `floorNumber`, `locationNoteVi`, `locationNoteEn`, `locationNoteJa`, `availableBatteries`, `totalBatteries`, `availableExtensionCords`, `totalExtensionCords`, `spec` (`{ wattage: 100, ports: "2x USB-C PD + 1x USB-A", cablesIncluded, roundPinAdapterAvailable, gaming180wAdvisory }`), and `nearestAvailableCounter` populated automatically when `availableBatteries == 0`.
- **`GET /api/v1/lending/policy`** (`permitAll`, `Cache-Control: no-cache, private` + `ETag`) -> `200 { allowedDurationsMinutes: [30, 60, 90, 120], defaultDurationMinutes: 120, maxLoanDurationMinutes: 120, extensionWindowMinutes: 5, loanReminderMinutes: 5 }`.

### 5.2 Student Holds, Extensions & Status (`STUDENT` or `ADMIN`)

All `/api/v1/student/**` lending routes and legacy aliases require `ROLE_STUDENT` or `ROLE_ADMIN`:

- **`POST /api/v1/student/holds`** (alias `/api/v1/holds`) (`{ counterId, studentCode?, needExtensionCord, laptopBatteryPercent?, requestedLoanMinutes? }`)
  -> `201 HoldResponse` (`holdId`, `pickupCode`, `qrPayload` formatted as `powerlink://hold/<pickupCode>/<studentCode>` and rendered as an ISO/IEC 18004 SVG with `quietZone >= 4`, `counterCode`, `status: "HELD"`, `needExtensionCord`, `requestedLoanMinutes` defaulting to `120` or validated multiple of `30` up to `maxLoanDurationMinutes`, `heldAt`, `expiresAt` = `+5m`) | `409 Conflict` (`OUT_OF_STOCK` with `suggestedAlternatives`, or `ACTIVE_LIMIT_REACHED`).
- **`DELETE /api/v1/student/holds/{holdId}`** (alias `/api/v1/holds/{holdId}?studentCode=`) -> `200 HoldResponse` (`status: "CANCELLED"`, restores counter stock atomically).
- **`POST /api/v1/student/loans/{loanId}/extend`** (alias `/api/v1/loans/{loanId}/extend`) (`{ studentCode?, extendMinutes: 30 | 60 }`)
  -> `200 LoanResponse` (`dueAt` extended only when `<= extensionWindowMinutes` (`5m`) remain before `dueAt`, counter retains spare available batteries, and `extensionCount < maxExtensions`; otherwise `409 Conflict` `EXTENSION_WINDOW_NOT_OPEN`).
- **`GET /api/v1/student/lending-status`** (and `GET /api/v1/students/{studentCode}/lending-status`) -> `200 { activeHold: HoldResponse|null, activeLoan: LoanResponse|null, history: LoanResponse[] }`.
  **IDOR Check**: Returns `403 Forbidden` (`FORBIDDEN_STUDENT_SCOPE`) if `{studentCode}` mismatches caller identity.

### 5.3 Counter Staff Terminal (`STAFF` or `ADMIN`)

All `/api/v1/staff/**` endpoints require `ROLE_STAFF` (strictly scoped to `assignedCounterId` -> `403 FORBIDDEN_COUNTER_SCOPE` on mismatch, except narrow cross-counter active-loan lookup and return/swap) or `ROLE_ADMIN` (`401` if unauthenticated, `403` for `ROLE_STUDENT`), return `400` (`VALIDATION_ERROR`) on `@Valid` DTO failures, and `429` (`RATE_LIMIT_EXCEEDED`) when rate-limited:

- **`GET /api/v1/staff/loans?counterId=&status=&studentCode=`** -> `200 LoanResponse[]` (filters active/overdue/returned loans; `ROLE_STAFF` is scoped to their assigned counter).
- **`GET /api/v1/staff/loans/lookup?studentCode=&loanQr=`** (`Cache-Control: no-store`) -> `200 StaffLoanLookupView[]` (`loanId`, `studentCode`, `counterId`, `counterCode`, `batterySerial`, `status`, `checkedOutAt`, `dueAt`, `hasExtensionCord`; excludes `conditionNote` and `RETURNED` history). Narrow cross-counter lookup of `ACTIVE` / `OVERDUE` loans requiring **exactly one** of exact `studentCode` or `loanQr` (`powerlink://hold/<PL-...>/<studentCode>`, legacy `powerlink:hold:...`, or `PL-...` pickup code; supplying neither or both returns `400 VALIDATION_ERROR`) so receiving counter staff can complete cross-counter returns/swaps.
- **`GET /api/v1/staff/holds?counterId=&studentCode=&status=HELD`** -> `200 StaffHoldView[]` (counter-scoped pending 5-minute holds queue; `ROLE_STAFF` is scoped to their assigned counter).
- **`GET /api/v1/staff/counters/{counterId}/units`** & **`PATCH /api/v1/staff/counters/{counterId}/units/{unitId}`** (`{ status: "AVAILABLE" | "CHARGING" | "DAMAGED" | "MAINTENANCE", chargePercent?: 0..100 }`) -> inspects and transitions counter battery units while keeping `lending_counters.available_batteries` synced strictly with `AVAILABLE` units.
- **`POST /api/v1/staff/loans/checkout`** (`{ studentCodeOrQr, counterId, holdId?, needExtensionCord?, requestedLoanMinutes? }`)
  -> `201 LoanResponse` (`loanId`, `studentCode`, `counterCode`, `batterySerial`, `batteryChargePercent`, `hasExtensionCord`, `requestedLoanMinutes`, `status: "ACTIVE"`, `checkedOutAt`, `dueAt` = `+requestedLoanMinutes` (default `120m`), `extensionCount`, `maxExtensions`) | `400 VALIDATION_ERROR` (unknown `PL-xxxx` pickup code, never converted into a walk-in loan) | `403 FORBIDDEN_COUNTER_SCOPE` (counter scope mismatch) | `403 FORBIDDEN_WALK_IN_DISABLED` (unregistered walk-in when `allowWalkInUnregisteredCheckout=false`) | `409 Conflict` (`CONFLICT_WRONG_COUNTER` / `OUT_OF_STOCK` / `ACTIVE_LIMIT_REACHED` / `HOLD_EXPIRED` / `INVALID_STATE_TRANSITION`). `LendingService.normalizeCheckoutLookup` accepts canonical `powerlink://hold/<pickupCode>/<studentCode>`, legacy `POWERLINK:HOLD:<holdId>:<pickupCode>`, `PL-xxxx` pickup codes, and valid 8-digit HUST MSSV / student codes.
- **`POST /api/v1/staff/loans/{loanId}/return`** (`{ counterId, conditionNote?, returnedUnitStatus?, returnedChargePercent? }`) -> `200 LoanResponse` (`status: "RETURNED"`). `returnedUnitStatus` defaults to `CHARGING` (`returnedChargePercent=20`, supports `CHARGING` | `DAMAGED` | `AVAILABLE`); only `AVAILABLE` increments lendable counter stock.
- **`POST /api/v1/staff/loans/{loanId}/swap`** (`{ counterId, returnedUnitStatus?, returnedChargePercent? }`) -> `200 LoanResponse` (atomically swaps depleted battery unit for a freshly charged 100W unit via `ORDER BY id ASC`, marking returned unit `CHARGING` by default).
- **`POST /api/v1/staff/counters/{counterId}/restock`** (`{ addedBatteries?, addedExtensionCords? }`) -> `200 CounterSummary` (bounded by `HUST_POWER_MAX_RESTOCK_DELTA`, default `50`).

### 5.4 100W Power Bank Lending State Machine (`power_holds` & `power_loans`)

```mermaid
stateDiagram-v2
  [*] --> HELD: "POST /api/v1/student/holds (TTL 5m)"
  [*] --> ACTIVE: "Walk-in POST /api/v1/staff/loans/checkout"
  HELD --> CANCELLED: "DELETE /api/v1/student/holds/{id} (Restore stock)"
  HELD --> EXPIRED: "HoldExpirySweeper 15s SKIP LOCKED (Restore stock)"
  HELD --> CONVERTED: "Staff checkout pickupCode -> Create loan"
  CONVERTED --> ACTIVE: "Assign battery_unit LOANED (dueAt +120m)"
  ACTIVE --> ACTIVE: "POST /loans/{id}/extend +30/+60m or Staff /swap"
  ACTIVE --> OVERDUE: "OverdueLoanSweeper 30s (due_at <= now)"
  ACTIVE --> RETURNED: "POST /api/v1/staff/loans/{id}/return (Cross-counter OK)"
  OVERDUE --> RETURNED: "POST /api/v1/staff/loans/{id}/return (Restore stock)"
```

---

## 6. Admin Console Endpoints (`/api/v1/admin/**`, `ROLE_ADMIN` Only)

All 8 `/api/v1/admin/**` endpoints strictly require `ROLE_ADMIN` (`401` unauthenticated, `403` for `ROLE_STUDENT` or `ROLE_STAFF`) and emit `Cache-Control: no-store`:

- **`GET /api/v1/admin/overview`** -> `200 AdminOverviewResponse` (`totalBuildings`, `enabledBuildings`, `currentShiftCode`, `totalDesks`, `desksWithOutlets`, `totalOutletPorts`, `freeOutletPorts`, `maintenanceDesksCount`, `activeDeskSessions`, `activeHolds`, `activeLoans`, `overdueLoans`, `openReportsCount`, `totalBatteries`, `availableBatteries`, `totalExtensionCords`, `availableExtensionCords`, `counters[]`).
- **`GET /api/v1/admin/buildings`** -> `200 { buildings: AdminBuildingView[] }`.
- **`PATCH /api/v1/admin/buildings/{buildingCode}`** (`{ powerLinkEnabled?, nameVi?, nameEn?, nameJa?, architecturalCues? }`) -> `200 AdminBuildingView`; evicts topology Caffeine caches (`buildings`, `rooms`) after commit.
- **`GET /api/v1/admin/users`** -> `200 { users: AdminUserView[] }` (`id`, `username`, `role`, `displayName`, `studentCode`, `email`, `counterId`, `counterCode`, `authProvider`, `mustSetPassword`, `enabled`, `createdAt`).
- **`POST /api/v1/admin/users`** (`{ username, password, role, displayName, studentCode?, counterId?, counterCode?, enabled? }`) -> `201 AdminUserView` | `400 VALIDATION_ERROR` (role-field consistency) | `409 DUPLICATE_USER`.
- **`PATCH /api/v1/admin/users/{id}`** (`{ password?, role?, displayName?, studentCode?, counterId?, counterCode?, enabled? }`) -> `200 AdminUserView` | `409 INVALID_STATE_TRANSITION` (blocks self-disable, self-demotion, and disabling/demoting the last active admin).
- **`GET /api/v1/admin/reports?status=OPEN|RESOLVED|DISMISSED`** -> `200 { reports: AdminReportView[] }`.
- **`PATCH /api/v1/admin/reports/{id}`** (`{ status: "RESOLVED"|"DISMISSED", deskStatusAction?: "KEEP"|"SET_AVAILABLE"|"SET_MAINTENANCE", resolutionNote? }`) -> `200 AdminReportView`; enforces lock order `desks -> desk_sessions -> outlet_ports -> desk_reports`, preserves `NO_OUTLET` invariants, and evicts topology caches when desk status changes.
- **`GET /api/v1/admin/lending-settings`** & **`PATCH /api/v1/admin/lending-settings`** (`{ allowWalkInUnregisteredCheckout?, maxLoanDurationMinutes?, loanReminderMinutes?, extensionWindowMinutes? }`) -> reads/updates singleton `lending_settings` (`id=1`) and exposes effective `maxRestockDelta` and duration/window defaults.

### 6.1 AI Microservice Endpoints (`/api/v1/ai/*`, `ai-service` Port `8000` / Host `8000`)

Routed via Nginx (`proxy_buffering off` for SSE) before `/api/*`:

- **`GET /api/v1/ai/health`** (Public) -> `200 { status, service: "ai-service", timestamp }` (status-only; zero provider names, models, or key counts exposed publicly).
- **`POST /api/v1/ai/chat`** (Authenticated JWT/cookie required -> `ROLE_STUDENT` | `ROLE_STAFF` | `ROLE_ADMIN`; `401 UNAUTHORIZED_STAFF` when unauthenticated or invalid JWT; `[TARGET]` emits `Cache-Control: no-store` and `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`) -> `{ message, conversationId?, language, stream?, context? }`. Returns JSON (`reply`, `toolsUsed`, `pendingAction`, `cards`, `stateChanged`, `links`, `usage`) or SSE (`event: meta`, `status`, `delta`, `action`, `done` [carrying `cards`], `error`). Round 27 T5 sanitizes assistant replies so raw backend tool names, `G_*` group identifiers, JSON blocks, and raw `snake_case` statuses never leak to users; Round 27 T6 emits structured, non-secret `HOLD_QR` and `LOAN_TIMER` cards (`cards: AiCard[]`) exclusively for `ROLE_STUDENT` (never `ROLE_STAFF`/`ROLE_ADMIN`), preserving zero secret `qrPayload` tokens inside `ai_messages.cards` or SSE payloads (the UI renders verified pickup tokens strictly after authenticated `GET /api/v1/student/my-status` hydration via `HoldQrModal`). Automated tests and `/browser` audits MUST use mocks/fakes (`npm run test:mock`, `pytest` fakes) and MUST NOT spam live LLM upstreams.
- **`GET /api/v1/ai/history?conversationId=`** & **`POST /api/v1/ai/actions/confirm`** (`{ actionId, conversationId? }`) -> Authenticated users only (`401 UNAUTHORIZED_STAFF` unauthenticated, `403` IDOR, `409` replay/expired; `[TARGET]` emits `Cache-Control: no-store`). Executes confirmed mutations via `backend` using Zero-Trust token forwarding, returning persisted `cards` on `history` (including historical fallback when a `HELD` hold becomes `CONVERTED`/`CANCELLED`/`EXPIRED`) and immediate `cards` on `confirm` for hold creation / extension / cancellation.
- **`GET/PUT /api/v1/ai/admin/config`**, **`GET /api/v1/ai/admin/router-status`**, **`GET /api/v1/ai/admin/usage?range=24h|7d|30d`** -> `ROLE_ADMIN` only (`403` otherwise).

---

## 7. Two-Folder Odd/Even Flyway Schema (`schema/V1` + `seed/V2`), Demo Accounts & Indexing

Schema DDL and seed DML are strictly split into a two-folder odd/even structure (`spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed`) validated by `spring.jpa.hibernate.ddl-auto=validate`:

- `backend/src/main/resources/db/migration/schema/V1__init_schema.sql` (odd versions `V1, V3, V5...`, DDL only): consolidates all `20` tables, foreign keys, `CHECK` constraints, `27` explicit partial/unique/covering `INCLUDE` indexes, and `ai_config.guest_chat_enabled BOOLEAN NOT NULL DEFAULT FALSE`; `schema/V3__hardening_constraints.sql` adds partial unique index `ux_power_loans_active_battery` (`28` indexes total) plus `5` time-order `CHECK` constraints (`chk_class_shifts_time_order`, `chk_desk_sessions_time_order`, `chk_power_holds_time_order`, `chk_power_loans_time_order`, `chk_user_refresh_tokens_time_order`).
- `backend/src/main/resources/db/migration/seed/V2__seed_initial_data.sql` (even versions `V2, V4, V6...`, DML only): consolidates initial seed data (`14` buildings, `5` `class_shifts`, `17` `rooms`, `287` `desks` with `CENTER_NO_OUTLET` `extension_cord_recommended = TRUE`, `288` `outlet_ports`, `1` `desk_session`, `5` `lending_counters` with `TQB-T4 = 0/10`, `46` `battery_units` using `-07` `CHARGING` units to keep counter `AVAILABLE` counts intact, `1` `staff_users` + `13` `app_users` with `!BOOTSTRAP_PENDING!`, `3` `power_holds`, `4` `power_loans`, `4` `desk_reports`, `ai_config(id=1, guest_chat_enabled=FALSE)`, `rtk_stats(id=1)`).
- Post-consolidation immutability: `V1`–`V17` and `prod/V8` remain strictly immutable. DDL updates progress via odd versions (`schema/V5__performance_indexes.sql`, `schema/V7__r13_hardening.sql`, `schema/V9__r14_hardening.sql`, `schema/V11__r19_profile_and_lending_duration.sql`, `schema/V13`, `schema/V15`, `schema/V17`, Round 24 `schema/V19` enforcing `chk_app_users_auth_provider CHECK (auth_provider IN ('LOCAL'))`, and Round 27 `schema/V23__r27_building_floors_and_ai_cards.sql` adding `building_floors`, `rooms.view_only`, `rooms.source_ref`, nullable `rooms.capacity_seats`, expanded `room_profile` check constraint, `idx_rooms_upper_code`, and `ai_messages.cards` for `22` tables total), seed/backfill updates progress via even versions (`seed/V6__update_seed_staff_admin_emails.sql`, `seed/V10__r14_bootstrap_and_report_hygiene.sql`, `seed/V14__backfill_verified_and_migrate_google_users.sql`, Round 24 `seed/V18` converting any legacy external-provider rows to `'LOCAL'` while preserving `email_verified`, and Round 27 `seed/V24__r27_contextual_building_floors.sql` calibrating `D6 = 4` floors, populating `86` `building_floors` rows, and adding `183` sourced view-only rooms across `10` contextual buildings), and production-only demo operational cleanup runs via `db/migration/prod/V8__clean_prod_demo_operational_data.sql` (enabled exclusively in `application-prod.yml`).

### 7.1 Core Tables, Unified Users, Tokens, AI Tables & Spatial Columns (`schema/V1` + `schema/V23`)

| Table | Key Columns & Domain Constraints |
| --- | --- |
| `buildings` | `id`, `code` (UNIQUE), `name_vi`, `name_en`, `name_ja`, `zone`, **`powerlink_enabled`**, **`map_x`**, **`map_z`**, **`footprint_w`**, **`footprint_d`**, **`floor_count`**, `height`, **`silhouette_type`**, `architectural_cues`. |
| `building_floors` | `id`, `building_id` (FK), `floor_number` (`>= 1`), `function_code`, `label_vi`, `label_en`, `label_ja`, `verified` (`BOOLEAN NOT NULL DEFAULT FALSE`), `source_ref`, `UNIQUE (building_id, floor_number)` (`schema/V23`). |
| `rooms` | `id`, `building_id` (FK), `code` (UNIQUE + `idx_rooms_upper_code`), `name_vi`, `name_en`, `name_ja`, `floor_number`, **`room_profile`** (`LECTURE_TIERED` \| `CLASSROOM_COMPACT` \| `LIBRARY_STUDY` \| `LIBRARY_GROUP` \| `OFFICE_LAB` \| `AUDITORIUM`), `capacity_seats` (nullable when unverified), `layout_width`, `layout_height`, `noise_level`, `has_near_window`, **`view_only`** (`BOOLEAN NOT NULL DEFAULT FALSE`), **`source_ref`** (`schema/V23`). |
| `desks` | `id`, `room_id` (FK), `desk_code`, `grid_x`, `grid_y`, **`elevation_level`**, `zone`, `has_outlet`, `status`, `total_ports`, `free_ports`, `extension_cord_recommended`, `last_verified_at`, `CHECK (free_ports >= 0 AND free_ports <= total_ports)`. |
| `outlet_ports` | `id`, `desk_id` (FK), `port_index`, `outlet_type` (`TWO_PIN` \| `THREE_PIN` \| `USB_C`), `status`. |
| `class_shifts` | `id`, `code` (UNIQUE: `CA_1`..`CA_4`, `SELF_STUDY`), `name_vi`, `name_en`, `name_ja`, `start_time`, `end_time`, `sort_order`. |
| `desk_sessions` | `id`, `desk_id` (FK), `student_code`, `shift_id` (FK), `port_count`, `status` (`ACTIVE` \| `LEFT` \| `AUTO_RESET`), `checked_in_at`, `auto_reset_at`, `ended_at`. |
| `desk_reports` | `id`, `desk_id` (FK), `student_code`, `reported_status`, `note`, `created_at`, plus triage columns: `status` (`OPEN` \| `RESOLVED` \| `DISMISSED`), `resolved_at`, `resolved_by`, `resolution_note`. |
| `lending_counters` | `id`, `code` (UNIQUE), `building_id` (FK), `floor_number`, `location_note_vi/en/ja`, `available_batteries`, `total_batteries`, `available_extension_cords`, `total_extension_cords`, `wattage`, `ports_spec`, `cables_included`, `round_pin_adapter_available`, `gaming_180w_advisory`, `CHECK (available_batteries >= 0 AND available_batteries <= total_batteries)`, `CHECK (available_extension_cords >= 0 AND available_extension_cords <= total_extension_cords)`. |
| `battery_units` | `id`, `counter_id` (FK), `serial_code` (UNIQUE), `charge_percent`, `status` (`AVAILABLE` \| `LOANED` \| `CHARGING` \| `MAINTENANCE` \| `DAMAGED`). |
| `power_holds` | `id`, `counter_id` (FK), `student_code`, `pickup_code` (UNIQUE), `qr_payload`, `need_extension_cord`, `laptop_battery_percent`, `status` (`HELD` \| `CONVERTED` \| `CANCELLED` \| `EXPIRED`), `held_at`, `expires_at`. |
| `power_loans` | `id`, `counter_id` (FK), `battery_unit_id` (FK), `hold_id` (nullable FK), `student_code`, `has_extension_cord`, `status` (`ACTIVE` \| `RETURNED` \| `OVERDUE`), `checked_out_at`, `due_at`, `returned_at`, `extension_count`, `max_extensions`, `condition_note`. |
| `app_users` | `id`, `username` (UNIQUE), `password_hash` (nullable BCrypt or `!BOOTSTRAP_PENDING!`), `role` (`ROLE_STUDENT` \| `ROLE_STAFF` \| `ROLE_ADMIN`), `display_name`, `student_code` (UNIQUE), `email` (`ux_app_users_email_lower`), `email_verified`, `email_verified_at`, `auth_provider` (`LOCAL` only, validated in `V19`), `must_set_password`, `token_version` (`>= 1`), `avatar_url`, `avatar_public_id`, `assigned_counter_id` (FK), `enabled`, `created_at`, `updated_at`, `chk_app_users_role_fields`. (`staff_users` preserved for legacy compatibility.) |
| `user_refresh_tokens` | `id`, `user_id` (FK `ON DELETE CASCADE`), `jti` (UNIQUE), `family_id`, `token_hash` (SHA-256 hex, UNIQUE), `issued_at`, `expires_at`, `revoked_at`, `replaced_by_jti`. |
| `password_reset_tokens` | `id`, `user_id` (FK `ON DELETE CASCADE`), `token_hash` (SHA-256 hex, UNIQUE), `created_at`, `expires_at`, `used_at`, `attempts` (`>= 0`), `max_attempts` (`5`, `CHECK (attempts <= max_attempts)`), `chk_password_reset_expiry` (`expires_at > created_at`). |
| `email_verification_tokens` | `id`, `user_id` (FK `ON DELETE CASCADE`), `token_hash` (SHA-256 hex, UNIQUE), `created_at`, `expires_at`, `used_at`, `chk_email_verification_expiry` (`expires_at > created_at`) (`schema/V13`). |
| `ai_config` & `rtk_stats` | Singleton (`id = 1`) AI runtime configuration (`primary_provider IN ('groq','openrouter','orcarouter')`, `groq_model*`, `orcarouter_model*`, `openrouter_model*`, `reasoning_effort`, `temperature`, `max_tokens`, `max_tool_steps`, `guest_chat_enabled` defaulting to `FALSE`, `student_auto_tools_enabled`, `rtk_compression_enabled`, `rate_limit_rpm_*`, `custom_system_notes`) and cumulative `rtk_stats` counters. |
| `ai_conversations`, `ai_messages` & `ai_usage_logs` | Scoped conversation threads (`username`, `user_role`, `language`), persisted turns (`pending_action` JSONB, `cards` JSONB `DEFAULT '[]'::jsonb` without secrets `V23`, `tools_used`, `state_changed`, `links`), and 9Router telemetry logs (`provider`, `model`, `key_slot`, `prompt_tokens`, `completion_tokens`, `total_tokens`, `rtk_chars_saved`, `latency_ms`, `status`, `failover_used`). |

> **Spatial Coverage Check**: All 9 required HUST 3D spatial columns (`map_x`, `map_z`, `footprint_w`, `footprint_d`, `floor_count`, `silhouette_type`, `powerlink_enabled`, `room_profile`, `elevation_level`) plus Round 27 `building_floors` and `rooms.view_only` map 1:1 to `DESIGN_DIRECTION.md § 5`.

### 7.2 Seed Inventory & Demo Accounts (`seed/V2` + `seed/V24` + `StaffBootstrapInitializer`)

- **14 Buildings & `86` `building_floors`**: 4 active PowerLink buildings (`D9`, `TQB`, `D4`, `TC`) + 10 contextual view-only buildings (`C1`, `C2`, `C7`, `D3`, `D3-5`, `D5`, `D6`, `D7`, `D8`, `B1`, with `D6` calibrated to `4` floors) synced to exact OSM coordinates in `hustCampusLayout.ts`. Across all `86` building floors, `60` carry verified primary-source function metadata (`verified = TRUE`) and `26` carry honest unverified state (`verified = FALSE`).
- **5 Class Shifts**: `CA_1`, `CA_2`, `CA_3`, `CA_4`, `SELF_STUDY`.
- **`310` Total Seeded Rooms (`127` PowerLink + `183` Contextual View-Only), `287` Base Desks (scaled across PowerLink rooms)**: Covers `WALL_OUTLET`, `WINDOW_OUTLET`, `CENTER_NO_OUTLET` (`extension_cord_recommended = TRUE`), `MAINTENANCE` sockets, `1` active `desk_session`, and all 6 `roomProfile` types. `seed/V24` adds `183` sourced view-only rooms (`C1`: `32`, `C2`: `5`, `C7`: `6`, `D3`: `14`, `D3-5`: `8`, `D5`: `18`, `D6`: `20`, `D7`: `26`, `D8`: `32`, `B1`: `22`) with `view_only = TRUE`, `0` desks, and nullable `capacity_seats` (`57` unverified capacities left `NULL`; unverified codes such as `C7-E301` excluded).
- **5 Lending Counters & `46` Batteries**: `D9-T1`, `TC-T1`, `D4-T1`, `TQB-T3`, `TQB-T4` (`TQB-T4 = 0/10` for nearest-counter fallback testing), `3` `power_holds`, `4` `power_loans` (historical `RETURNED` for `20235768`/`20225678`, `ACTIVE` for `20215432`, `OVERDUE` for `20245123` using `-07` `CHARGING` units to keep counter `AVAILABLE` counts untouched), and `4` `desk_reports` (`2` `'OPEN'`, `1` `'RESOLVED'`, `1` `'DISMISSED'`).
- **Seeded Demo Accounts (disabled in `prod` when `HUST_POWER_DEMO_SEED_AUTH_ENABLED=false`)**:
  - `seed/V2` initializes all `13` `app_users` accounts (`staff_*`, `counter_staff`, students, `admin_hust`) with `password_hash = '!BOOTSTRAP_PENDING!'` (never storing weak BCrypt hashes in SQL).
  - Students (`6`): `20235768`, `20225678`, `20219999`, `20235769`, `20215432`, `20245123` (`ROLE_STUDENT`, hydrated from `HUST_POWER_STUDENT_PASSWORD` when `HUST_POWER_DEMO_SEED_AUTH_ENABLED=true`; locked in `!BOOTSTRAP_PENDING!` when unset)
  - Counter Staff (`5` counters): `staff_d9` (`D9-T1`), `staff_tc` (`TC-T1`), `staff_d4` (`D4-T1`), `staff_tqb3` (`TQB-T3`), `staff_tqb4` (`TQB-T4`), and `counter_staff` (`D9-T1`) (hydrated from `HUST_POWER_STAFF_PASSWORD`; locked in `!BOOTSTRAP_PENDING!` when unset)
  - System Admin: `admin_hust` (`ROLE_ADMIN`, hydrated from `HUST_POWER_ADMIN_PASSWORD`, required in `prod` when pending)

### 7.3 Indexing (`28` Explicit Indexes) & Concurrency Guarantees

- **Partial Unique Indexes (Anti-Abuse & Identity)**:
  - `ux_desk_sessions_active_student` on `desk_sessions(student_code) WHERE status = 'ACTIVE'`
  - `ux_power_holds_active_student` on `power_holds(student_code) WHERE status = 'HELD'`
  - `ux_power_loans_active_student` on `power_loans(student_code) WHERE status IN ('ACTIVE', 'OVERDUE')`
  - `ux_power_loans_active_battery` on `power_loans(battery_unit_id) WHERE status IN ('ACTIVE', 'OVERDUE')` (`schema/V3`)
  - `ux_app_users_email_lower` on `app_users(LOWER(email)) WHERE email IS NOT NULL` (`schema/V13`)
- **Partial & Covering Indexes (`schema/V1` + `V3` + `V13`)**:
  - `idx_app_users_active_login` on `app_users(username) INCLUDE (password_hash, role, display_name, student_code, assigned_counter_id) WHERE enabled = TRUE`
  - `idx_app_users_role_id` on `app_users(role, id ASC)` & `idx_app_users_unverified_created` on `app_users(created_at ASC, id ASC) WHERE email_verified = FALSE` (`V13`)
  - `idx_user_refresh_tokens_user_active` (`user_id, expires_at DESC WHERE revoked_at IS NULL`) & `idx_user_refresh_tokens_family` (`family_id WHERE revoked_at IS NULL`)
  - `idx_password_reset_tokens_user_active` (`user_id, expires_at DESC WHERE used_at IS NULL`) & `idx_password_reset_tokens_expires_active` (`expires_at ASC WHERE used_at IS NULL`)
  - `idx_email_verification_tokens_user_active` (`user_id, expires_at DESC WHERE used_at IS NULL`) & `idx_email_verification_tokens_expires_active` (`expires_at ASC WHERE used_at IS NULL`) (`V13`)
  - `idx_desk_reports_status_created` on `desk_reports(status, created_at DESC, id DESC)`
  - `idx_power_holds_expiry` (`status = 'HELD'`), `idx_desk_sessions_autoreset` (`status = 'ACTIVE'`), `idx_power_loans_due` (`status = 'ACTIVE'`)
  - `idx_rooms_building_cover`, `idx_desks_room_cover`, `idx_counters_building_cover` (`INCLUDE` covering indexes for Index-Only Scans)
  - `idx_ai_conversations_user_updated` (`INCLUDE`), `idx_ai_messages_conv_created`, `idx_ai_usage_logs_created_cover` (`INCLUDE`), `idx_ai_usage_logs_role_created`, `idx_ai_usage_logs_provider_model_created`
- **Round 11 & Round 27 Performance Indexes (`schema/V5`, `schema/V23`)**:
  - `idx_outlet_ports_desk_cover` on `outlet_ports (desk_id, port_index) INCLUDE (outlet_type, status, id)`
  - `idx_power_loans_active_counter_checkout` on `power_loans (counter_id, checked_out_at DESC, id DESC) WHERE status IN ('ACTIVE', 'OVERDUE')`
  - `idx_power_holds_active_qr_lower` on `power_holds (LOWER(qr_payload)) WHERE status = 'HELD'`
  - `idx_building_floors_building_floor` on `building_floors (building_id, floor_number) INCLUDE (function_code, label_vi, label_en, label_ja, verified, source_ref)` (`schema/V23`)
  - `idx_rooms_upper_code` on `rooms (UPPER(code))` (`schema/V23`, verified `Index Scan` for `C7-614M` / `D3-5-101` / `B1-HOI-TRUONG`)
- **Verification**: Hot queries (`building_floors` topology join and `UPPER(code)` room lookup) and sweeper predicates pass `EXPLAIN (ANALYZE, BUFFERS)` against real PostgreSQL `18.7`.

### 7.4 Complete 22-Table Database ER Diagram (`schema/V1` + `V13` + `V19` + `V23`)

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

### 6.2 Vision AI Room Camera Endpoints (`Round 28`, Cookie-Only)

- **`GET /api/v1/rooms/{roomCode}/camera` -> `200 RoomCameraMetadataResponse` (`401` unauthenticated)**: Accepts `HttpOnly` session cookie `HUST_POWER_SESSION` only. Returns `roomCode`, `cameraCode`, `sourceKind` (`DEMO`), `isDemo`, `blurEnforced`, `enabled`, `healthStatus`, `loopDurationMs`, `loopEpochAt`, `serverNow`, `privacyNotice`, `disclaimerLabel` (`"Video minh họa"`), `streamUrl`, `eventsUrl`, and `overlays` with normalized `[0..1]` desk polygons (`polygonNormalized`), `visionStatus`, `effectiveStatus`, and `provenance` (`CAMERA` | `STUDENT` | `ADMIN` | `NONE`).
- **`GET /api/v1/rooms/{roomCode}/camera/stream` -> `200` / `206 Partial Content` (`video/mp4`)**: Cookie-only `HTTP Range` proxy (`Accept-Ranges: bytes`, `Cache-Control: private, no-store`; URL `?token=` parameters are ignored/rejected). Returns `503 Service Unavailable` (`VISION_UNAVAILABLE` / `VISION_NON_DEMO_REFUSED`) if disabled, vision is off, or a non-demo source lacks verified blur protection.
- **`GET /api/v1/rooms/{roomCode}/events` (`text/event-stream`, Cookie-Only)**: Room-scoped SSE feed emitting `vision-desk-update` and `camera-status-update` updates to `RoomCameraPanel` and `OutletMapWorkspace`.
- **`POST /api/v1/admin/cameras/{roomCode}/toggle` (`ROLE_ADMIN`, `403` for `STUDENT`/`STAFF`)**: Enables or disables a room camera (`{ "enabled": boolean }`), records an entry in `vision_audit_events`, and broadcasts `camera-status-update`.
- **Internal Ingestion `POST /api/v1/internal/vision/observations`** (`X-Vision-Secret` HMAC): Receives `D-FINE-N` detections, clamps `observedAt`/`confidence`, persists `vision_desk_states`, and computes fused occupancy with priority `MAINTENANCE` > `STUDENT` check-in > `CAMERA`.
- **Migrations `V25` & `V26`**: `schema/V25__r28_vision_cameras_and_desk_state.sql` creates `room_cameras`, `vision_desk_states`, and `vision_audit_events`; `seed/V26__r28_demo_camera_seed.sql` seeds demo camera `CAM-D4-201` on room `D4-201` with initial `UNKNOWN` states and an audit event.

---

**Related**: [Tech Stack Decisions](../TECH_STACK_DECISIONS.md) | [Design Direction](../DESIGN_DIRECTION.md) | [Round 3 Research Sources](../research/ROUND3_SOURCES.md)
