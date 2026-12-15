<!-- cspell:words Entra dfine onnxruntime onnx numpy pyyaml opencv ultralytics cpus PDPL opentelemetry Daether -->
# Hust Power (`hust-power-mvp`) — Tech Stack Decisions (`docs/TECH_STACK_DECISIONS.md`)

- **Verified Date**: `2026-12-12` (Round 28 Room Camera & Computer Vision Desk Occupancy `vision-service`, Flyway `V25`/`V26`, Cookie-Only Camera Stream, Room-Scoped SSE, and T0 3D Legibility Restoration)
- **Scope**: Round 1 Foundation + Round 2 Full MVP Phase 2 + Round 3–5 Overhaul & Auth Polish + **Round 6–24 AI Microservice, 3-Level Spatial Drill-Down w/ Floor Focus, WAI-ARIA Select & Verified Local HUST Auth** (Flyway two-folder odd/even layout `schema/V1..V19` + `seed/V2..V18` + `prod/V8`, `21` tables, zero-dependency JDK 25 SMTP + Sandbox mail in `JdkSmtpMailSender` / `PasswordResetMailService` / `EmailVerificationService` with `HUST_POWER_MAIL_MODE=sandbox|smtp|disabled` and strict `prod` sandbox suppression, `POST /api/v1/auth/verify-email`, `/resend-verification`, `/forgot-password` & `/reset-password` with `Bucket4j` limits, local-only `LOCAL` authentication with `@sis.hust.edu.vn` email verification, Python 3.12 FastAPI `ai-service` with authenticated-only `/chat`/`/history`/`/actions/confirm` `401 UNAUTHORIZED_STAFF` + `guest_chat_enabled=FALSE` + 9Router dynamic multi-key pool, non-blocking `BrandIntroSplash` + global `antiCaroGuard`, shared WAI-ARIA `<Select>`, authenticated-only sculpted 3D `AiRobotTrigger` + compact `AiAssistantDrawer` popup, `19` explicit SPA routes + `*` wildcard, `.env.example`, and E2E suite)
- **Brand vs Infrastructure Boundary**: User-facing product is **Hust Power**. Repository and Docker infrastructure identifiers are standardized to `hust-power` (`D:\GitHub\hust-power-mvp`, Compose `name: hust-power`, network `hust-power-net`, volumes `hust_power_pgdata`/`hust_power_m2_cache`, DB/user `hust_power`, cookies `HUST_POWER_SESSION` & `HUST_POWER_REFRESH`, and env vars `HUST_POWER_*`). Internal code-level technical identifiers remain unchanged for compatibility (`vn.edu.hust.powerlink`, `powerlink-backend`, API field `powerLinkEnabled`, CSS prefix `--pl-*`, `localStorage` `'powerlink.spatial.viewMode'`, and Flyway `schema/V1` + `seed/V2`).
- **Version Policy**: Latest stable, mutually compatible, non-`latest` pinned versions with permissive open-source runtime licenses and zero unapproved third-party dependencies in Round 3–24 (RFC 7519 HS256 JWT and SMTP/TLS mail transport use built-in JDK `javax.crypto.Mac`, `java.security.MessageDigest`, `java.net.Socket`/`SSLSocketFactory` + `SSLParameters` HTTPS endpoint identification + Base64 MIME in `JdkSmtpMailSender`, and Jackson 3).

---

## 1. Round 1 Core Stack & Pinned Versions (Preserved)

| Layer | Component | Pinned Version / Tag | Release Date | License | Official Source URL | Docker Hub Index SHA256 Digest / Registry |
| --- | --- | --- | --- | --- | --- | --- |
| **Database** | PostgreSQL | `postgres:18.7-alpine3.24` (`18.7`) | `2026-11-12` | PostgreSQL License | `https://www.postgresql.org/docs/18/` | `sha256:0115267ab5a509022df9319c77be365cef335adb71556c75f60f5360ee247e71` |
| **Backend Build** | Apache Maven + JDK 25 LTS | `maven:3.10.2-eclipse-temurin-25-alpine` | `2026-12-01` | Apache-2.0 / GPLv2-CPE | `https://hub.docker.com/_/maven` | `sha256:6b11edc062a0d1e745276f1dc1b62074f9216d3bf26d9588671cd04771c2a41b` |
| **Backend Runtime** | Eclipse Temurin JRE 25 LTS | `eclipse-temurin:25.0.5.1_2-jre-alpine-3.24` (`25.0.5.1+2`) | `2026-11-20` | GPLv2 with Classpath Exception | `https://adoptium.net/` | `sha256:69c2a26e9894016e274c880fa542956d005b3755f84db765145185e87405bd89` |
| **Backend Framework** | Spring Boot | `4.2.0` (Parent POM) | `2026-11-19` | Apache-2.0 | `https://spring.io/projects/spring-boot` | Maven Central (`org.springframework.boot:spring-boot-starter-parent:4.2.0`) |
| **ORM & JDBC** | Hibernate ORM / PostgreSQL JDBC | `7.4.15.Final` / `42.7.14` | Spring Boot `4.2.0` BOM | LGPL-2.1 / BSD-2-Clause | `https://hibernate.org/orm/`, `https://jdbc.postgresql.org/` | Managed by `spring-boot-dependencies:4.2.0` |
| **Node.js Runtime** | Node.js LTS ("Lithium") | `node:26.13.1-alpine3.24` (`26.13.1`) | `2026-11-11` | MIT | `https://nodejs.org/` | `sha256:6bd9ab43c0ec0190ca7b2d193906cb8b7edf6e7f4afa43ddeccd6452710bffb5` |
| **UI Library** | React & React DOM | `react@19.3.1`, `react-dom@19.3.1` | `2026-10-14` | MIT | `https://react.dev/` | npm Registry |
| **TypeScript** | TypeScript | `typescript@6.0.3` | `2026-04-16` | Apache-2.0 | `https://www.typescriptlang.org/` | npm Registry |
| **Frontend Build** | Vite + React Plugin | `vite@8.4.0`, `@vitejs/plugin-react@6.3.0` | `2026-11-26` / `2026-11-09` | MIT | `https://vite.dev/` | npm Registry |
| **Frontend Testing** | Vitest + Testing Library + jsdom | `vitest@5.1.2`, `@testing-library/react@16.3.3`, `jsdom@31.0.1` | `2026-11-25` | MIT | `https://vitest.dev/` | npm Registry |
| **SVG Optimizer** | SVGO | `svgo@4.1.0` | `2026-08-24` | MIT | `https://svgo.dev/` | npm Registry |
| **Frontend Serving** | Nginx Stable | `nginx:1.30.8-alpine3.24` (`1.30.8`) | `2026-11-23` | 2-clause BSD | `https://nginx.org/` | `sha256:8eb04fe3b385090e9aa02961f77398ad09b6bf33ab07f6669a5bb7acce22c0d3` |
| **Orchestration** | Docker Compose Spec | Compose Specification (`compose.yaml`, `name: hust-power` + `compose.prod.yaml`) | Rolling Spec | Apache-2.0 | `https://docs.docker.com/reference/compose-file/` | Docker Engine `29.10.1` |

### Additional Pinned Type Definitions (Round 1 npm `devDependencies`)

- `@types/react@19.3.3` (published `2026-11-25`, MIT)
- `@types/react-dom@19.3.0` (published `2026-09-09`, MIT)
- `@types/node@26.6.11` (MIT)

---

## 2. Round 2 Backend Dependencies & Static Lint Tooling

### 2.1 Round 2 Backend Runtime & Integration Test Dependencies

