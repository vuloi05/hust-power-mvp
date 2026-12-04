---
name: spring-boot-feature-scaffold
description: Use when creating or modifying Java 25 and Spring Boot 4.2.0 backend slices; enforces Virtual Threads, bounded HikariCP, Caffeine/ETag/Gzip, DTO projections, Bucket4j rate limiting, Spring Security/OWASP, and zero-warning static lint.
---

# Spring Boot Feature Scaffold Workflow

## 1. Stack, Modular Starters & DB Coupling

- Verify `pom.xml` uses Spring Boot `4.2.0` parent, Java `25` LTS, and modular starters (`spring-boot-starter-webmvc`, `spring-boot-starter-data-jpa`, `spring-boot-starter-actuator`, `spring-boot-starter-validation`, `spring-boot-starter-security`, `spring-boot-starter-cache`, `spring-boot-starter-flyway` + `flyway-database-postgresql`). Never use legacy `spring-boot-starter-web` or `RestTemplate` (use `RestClient`).
- Pin any new dependency (e.g. `caffeine`, `bucket4j`, Checkstyle/SpotBugs/PMD) in `pom.xml` and `docs/TECH_STACK_DECISIONS.md` with Team Lead authorization.
- Pair this skill with **`postgres-performance-and-migrations`** for all schema migrations, partial/covering indexes, atomic conditional updates, and `SKIP LOCKED` sweepers.

## 2. Package Architecture & Clean Code

- Root package: `vn.edu.hust.powerlink`, organized by slice (`config/`, `security/`, `common/`, `topology/`, `outlet/`, `lending/`, `scheduler/`).
- Enforce SRP and DRY: keep controllers thin (HTTP mapping + `@Valid` delegation only), place transactions and business rules in services, use constructor injection (omit `@Autowired` on single constructors), eliminate magic numbers and `System.out.println`, and inject `java.time.Clock` (`Asia/Ho_Chi_Minh` for HUST shift windows).

## 3. High-Throughput Concurrency & Resource Efficiency

- Enable **Java 25 Virtual Threads**: `spring.threads.virtual.enabled=true`. Never add artificial throttling or `Thread.sleep` slowdowns.
- **Bounded HikariCP Pool**: Enforce `spring.jpa.open-in-view=false`. Size `maximum-pool-size` strictly by `(DB_CPU_Cores * 2) + Effective_Spindle_Count` (e.g. `10–20` for single-node Docker PostgreSQL, NEVER scaled to virtual thread count), with fast-fail `connection-timeout` (`3000` ms) and `leak-detection-threshold` in dev/test.
- **Caching, ETag & Compression**: Cache low-churn topology/shift lookups via **Caffeine** (`@Cacheable` / `@CacheEvict`), register `ShallowEtagHeaderFilter` on `/api/v1/**` read routes for HTTP `304`, enable `server.compression.enabled=true`, and use JPA **DTO projections** / `@EntityGraph` to eliminate N+1 queries and avoid serializing entities directly.

## 4. Security, Rate Limiting & Error Contract

- **Spring Security RBAC**:
  - Public read: `GET /api/health`, `GET /actuator/health`, `GET /api/v1/topology/**`, `GET /api/v1/rooms/**`, `GET /api/v1/counters/**`, `GET /api/v1/shifts/current`.
  - Student mutations: require validated `X-Student-Code` (`^(20[1-3][0-9]{5}|[A-Za-z0-9_-]{6,20})$`) or HMAC-SHA256 ephemeral student token (`POST /api/v1/auth/student-session`).
  - Counter Staff terminal (`/api/v1/staff/**`): require `Authorization: Bearer <staff-token>` (`ROLE_STAFF`) from `POST /api/v1/auth/staff-login` using `BCryptPasswordEncoder` and env/runtime-configured keys (never hardcode production secrets).
- **Rate Limiting (`Bucket4j` + `Caffeine`)**: Throttle write/auth endpoints per IP and per `studentCode`, returning HTTP `429 Too Many Requests` (RFC 9457 `ProblemDetail`) with `Retry-After` and `X-RateLimit-Remaining`.
- **Validation, Anti-Abuse & OWASP Headers**: Apply `@Valid` (`jakarta.validation`), cap active holds/loans/desks (`<= 1` per student), emit RFC 9457 `ProblemDetail` (`spring.mvc.problemdetails.enabled=true`) with invariant `code` and optional `suggestedAlternatives` without leaking stack traces/SQL, and emit OWASP headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `Cache-Control: no-store` on auth/staff routes).

## 5. Backend Lint, Concurrency & Build Gate (`0 errors, 0 warnings`)

- Configure `maven-compiler-plugin` with `-Xlint:all` plus JDK 25 / Spring Boot 4.2 compatible static analysis plugins (Checkstyle / SpotBugs or PMD pinned in `pom.xml` and `docs/TECH_STACK_DECISIONS.md`) passing with `0 errors, 0 warnings`.
- Run `mvn -B clean verify` cleanly (including real PostgreSQL Testcontainers + multi-threaded concurrency tests) and capture raw outputs.