| Category | Maven Coordinates | Pinned / BOM Version | Release Date | License | Compatibility & Operational Notes |
| --- | --- | --- | --- | --- | --- |
| **Schema Migration** | `org.springframework.boot:spring-boot-starter-flyway` + `org.flywaydb:flyway-database-postgresql` | `4.2.0` + `12.11.0` (BOM-managed or `<flyway.version>12.11.0</flyway.version>`) | `2026-11-19` / `2026-07-10` | Apache-2.0 | Spring Boot 4.x modularized Flyway auto-config into `spring-boot-starter-flyway`; Flyway 10+ requires `flyway-database-postgresql` for PostgreSQL 18 dialect support. |
| **Input Validation** | `org.springframework.boot:spring-boot-starter-validation` | `4.2.0` | `2026-11-19` | Apache-2.0 | Jakarta Validation 3.1 / Hibernate Validator; integrates directly with `spring.mvc.problemdetails.enabled=true` for RFC 9457 `400` responses. |
| **Security & RBAC** | `org.springframework.boot:spring-boot-starter-security` + `org.springframework.boot:spring-boot-starter-security-test` (`test`) | `4.2.0` (Spring Security `7.2.0`) | `2026-11-19` | Apache-2.0 | Modular SB 4.x security starter & test starter. Protects `/api/v1/student/**` (+ aliases, `STUDENT`/`ADMIN`), `/api/v1/staff/**` (`STAFF`/`ADMIN`), `/api/v1/admin/**` (`ADMIN`), RFC 7519 HS256 JWT `HUST_POWER_SESSION` + `HUST_POWER_REFRESH` cookies + Bearer tokens, local verified HUST account authentication, CORS, `BCryptPasswordEncoder`, OWASP response headers. |
| **In-Memory Caching** | `org.springframework.boot:spring-boot-starter-cache` + `com.github.ben-manes.caffeine:caffeine` | `4.2.0` + `3.3.1` (BOM-managed or pinned) | `2026-11-19` / `2026-10-14` | Apache-2.0 | Caches low-churn topology/shift metadata (`@Cacheable` / `@CacheEvict`); supports SB 4.2 `spring.cache.caffeine.cache-mode=async`. |
| **Rate Limiting** | `com.bucket4j:bucket4j_jdk17-core` + `com.bucket4j:bucket4j_jdk17-caffeine` | `8.23.0` | `2026-11-23` | Apache-2.0 | Lock-free token bucket for JDK 17+ / Java 25 Virtual Threads backed by Caffeine. Note exact `_jdk17-` artifactIds (replaces legacy `bucket4j-core`). |
| **API Docs (OpenAPI)** | `org.springdoc:springdoc-openapi-starter-webmvc-ui` | `3.2.1` | `2026-11-21` | Apache-2.0 | Built on Spring Boot `4.2.0`, `swagger-core 3.0.0`, and Jackson 3 (`tools.jackson`). Behind Nginx reverse proxy set `server.request.header.forwarded.use-prefix=false` and `server.request.header.forwarded.strategy` (replaces deprecated `server.forward-headers-strategy`). Because Swagger UI uses inline scripts/styles conflicting with strict `CSP`, disable Swagger UI or scope a dedicated CSP in production and maintain static OpenAPI/API docs in `docs/*/03-api-and-database.md`. |
| **PostgreSQL Integration Tests** | `org.springframework.boot:spring-boot-testcontainers` (`test`) + `org.testcontainers:testcontainers-postgresql:2.0.5` (`test`) + `org.testcontainers:testcontainers-junit-jupiter:2.0.5` (`test`) | `4.2.0` + `2.0.5` | `2026-11-19` / `2026-04-20` | Apache-2.0 / MIT | **Testcontainers 2.0 & SB 4.2 Breaking Changes**: (1) Starter is `spring-boot-testcontainers` (not `spring-boot-starter-testcontainers`); (2) Testcontainers 2.0 renamed `postgresql` -> `testcontainers-postgresql` and `junit-jupiter` -> `testcontainers-junit-jupiter`; (3) Container class moved to non-generic `org.testcontainers.postgresql.PostgreSQLContainer` (no `<?>` type arg); (4) Use `RestTestClient` (`@AutoConfigureRestTestClient`) or `MockMvc` instead of deprecated `TestRestTemplate`. |

### 2.2 Round 2 Backend Lint & Static Analysis (JDK 25 / Classfile Major Version 69)

| Category | Maven Plugin & Engine Coordinates | Pinned Version | Release Date | License (Build-Time Only) | JDK 25 Compatibility & Gate Behavior |
| --- | --- | --- | --- | --- | --- |
| **Compiler Warnings** | `org.apache.maven.plugins:maven-compiler-plugin` | `3.16.0` | `2026-09-02` | Apache-2.0 | Full `<release>25</release>` support. Configured with `-Xlint:all`, `-Xlint:-processing`, `-Werror` so compiler warnings fail build cleanly. |
| **Config Metadata Processor** | `org.springframework.boot:spring-boot-configuration-processor` | `4.2.0` (`spring-boot-starter-parent`) | `2026-11-19` | Apache-2.0 | Compile-time YAML metadata generation (`target/classes/META-INF/spring-configuration-metadata.json`) configured strictly inside `maven-compiler-plugin` `<annotationProcessorPaths>` with zero runtime classpath impact; source: `https://spring.io/projects/spring-boot`. |
| **Style & Clean Code** | `org.apache.maven.plugins:maven-checkstyle-plugin` + `com.puppycrawl.tools:checkstyle` | `3.6.0` + `14.5.0` | `2024-10-22` / `2026-11-29` | Apache-2.0 / LGPL-2.1-or-later | Checkstyle `14.5.0` parses all Java 25 syntax (`_` unnamed patterns, modern switch/records). Configured via custom `config/checkstyle/checkstyle.xml` (`0` violations). |
| **Bytecode Bug Finder** | `com.github.spotbugs:spotbugs-maven-plugin` + `com.github.spotbugs:spotbugs` | `4.10.5.0` + `4.10.5` | `2026-10-13` / `2026-10-12` | Apache-2.0 / LGPL-2.1 | Uses ASM `9.11+` supporting **JDK 25 classfile major version 69** and fixes JDK 25 fat-jar scanning exceptions. Prevent `EI_EXPOSE_REP` via Java `record` DTOs, `Instant`, and `List.copyOf(...)`. |
| **Source Static Analysis** | `org.apache.maven.plugins:maven-pmd-plugin` + `net.sourceforge.pmd:pmd-java` | `3.28.0` + `7.30.0` | `2025-10-07` / `2026-11-27` | Apache-2.0 / BSD-style | PMD supports Java 25 from `7.16.0+`; `7.30.0` inspects unused code, complexity, error-prone, and multithreading rules (`0` violations in `mvn -B clean verify`). |

> **Licensing Note (Build-Time Only)**: Checkstyle (`LGPL-2.1-or-later`) and SpotBugs (`LGPL-2.1`) core engines run strictly as Maven build/verification plugins during `mvn verify` and are **never packaged** into the runtime Spring Boot executable JAR (`app.jar`). All runtime dependencies remain permissive (`Apache-2.0`, `MIT`, `BSD`, `PostgreSQL`, `GPLv2-CPE` / `LGPL` BOM standards).

---

## 3. Round 2 Frontend Dependencies & Lint Tooling (`react@19.3.1`, `typescript@6.0.3`, `vite@8.4.0`)

### 3.1 3D Spatial Engine, Choreographed Motion & Self-Hosted Fonts

| Category | npm Package | Pinned Version | Release Date (`npm view`) | License | Peer Dependencies & Compatibility Notes |
| --- | --- | --- | --- | --- | --- |
| **3D WebGL Core** | `three` + `@types/three` | `0.187.0` + `0.187.0` | `2026-10-30` | MIT | Exact 1:1 runtime & type definition parity; compatible with `typescript@6.0.3` (`moduleResolution: "bundler"`). Lazy-loaded chunk only; explicit `.dispose()` on unmount. |
| **React 3D Renderer** | `@react-three/fiber` | `9.8.2` | `2026-10-14` | MIT | `peerDependencies`: `react >=19 <19.4`, `react-dom >=19 <19.4`, `three >=0.156` (exact match for `react@19.3.1`). Wrapped in `ErrorBoundary` + `webglcontextlost` fallback directly to `'2d'` Blueprint (`CampusBlueprint2D` / `BuildingBlueprint2D` / `FloorBlueprint2D` / `RoomBlueprint2D`), keeping CSS isometric only for legacy unit-test coverage. |
| **Choreographed Motion** | `motion` | `14.14.0` | `2026-11-13` | MIT | `peerDependencies`: `react ^18.0.0 \|\| ^19.0.0`. Uses `motion/react` `<LazyMotion features={domAnimation}>` + `m` (`~5KB` vs `~43KB`) and `<MotionConfig reducedMotion="user">`. |
| **Self-Hosted Fonts (`vi`/`en`/Code)** | `@fontsource/be-vietnam-pro`, `@fontsource/inter`, `@fontsource/jetbrains-mono` | `5.3.0` | `2026-07-19` | OFL-1.1 | Bundled locally by Vite; removes external Google Fonts `<link>` so offline Docker and `CSP font-src 'self'` work seamlessly. Import selective weights (`400`, `500`, `600`, `700`). |
| **Self-Hosted Font (`ja`)** | `@fontsource-variable/noto-sans-jp` | `5.3.0` | `2026-07-19` | OFL-1.1 | **Footprint Tradeoff**: `@fontsource-variable/noto-sans-jp@5.3.0` (`~5.6 MB` unpacked, `5,598,279` bytes) with Vite `unicode-range` splitting is chosen over static `@fontsource/noto-sans-jp@5.3.1` (`~84.0 MB` unpacked, `84,039,732` bytes), paired with system CJK fallback `"Hiragino Sans", "Yu Gothic UI", "Meiryo", sans-serif` so `ja` renders crisply without bloating Docker layers. |

### 3.2 Frontend ESLint Flat Config Stack (`--max-warnings=0`)

| npm Package (`devDependencies`) | Pinned Version | Release Date (`npm view`) | License | Peer Dependencies & Compatibility Proof |
| --- | --- | --- | --- | --- |
| `eslint` + `@eslint/js` | `9.39.5` | `2026-07-10` | MIT | Required `9.x` line for clean resolution with `eslint-plugin-jsx-a11y@6.10.2`. |
| `typescript-eslint` | `8.74.0` | `2026-11-23` | MIT | `eslint: ^8.57.0 \|\| ^9.0.0 \|\| ^10.0.0`, `typescript: >=4.8.4 <6.1.0` (matches `typescript@6.0.3`). |
| `eslint-plugin-react-hooks` | `7.1.1` | `2026-04-17` | MIT | `eslint: ^3..^10`; enforces React 19 hooks rules cleanly. |
| `eslint-plugin-jsx-a11y` | `6.10.2` | `2024-10-26` | MIT | `eslint: ^3 \|\| ^4 \|\| ^5 \|\| ^6 \|\| ^7 \|\| ^8 \|\| ^9`; validates WCAG JSX accessibility rules. |

- **Why `eslint@10.x` was rejected**: `eslint@10.x` fails `npm install` (`ERESOLVE`) because `eslint-plugin-jsx-a11y@6.10.2` (latest published release) caps peer `eslint` at `^9`. Pinning `eslint@9.39.5` + `@eslint/js@9.39.5` installs cleanly without `--legacy-peer-deps`.
- **Why `typescript@7.0.2` was rejected**: `typescript-eslint@8.74.0` requires `typescript < 6.1.0`, so `typescript@6.0.3` remains pinned.

### 3.3 Round 10 QR Workspace Packages & Cross-Validation Tooling

Root npm workspaces (`"workspaces": ["packages/*", "frontend"]`) unify lockfile resolution in root `package-lock.json` while keeping `e2e/` isolated. Both internal QR packages ship **zero runtime `dependencies`**:

| Category | npm Package | Pinned Version | Release Date (`npm view`) | License | Source URL & Compatibility Notes |
| --- | --- | --- | --- | --- | --- |
| **In-House QR Encoder** | `@hust-power/qr-encoder` | `1.0.0` | Local workspace (`2026-12-04`) | MIT | Pure TypeScript ISO/IEC 18004 encoder (Versions 1–40, L/M/Q/H, Numeric/Alphanumeric/UTF-8 Byte, GF(256) `0x11D` Reed-Solomon, 8 masks + ISO penalty rules, merged SVG path, `quietZone >= 4`); `0` runtime dependencies. |
| **In-House QR Decoder** | `@hust-power/qr-decoder` | `1.0.0` | Local workspace (`2026-12-04`) | MIT | Native `BarcodeDetector` fast path + pure TypeScript ISO/IEC 18004 decoder (adaptive local + global luminance threshold + 3x3 smoothed + 2x upscale + inverted contrast, `1:1:3:1:1` finder triplet localization, alignment + 4-point perspective transform, BCH format/version, GF(256) Reed-Solomon error correction); `0` runtime dependencies (passed `Server/1c4eff571bc89b96c2d9.jpg` -> `"20235776"`, round-trips, cross-validation, and camera stress suite without fallback). |
| **Cross-Validation Reference (`devDependencies`)** | `qrcode` + `@types/qrcode` | `1.5.4` + `1.5.6` | `2024-08-05` / `2025-10-24` | MIT | `https://github.com/soldair/node-qrcode` — test-only (`devDependencies`) generator verifying `@hust-power/qr-decoder` compatibility against an independent encoder. |
| **Cross-Validation Reference (`devDependencies`)** | `jsqr` | `1.4.0` | `2021-04-24` | Apache-2.0 | `https://github.com/cozmo/jsQR` — test-only (`devDependencies`) verifier confirming `@hust-power/qr-encoder` matrices scan cleanly across modes, EC levels, masks, and Versions 1–40. |

---

## 4. Autonomous Architectural Decisions (Round 2–5)

### 4.1 Unified Authentication, RFC 7519 JWT, Verified HUST Registration & Explicit SPA Routing (`Round 3`–`Round 24`)

- **Round 24 Decision (Local-Only Sign-In)**: Microsoft sign-in was removed in Round 24 because HUST Entra ID credentials are unavailable; local accounts (`studentCode | username | email` + password) with `@sis.hust.edu.vn` email verification are the only sign-in method. Former `/api/v1/auth/microsoft*` endpoints are permanently removed and return `404 application/problem+json` (`RESOURCE_NOT_FOUND`) on both `GET` and `POST`, while `must_set_password` + `POST /api/v1/auth/setup-password` remain intact for `LOCAL` accounts that do not yet have a usable password hash.
- **Public Read & Auth Entry Routes**: `GET /api/health`, `GET /actuator/health`, `GET /api/v1/topology/**`, `GET /api/v1/rooms/**`, `GET /api/v1/counters/**`, `GET /api/v1/shifts/current`, `GET /api/v1/auth/providers`, `GET /api/v1/auth/session`, plus `POST /api/v1/auth/{login,register,verify-email,resend-verification,forgot-password,reset-password,refresh,logout,staff-login}`.
- **RFC 7519 3-Part HS256 JWT, Refresh Rotation & Persistent DB Revocation (`TokenService`, `RefreshTokenService`, `BearerAuthFilter`)**:
  - Zero new Maven dependencies: `TokenService` signs and verifies standard 3-part RFC 7519 `HS256` JWTs (unpadded Base64url per RFC 7515) using JDK `javax.crypto.Mac` (`HmacSHA256`) and Jackson 3 (`JsonMapper`) with claims `iss` (`HUST_POWER_JWT_ISSUER=hust-power`), `sub`, `iat`, `exp`, `jti`, `role`, `ver` (`tokenVersion >= 1`), `type` (`access` | `refresh`), `counterCode`, `studentCode`, `displayName`, `mustSetPassword`, and `seq`.
  - `POST /api/v1/auth/login` verifies `app_users` (and legacy `staff_users` fallback) via `BCryptPasswordEncoder(10)`, issues an access JWT (`HUST_POWER_JWT_ACCESS_TTL_MINUTES=15`, `HUST_POWER_SESSION` `HttpOnly; Path=/`) and a refresh JWT (`HUST_POWER_JWT_REFRESH_TTL_DAYS=7`, `HUST_POWER_REFRESH` `HttpOnly; Path=/api/v1/auth`), persists the SHA-256 hash of the refresh token in `user_refresh_tokens` (`family_id`, `expires_at`), and returns `{ token, expiresAt, user }` (10-field `AuthUserView`) with `Cache-Control: no-store`.
  - `POST /api/v1/auth/refresh` rotates refresh tokens (`rotateRefreshToken` in `RefreshTokenService` using `REQUIRES_NEW` isolation + `FOR UPDATE`) and revokes the entire `family_id` on replay/reuse detection.
  - `POST /api/v1/auth/logout` revokes the refresh family, increments `app_users.token_version` (invalidating all outstanding access/refresh tokens for that user across instances), revokes `jti` in Caffeine, and clears both `HUST_POWER_SESSION` and `HUST_POWER_REFRESH` (`204 No Content`).
  - `GET /api/v1/auth/me` and `BearerAuthFilter` re-validate `enabled`, `role`, and `token_version` directly against PostgreSQL on protected requests.
  - **Fail-Fast `prod` Guardrails**: `TokenService` fails startup if `SPRING_PROFILES_ACTIVE=prod` lacks `HUST_POWER_AUTH_SECRET` (`>= 32` chars). `StaffBootstrapInitializer` fails startup in `prod` if `admin_hust` remains in `!BOOTSTRAP_PENDING!` state without `HUST_POWER_ADMIN_PASSWORD`, and disables pending demo accounts whenever `HUST_POWER_DEMO_SEED_AUTH_ENABLED=false`.
- **Verified HUST Quick Registration & Password Setup (`AuthController`, `EmailVerificationService`, `AuthService`)**:
  - `POST /api/v1/auth/register` validates `@HustStudentCode` (`^20[1-3][0-9]{5}$`) + allow-listed school email domain (`HUST_POWER_ALLOWED_EMAIL_DOMAINS`, default `sis.hust.edu.vn`, returning `400 INVALID_HUST_EMAIL_DOMAIN` otherwise) + matching student-code suffix in the email local part (`EMAIL_STUDENT_CODE_MISMATCH`), creates/takes over an unverified `ROLE_STUDENT` account (`email_verified=FALSE`, `auth_provider='LOCAL'`, `BCrypt`, `displayName` `2..120`, checks duplicates with uniform anti-enumeration `201`), stores a SHA-256 verification token in `email_verification_tokens` (`HUST_POWER_EMAIL_VERIFICATION_TTL_HOURS=24`), and returns `201 Created` (`{ pendingVerification: true, studentCode, emailMasked, deliveryMode, sandboxPreviewToken, expiresInHours, message }`) without issuing session cookies until verified.
  - `POST /api/v1/auth/verify-email` & `POST /api/v1/auth/resend-verification`: Prefetch-safe POST verification checks single-use token (`400 EMAIL_VERIFICATION_INVALID`), marks `email_verified=TRUE`, and allows login (while unverified password logins return `403 EMAIL_NOT_VERIFIED`).
  - `GET /api/v1/auth/providers` exposes `{ registrationEnabled, demoQuickLoginEnabled, avatarUploadEnabled, allowedEmailDomains }`.
  - `POST /api/v1/auth/setup-password` (Authenticated) sets a local BCrypt password (`8..100` chars) for `LOCAL` accounts flagged `must_set_password=TRUE`, clears `must_set_password=FALSE`, increments `token_version`, revokes prior refresh tokens, and issues a fresh JWT pair.
- **Forgot / Reset Password & Zero-Dependency JDK 25 Mail (`PasswordResetController`, `PasswordResetService`, `PasswordResetMailService`, `JdkSmtpMailSender`)**:
  - `POST /api/v1/auth/forgot-password`: Accepts `{ identifier }` (username, `studentCode`, or case-insensitive email), silently skips unverified email accounts while returning a uniform anti-enumeration `200 OK` response (`{ accepted: true, expiresInMinutes: 15, deliveryMode, sandboxPreviewCode, message }`), and creates an 8-character single-use `15`-minute code stored as SHA-256 in `password_reset_tokens` inside a short `REQUIRES_NEW` transaction *before* opening any SMTP socket. `sandboxPreviewCode` is strictly `null` whenever `SPRING_PROFILES_ACTIVE=prod` or `HUST_POWER_MAIL_MODE != sandbox`.
  - `JdkSmtpMailSender` (zero new Maven dependencies): Pure JDK 25 `Socket` / `SSLSocketFactory` SMTP client supporting implicit TLS (`465`) and mandatory `STARTTLS` (`587`, refusing plaintext downgrade) with `SSLParameters.setEndpointIdentificationAlgorithm("HTTPS")`, `AUTH PLAIN`/`AUTH LOGIN`, RFC 2047 UTF-8 Base64 subjects, MIME Base64 body + SMTP dot-stuffing, and `\r`/`\n`/`\0` injection guards; failed SMTP delivery revokes the issued token in a separate `REQUIRES_NEW` transaction and returns `503 MAIL_DELIVERY_FAILED`.
  - `POST /api/v1/auth/reset-password`: Validates `{ identifier, code, newPassword }` (preserving whitespace in `newPassword`, rejecting NUL bytes), compares SHA-256 hashes in constant time (`MessageDigest.isEqual`) inside `REQUIRES_NEW` with a `5`-attempt lockout (`attempts >= max_attempts` -> `used_at`), updates `BCrypt`, clears `must_set_password`, keeps `auth_provider = LOCAL`, increments `token_version`, revokes all `user_refresh_tokens` and in-memory tokens, and returns `400 INVALID_RESET_CODE` on invalid/expired/exhausted codes.
- **CORS & Cookie Hardening (`SecurityConfig`, `PowerlinkSecurityProperties`)**:
  - `CorsConfigurationSource` configures `/api/**` from `HUST_POWER_CORS_ALLOWED_ORIGINS` (`allowCredentials=true`, explicit methods/headers/exposed headers `ETag`, `Retry-After`, `X-RateLimit-Remaining`). Cookie `Secure` (`HUST_POWER_COOKIE_SECURE=auto|true|false`) and `SameSite` (`HUST_POWER_COOKIE_SAME_SITE=Lax`) adapt automatically between local HTTP and VPS HTTPS.
- **Strict RBAC Separation**:
  - **Student Actions** (`/api/v1/student/desks/**`, `/api/v1/student/holds/**`, `/api/v1/student/loans/**`, `/api/v1/student/active-desk`, `/api/v1/student/lending-status`, plus legacy `/api/v1/desks/**`, `/api/v1/holds/**`, `/api/v1/loans/**`, `/api/v1/students/**`): require `ROLE_STUDENT` or `ROLE_ADMIN` (`401` unauthenticated, `403` `ROLE_STAFF` or IDOR mismatch).
  - **Counter Staff Terminal** (`/api/v1/staff/**`: `GET /loans`, `GET /holds`, `GET /counters/{id}/units`, `PATCH /counters/{id}/units/{unitId}`, `POST /loans/checkout`, `POST /loans/{id}/return`, `POST /loans/{id}/swap`, `POST /counters/{id}/restock`): requires `ROLE_STAFF` (strictly counter-scoped to `assignedCounterId`) or `ROLE_ADMIN` (`403` for `ROLE_STUDENT` or cross-counter scope violation).
  - **Admin Console** (`/api/v1/admin/**`: `GET /overview`, `GET /buildings`, `PATCH /buildings/{buildingCode}`, `GET /users`, `POST /users`, `PATCH /users/{id}`, `GET /reports`, `PATCH /reports/{id}`, `GET/PATCH /lending-settings`): requires `ROLE_ADMIN` only (`403` for `ROLE_STUDENT`/`ROLE_STAFF`), enforcing `409 DUPLICATE_USER` and last-admin protection (`409 INVALID_STATE_TRANSITION`).
- **Native History API SPA Router (`frontend/src/router/`, Zero New Dependencies)**:
  - Hand-built History API router (`RouterContext`, `Routes`, `RoleGuard`, `Link`, `matchRoute`, `sanitizeNextPath`) avoids adding `react-router-dom` while supporting `19` explicit path routes (`/`, `/login`, `/verify-email`, `/forgot-password`, `/map`, `/map/:buildingCode`, `/map/:buildingCode/floor/:floorNumber`, `/map/:buildingCode/:roomCode`, `/lending`, `/staff`, `/staff/terminal`, `/admin`, `/admin/overview`, `/admin/buildings`, `/admin/users`, `/admin/reports`, `/admin/ai`, `/403`, `/404`, plus `*` wildcard), `popstate` Back/Forward sync, and `?next=` open-redirect sanitization.
- **Seeded Demo Accounts & Pre-Deploy Auth Hygiene (`seed/V2__seed_initial_data.sql`)**: Consolidating prior `V1`–`V9` baselines, `seed/V2` sets all `6` students (`20235768`, `20225678`, `20219999`, `20235769`, `20215432`, `20245123`), `5` counter staff (`staff_d9`, `staff_tc`, `staff_d4`, `staff_tqb3`, `staff_tqb4`) + `counter_staff`, and `admin_hust` to `!BOOTSTRAP_PENDING!` (`token_version = 1`, zero static BCrypt hashes). `StaffBootstrapInitializer` hydrates passwords strictly from `.env` (`HUST_POWER_STUDENT_PASSWORD` when `HUST_POWER_DEMO_SEED_AUTH_ENABLED=true`, `HUST_POWER_STAFF_PASSWORD`, `HUST_POWER_ADMIN_PASSWORD`), and `matchesUsableHash(...)` rejects `!BOOTSTRAP_PENDING!` cleanly (`401`) without `BCryptPasswordEncoder` warnings. `schema/V1__init_schema.sql` & `seed/V2` provision `ai_config` (`orcarouter_model`, `orcarouter_model_fallback`, `'orcarouter'` in `ai_config_primary_provider_check`, and `guest_chat_enabled BOOLEAN NOT NULL DEFAULT FALSE`).

### 4.2 High-Load Java 25 Virtual Threads, Bounded HikariCP, Caching & Compression

- **Virtual Threads**: `spring.threads.virtual.enabled=true` backed by Java 25 JEP 491 (no monitor pinning during JDBC handoffs). No artificial `Thread.sleep` or CPU throttling.
- **Bounded HikariCP Pool**: Sized strictly to DB capacity via `(DB_CPU_Cores * 2) + Effective_Spindle_Count`: `maximum-pool-size: 16`, `minimum-idle: 4` (`application.yml` default, overridden to `16` in `compose.yaml` via `HIKARI_MINIMUM_IDLE:-16`), `connection-timeout: 3000`, `spring.jpa.open-in-view=false`, and `leak-detection-threshold: 5000` in dev/test.
- **Caching, ETag & Compression**:
  - **Caffeine** (`@Cacheable` / `@CacheEvict`) caches low-churn topology (`buildings`, `shifts`, static room blueprints) with short TTLs and explicit eviction on mutations.
  - **`ShallowEtagHeaderFilter`** registered on `/api/v1/**` GET routes emits `ETag` and serves `304 Not Modified`.
  - **Compression & DTO Projections**: `server.compression.enabled=true` (Spring Boot) + `gzip on` (Nginx). All repositories return DTO projections or `@EntityGraph` fetches — zero direct JPA entity serialization and zero N+1 queries.

### 4.3 PostgreSQL 18.7 Concurrency, Indexing & Flyway Discipline

- **Two-Folder Odd/Even Flyway Layout (`schema/V1` + `seed/V2`)**: Flyway (`12.11.0`) is configured via `spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed` with `spring.jpa.hibernate.ddl-auto=validate`:
  - `backend/src/main/resources/db/migration/schema/V1__init_schema.sql` (**odd versions `V1, V3, V5...` = DDL only**): Consolidated DDL for all `20` tables (`buildings`, `rooms`, `desks`, `outlet_ports`, `class_shifts`, `desk_sessions`, `desk_reports`, `lending_counters`, `battery_units`, `power_holds`, `power_loans`, `staff_users`, `app_users`, `user_refresh_tokens`, `password_reset_tokens`, `ai_config` with `guest_chat_enabled BOOLEAN NOT NULL DEFAULT FALSE`, `rtk_stats`, `ai_conversations`, `ai_messages`, `ai_usage_logs`), all `CHECK`/`UNIQUE`/`FK` constraints, and `27` explicit indexes (including Partial and Covering `INCLUDE` indexes), followed by `schema/V3__hardening_constraints.sql` adding partial unique index `ux_power_loans_active_battery` (`28` indexes total) and `5` time-order `CHECK` constraints (`chk_class_shifts_time_order`, `chk_desk_sessions_time_order`, `chk_power_holds_time_order`, `chk_power_loans_time_order`, `chk_user_refresh_tokens_time_order`).
  - `backend/src/main/resources/db/migration/seed/V2__seed_initial_data.sql` (**even versions `V2, V4, V6...` = DML only**): Consolidated seed data preserving all `V2`–`V9` final state (`14` buildings with `4` active, `5` shifts, `17` rooms, `287` desks with `extension_cord_recommended = TRUE` on `CENTER_NO_OUTLET`, `288` outlet ports, `1` active desk session, `5` counters with `TQB-T4 = 0/10`, `46` battery units, `1` `staff_users` + `13` `app_users` `!BOOTSTRAP_PENDING!`, `3` holds, `4` loans, `4` desk reports, `ai_config(id=1, guest_chat_enabled=FALSE)`, `rtk_stats(id=1)`).
  - Post pre-deploy `V1`/`V2` consolidation, all created/applied migrations (`V1`–`V17` and `prod/V8`) remain strictly immutable; new schema DDL migrations append odd versions (`V5`, `V7`, `V9`, `V11`, `V13`, `V15`, `V17`, `V19` in `schema/`) and new seed/backfill DML migrations append even versions (`V4`, `V6`, `V10`, `V14`, `V18` in `seed/`). In Round 24, `seed/V18__cleanup_microsoft_auth_data.sql` (DML only) converts any legacy external-provider rows to `'LOCAL'` (preserving `email_verified`) and clears `microsoft_pending_challenges`, while `schema/V19__drop_microsoft_auth_schema.sql` (DDL only) drops `microsoft_pending_challenges`, `ux_app_users_microsoft_identity`, `chk_app_users_microsoft_pair`, `microsoft_tid`, and `microsoft_oid`, and enforces `chk_app_users_auth_provider CHECK (auth_provider IN ('LOCAL'))` (`21` tables total).
- **Race-Free Inventory & Seat Mutations (Zero TOCTOU)**:
  - Atomic conditional `UPDATE ... SET available_batteries = available_batteries - 1 WHERE id = :counterId AND available_batteries > 0 RETURNING ...` (and equivalent `free_ports >= :requestedPorts`) under `READ COMMITTED`, backed by DB `CHECK (>= 0)`.
  - Scheduled sweepers (5-minute hold expiry, end-of-shift desk auto-reset) claim batches with `SELECT ... FROM ... WHERE ... ORDER BY id ASC LIMIT :batchSize FOR UPDATE SKIP LOCKED`.
  - Multi-row transactions (battery swap, hold-to-loan conversion) lock rows deterministically (`ORDER BY id ASC`) to prevent deadlocks.
- **Indexes & Session Guardrails**: Partial indexes (`WHERE status IN ('HELD', 'ACTIVE')`, `WHERE active = TRUE`) and Covering `INCLUDE (...)` indexes verified via `EXPLAIN (ANALYZE, BUFFERS)`. Transactions remain strictly local to DB work with PostgreSQL session guardrails (`idle_in_transaction_session_timeout = 15s`, `lock_timeout = 3s`).

### 4.4 Rate Limiting, Anti-Abuse & OWASP Security Headers

- **Rate Limiting (`Bucket4j` + `Caffeine`)**: Token buckets keyed by client IP and `studentCode` protect write and auth endpoints (`BucketGroup.PASSWORD_RESET` enforces `15` req/`60s` per IP across `/forgot-password` and `/reset-password`), returning RFC 9457 `429 Too Many Requests` (`ProblemDetail` with invariant `code: "RATE_LIMIT_EXCEEDED"`) plus `Retry-After` and `X-RateLimit-Remaining`.
- **Domain Anti-Abuse Caps**: Partial unique indexes enforce at most `1` active hold/loan and `1` active desk session per `studentCode`.
- **OWASP HTTP Headers**: Emitted by both Spring Security and `frontend/nginx.conf`: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, and `Content-Security-Policy` (`default-src 'self'`, `font-src 'self'`, `img-src 'self' data: blob:`, `connect-src 'self'`).

### 4.5 HUST Shift State Machine (`java.time.Clock`, `Asia/Ho_Chi_Minh`)

All time-dependent shift resolution, auto-reset sweeps, and countdowns inject `java.time.Clock` normalized to `ZoneId.of("Asia/Ho_Chi_Minh")` (`ICT`, UTC+7). The 24-hour cycle partitions into non-overlapping half-open `[start, end)` intervals aligning HUST's 12 daily periods (`4` class shifts + midday/evening self-study) with deterministic `active` and `BETWEEN_SHIFTS` states:

| Time Window `[start, end)` (ICT) | `code` | `active` | `nextShiftCode` | Sweeper & `/api/v1/rooms` Fallback Behavior |
| --- | --- | --- | --- | --- |
| `06:45 – 09:15` | `CA_1` | `true` | `CA_2` | Regular morning shift 1 (Periods 1–3). |
| `09:15 – 09:20` | `BETWEEN_SHIFTS` | `false` | `CA_2` | Triggers `CA_1` desk auto-reset sweep (`SKIP LOCKED`); UI previews `CA_2`. |
| `09:20 – 11:50` | `CA_2` | `true` | `SELF_STUDY` | Regular morning shift 2 (Periods 4–6). |
| `11:50 – 12:30` | `SELF_STUDY` | `true` | `CA_3` | Midday break / self-study; resets `CA_2` lecture desks while keeping `TQB` / open study desks active. |
| `12:30 – 15:00` | `CA_3` | `true` | `CA_4` | Regular afternoon shift 3 (Periods 7–9). |
| `15:00 – 15:05` | `BETWEEN_SHIFTS` | `false` | `CA_4` | Triggers `CA_3` desk auto-reset sweep; UI previews `CA_4`. |
| `15:05 – 17:35` | `CA_4` | `true` | `SELF_STUDY` | Regular afternoon shift 4 (Periods 10–12). |
| `17:35 – 17:45` | `BETWEEN_SHIFTS` | `false` | `SELF_STUDY` | Triggers `CA_4` lecture desk auto-reset sweep; UI previews evening `SELF_STUDY`. |
| `17:45 – 21:30` | `SELF_STUDY` | `true` | `CA_1` | Evening library & self-study window (`TQB` T3–T5 & open study rooms). |
| `21:30 – 06:45` (overnight) | `BETWEEN_SHIFTS` | `false` | `CA_1` | Triggers end-of-day reset at `21:30`. When `GET /api/v1/rooms` omits `shiftCode` during any `BETWEEN_SHIFTS` window, the API automatically resolves availability against `nextShiftCode` (`CA_1` overnight) and sets `previewNextShift: true` so evening/night demos stay richly populated. |

### 4.6 Standard Docker Ports, Internal DB Exposure, VPS Overlay & Container Ergonomics

- **Compose Project Name**: Fixed `name: hust-power` in `compose.yaml` (`hust-power-net`, volumes `hust_power_pgdata` & `hust_power_m2_cache`, omitting deprecated `version:` key).
- **Standard Local Ports & Production DB Isolation**: Local `compose.yaml` publishes `${POSTGRES_PORT:-5432}:5432` so local tools (e.g. pgAdmin 4) can connect directly on `localhost:5432`, while `compose.prod.yaml` applies `ports: !reset []` + `expose: ["5432"]` so VPS PostgreSQL remains strictly internal.
- **Standard Defaults (`.env.example`)**: `FRONTEND_PORT=3000`, `FRONTEND_DEV_PORT=5173`, `BACKEND_PORT=8080`, `BACKEND_DEV_PORT=8081`, `AI_SERVICE_PORT=8000`, `AI_SERVICE_DEV_PORT=8001`, `POSTGRES_PORT=5432`, plus Mail/SMTP (`HUST_POWER_MAIL_MODE=disabled`, opt-in `sandbox`), verified HUST email policy (`HUST_POWER_ALLOWED_EMAIL_DOMAINS=sis.hust.edu.vn`, `HUST_POWER_EMAIL_VERIFICATION_TTL_HOURS=24`), and base AI provider keys (`GROQ_API_KEY`, `OPENROUTER_API_KEY`, `ORCAROUTER_API_KEY`) with dynamic forwarding in `compose.yaml` (`*_API_KEY` & `*_API_KEYS`, keeping `SMTP_*` isolated from `ai-service`).
- **Production VPS Overlay & Ops (`compose.prod.yaml`, `infra/nginx/vps-tls.conf`, `scripts/`)**: `compose.prod.yaml` applies `ports: !reset []` on `db`, `backend`, `ai-service`, and `frontend` (keeping `db` internal via `expose: ["5432"]`) so nothing binds publicly to `0.0.0.0`, switches `backend` to `SPRING_PROFILES_ACTIVE=prod` (`HUST_POWER_COOKIE_SECURE=true`, `HUST_POWER_DEMO_SEED_AUTH_ENABLED=false`, `HUST_POWER_MAIL_MODE: ${HUST_POWER_PROD_MAIL_MODE:-smtp}`), and runs `tls-proxy` (`nginx:1.30.8-alpine3.24`, HTTP->HTTPS 301, TLS 1.2/1.3, HSTS, ACME webroot). `scripts/backup-db.sh` (`pg_dump -Fc` + `.sha256`) and `scripts/restore-db.sh` (`--yes` + checksum check + `pg_restore --single-transaction`) provide deterministic database operations.
- **JVM Container Ergonomics**: `-XX:MaxRAMPercentage=75.0 -XX:+UseG1GC` via `JAVA_TOOL_OPTIONS` with zero artificial CPU/RAM throttling.
- **Maven HTTP 429 & CI Docker BuildKit Caching (Round 28E)**: `backend/.mvn/maven.config` (copied into `backend/Dockerfile` before `pom.xml` with `.mvn/` removed from `backend/.dockerignore`) tunes Maven Resolver `2.0.26` transport (`-Daether.transport.http.retryHandler.count=8`, `interval=5000`, `intervalMax=60000`, `serviceUnavailable=429,502,503,504`, `maxConnectionsPerRoute=8`) to absorb transient Maven Central CDN rate limits (`HTTP 429`). Both `mvn -B dependency:go-offline` and `mvn -B clean package` share `RUN --mount=type=cache,target=/root/.m2/repository,sharing=locked` without `# syntax=` external image pulls, and `.github/workflows/ci.yml` (`docker-build`) uses `docker/setup-buildx-action@v4.4.1` + `docker/bake-action@v7.5.0` (`load: true`, `*.cache-from=type=gha`, `*.cache-to=type=gha,mode=max`) over `compose.yaml` + `compose.prod.yaml`.

### 4.7 Frontend Bundling, Minimalist UX, Anti-Caro Policy, Kinetic Splash, Dual 2D/3D Spatial & E2E Decisions

- **CSP-Compliant Static Font Emission**: `frontend/vite.config.ts` sets `build.assetsInlineLimit: 0` so all `@fontsource/*` font assets emit as `182` static `.woff2` files under `/assets/`, eliminating `data:font/` URIs blocked by `Content-Security-Policy: font-src 'self'`.
- **Minimalist UX & Auth Flows (`F9`–`F11`, Round 24)**: `HeaderBar` consolidates profile/health/guide/legend/sign-out into an Account/Utility Menu (`HealthBadge` surfaced on the bar only when `down`), pairs a compact `LanguageSwitcher` dropdown (`VI`/`EN`/`JA`) with a `ThemeToggle` icon `role="switch"`, workspace dropdowns standardize on shared WAI-ARIA `<Select>`, and `/login` presents a clean single-provider production card (`[Sign In | Quick Register]` enforcing MSSV `^20[1-3][0-9]{5}$` + `@sis.hust.edu.vn` email verification via `/verify-email`, subtle `"Forgot password?"` link inside `.pl-auth-label-row` flush-right with the Password label routing to `/forgot-password`, student-only placeholders across `vi`/`en`/`ja` with zero quick-demo autofill UI or internal handles) plus the mandatory non-dismissible `PasswordSetupModal` when `mustSetPassword: true`.
- **Non-Blocking Kinetic Splash & Mandatory Anti-Caro Guard**: `BrandIntroSplash` uses `HustPowerLogo variant="splash"` (`128x128` SVG, `motion/react` reveal, `DEFAULT_SPLASH_HOLD_MS=2700`, `NATURAL_EXIT_MS=320`, `pointer-events: none`, `aria-hidden="true"`, no skip button, hidden via `return null` under `prefers-reduced-motion: reduce`) with zero progress bar, zero badge, zero halo SVG, and zero corner brackets. Global CSS/SVG/3D prohibits caro, checkerboard, dot-grid, and graph-paper backgrounds (`antiCaroGuard.test.ts` verified across all stylesheets/templates, preserving 45-degree color-blind hatch, 3D glass mullions, chart dashed lines, and CSS `display: grid`).
- **Dual 2D Architectural Blueprint + Realistic HUST 3D & `'2d'` WebGL Fallback**: `SpatialStage` supports `'3d'` (default, `localStorage` `'powerlink.spatial.viewMode'`) and `'2d'` across the 3-level drill-down with Level 2 Floor Focus (`CampusBlueprint2D`, `BuildingBlueprint2D`, `FloorBlueprint2D`, `RoomBlueprint2D` alongside `CampusScene3D`, `BuildingCutaway3D`, `FloorPlanWorld3D`, `RoomBlueprint3D`) with `dvh` `.pl-spatial-canvas-host` heights and `computeBoundingBoxCameraFit`. Automatic WebGL absence, `ErrorBoundary`, or `webglcontextlost` recovery falls back directly to `'2d'` with a `Retry 3D` trigger. Zero `<gridHelper>` and zero checkered CSS backgrounds are permitted.
- **Full-Stack Verification Footprint**: Backend `113` unit tests + `66` Testcontainers PostgreSQL 18.7 integration tests, AI Service `76` pytest tests (`5` files), Frontend `35` Vitest files (`253` tests), and Opaque-Box E2E `39` files (`288` tests: `9` Infra Smoke + `104` Tier 1 + `109` Tier 2 + `24` Tier 3 + `17` Tier 4 + `25` Tier 5).

### 4.8 Full-Stack Architecture, Gateway, Security & AI Stack Diagram

```mermaid
flowchart TB
  subgraph Client["Browser Runtime - React 19.3.1 / TypeScript 6.0.3 / Vite 8.4.0"]
    Splash["BrandIntroSplash z-95 - Kinetic HustPowerLogo 128x128"]
    Router["Native History API Router - 19 Explicit Routes + *"]
    Spatial["Lazy R3F 3D 3-Level + Floor Focus + 2D Fallback"]
    RobotUI["Auth-Only AiRobotTrigger -> Compact AiAssistantDrawer z-55"]
  end

  subgraph Edge["Edge Reverse Proxy - Nginx 1.30.8-alpine3.24"]
    TLS["compose.prod.yaml tls-proxy :80/:443 HSTS or Local :3000/:80"]
    Static["/ & /assets/* - 182 static .woff2 + gzip + immutable cache"]
  end

  subgraph Core["Spring Boot 4.2.0 Core :8080 - Java 25 Virtual Threads"]
    SecChain["TraceMethod -> NoStore -> Bucket4j RateLimit -> BearerAuth -> ShallowETag"]
    Domain["Topology / Outlet / Lending / Admin / Auth JWT + Email Verification + SMTP"]
    Sweepers["3 Scheduled Sweepers + TokenCleanup - FOR UPDATE SKIP LOCKED"]
  end

  subgraph AI["Python 3.12 FastAPI ai-service :8000"]
    ReAct["ReAct Orchestrator + RTK Compressor + 3-Role Auth RBAC"]
    Router9["9Router 6-Tier Dynamic Pool - _collect_provider_keys"]
    Confirm["HMAC-SHA256 pendingAction Confirm + Caller JWT Forward"]
  end

  subgraph Data["PostgreSQL 18.7-alpine3.24 :5432 - SCRAM-SHA-256"]
    PG[("21 Tables, 28+ Indexes - V1..V19 + prod/V8 - HikariCP max 16")]
  end

  Client -->|"HTTP / HTTPS + SSE"| TLS
  TLS -->|"try_files"| Static
  TLS -->|"/api/v1/ai/* proxy_buffering off"| ReAct
  TLS -->|"/api/* & /actuator/health"| SecChain
  SecChain --> Domain
  Domain --> PG
  Sweepers --> PG
  ReAct --> Router9
  ReAct --> Confirm
  Confirm -->|"Zero-Trust Bearer Forward"| SecChain
  ReAct -->|"psycopg3 Pool"| PG
```

### 4.9 Python AI Microservice Stack (`ai-service`, Pinned `2026-12-03`)

- **Base Image**: `python:3.12.16-slim-bookworm` (`sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64`, PSF-2.0 License, non-root runtime user).
- **Runtime Dependencies (Pinned PyPI Releases)**:
  - `fastapi==0.165.0` (`2026-11-18`, MIT)
  - `opentelemetry-api==1.45.3` (Apache-2.0, transitive pin required for `fastapi==0.165.0` since `1.46.0` changed `_logs.get_logger` signature)
  - `uvicorn==0.55.0` (`2026-11-28`, BSD-3-Clause), `uvloop==0.23.0` (`2026-10-01`, MIT), `httptools==0.9.0` (`2026-10-09`, MIT)
  - `pydantic==2.14.4` (`2026-11-19`, MIT), `pydantic-settings==2.16.3` (`2026-11-13`, MIT)
  - `httpx==0.29.0` (`2026-11-26`, BSD-3-Clause)
  - `psycopg==3.3.9` + `psycopg-binary==3.3.9` (`2026-11-12`, LGPL-3.0-only) + `psycopg-pool==3.3.3` (`2026-09-22`, LGPL-3.0-only)
  - `PyJWT==2.15.1` (`2026-09-28`, MIT, includes CVE-2026-102272 fix)
  - `python-dotenv==1.2.4` (`2026-10-01`, BSD-3-Clause)
- **Dev / Test / Lint Dependencies**:
  - `pytest==9.2.0` (`2026-10-27`, MIT), `pytest-asyncio==1.5.0` (`2026-11-12`, Apache-2.0), `ruff==0.17.6` (`2026-11-19`, MIT)
- **Gateway & Dual Local/VPS Architecture**:
  - Exposed on internal port `8000`, host `AI_SERVICE_PORT=8000` (`AI_SERVICE_DEV_PORT=8001` under `--profile dev`).
  - `frontend/nginx.conf`, `infra/nginx/vps-tls.conf` (`hustpower.id.vn`), and `frontend/vite.config.ts` proxy `/api/v1/ai/` before `/api/` with Docker DNS `resolver 127.0.0.11 valid=10s ipv6=off;` and SSE buffering disabled (`proxy_buffering off`, `proxy_cache off`, `proxy_read_timeout 300s`).
  - Consolidated Flyway `schema/V1__init_schema.sql` and `seed/V2__seed_initial_data.sql` provision `ai_config` (`guest_chat_enabled BOOLEAN NOT NULL DEFAULT FALSE`, `orcarouter_model` = `deepseek/deepseek-v4-flash-free`, `orcarouter_model_fallback` = `tencent/hy4-preview-free`, `'orcarouter'` in `ai_config_primary_provider_check`), `rtk_stats`, `ai_conversations`, `ai_messages`, and `ai_usage_logs`. All `/chat`, `/history`, and `/actions/confirm` endpoints require an authenticated JWT (`401 UNAUTHORIZED_STAFF` otherwise).

### 4.10 Python Vision Microservice Stack (`vision-service`, Round 28 Pinned `2026-12-12`)

- **Base Image**: `python:3.12.16-slim-bookworm` (`sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64`, PSF-2.0 License, non-root runtime user `uid=10001`).
- **Runtime Dependencies (Pinned PyPI Releases, Approved Condition A)**:
  - `onnxruntime==1.32.0` (MIT — CPU execution provider, `intra_op_num_threads=2`, `inter_op_num_threads=1`)
  - `opencv-python-headless==5.1.0.95` (MIT wrapper; **LGPL-2.1 FFmpeg Attribution (Team Lead Condition A)**: the standard PyPI `opencv-python-headless` wheel bundles FFmpeg compiled with **LGPL-2.1** dynamic linking; accepted strictly as an unmodified, dynamically linked PyPI wheel — static or GPL-enabled FFmpeg builds are prohibited)
  - `numpy==2.5.5` (BSD-3-Clause), `pyyaml==6.0.4` (MIT)
  - `fastapi==0.165.0` (MIT), `opentelemetry-api==1.45.3` (Apache-2.0)
  - `uvicorn==0.55.0` (BSD-3-Clause), `uvloop==0.23.0` (MIT), `httptools==0.9.0` (MIT)
  - `pydantic==2.14.4` (MIT), `pydantic-settings==2.16.3` (MIT), `httpx==0.29.0` (BSD-3-Clause)
  - `PyJWT==2.15.1` (MIT), `python-dotenv==1.2.4` (BSD-3-Clause)
- **Dev / Test / Lint Dependencies**:
  - `pytest==9.2.0` (MIT), `pytest-asyncio==1.5.0` (Apache-2.0), `ruff==0.17.6` (MIT), `mypy==2.4.0` (MIT)
- **Model Weights & 2-CPU Benchmark (Team Lead Condition B)**:
  - **Model**: `D-FINE-N` COCO-only (`onnx-community/dfine_n_coco-ONNX`, pinned revision `380d2839c327efaf65dd0fe0c2c10ab7fadd5473`, `onnx/model.onnx`, Apache-2.0 code & weights; COCO 2017 CC BY 4.0; `*_obj365`/`*_obj2coco` and `ultralytics` `AGPL-3.0` strictly prohibited).
  - **Verified File Digest**: `15,258,358` bytes, SHA-256 `0F684F409618EE8A822410E754A29CAA817D1AA16283CE89CAD936D0A48E2F35` (kept outside Docker images and git-ignored via `/assets:ro` mount).
  - **Real 2-Thread CPU Benchmark (`python:3.12.16-slim-bookworm`, `--cpus=2 --memory=1g`, `intra_op=2, inter_op=1`)**: **`p50 = 73.42 ms`**, **`p95 = 82.87 ms`**, **Peak RSS (`VmHWM`) = `166.24 MiB`**.
- **Security, Sync & Operational Profile**:
  - Exposed on internal port `8002`, host `127.0.0.1:${VISION_SERVICE_PORT:-8002}` (`VISION_SERVICE_DEV_PORT=8003` under `--profile dev`), `read_only: true`, `/tmp` `tmpfs`, `cap_drop: [ALL]`, `2.0` CPU / `512m` RAM limit.
  - Production (`compose.prod.yaml`) keeps `vision-service` under `profiles: ["vision"]` (OFF by default) with `ports: !reset []` and `HUST_POWER_VISION_ENABLED=false`; `backend` has zero startup dependency on `vision-service`. When enabled on a VPS, minimum recommended server size is `2 vCPU / 2 GiB RAM` (`4 GiB RAM` recommended for concurrent workloads).
  - Implements cookie-only public auth (`HUST_POWER_SESSION`, zero URL stream tokens), internal HMAC-SHA256 service auth (`/internal/v1/vision/*`, Nginx `403` publicly), server-owned `(loopEpochAt, loopDurationMs)` loop clock (`> 0.5s` client resync), dedicated room-scoped SSE (`RoomVisionEventBroker`), fail-closed non-demo `SourceAdapter` pixel refusal (`503` + `UNKNOWN`), and Vietnam PDPL `91/2025/QH15` Article 32 compliance (transparent UI notice, zero frame persistence, zero facial recognition).

---

## 5. Verification Commands for Audits

- Docker Compose config check: `docker compose config`
- Backend lint, static analysis & Testcontainers verify: `mvn -B clean verify` and `mvn -B dependency:tree -Dverbose`
- Frontend lint, typecheck, tests & build: `npm ci && npm run lint && npx tsc --noEmit && npm test && npm run build`
- Opaque-Box E2E summary: `cd e2e && node run-e2e.mjs --mock --report-summary`
