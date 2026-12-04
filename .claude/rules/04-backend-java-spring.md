# Rule 04 — Backend (Java & Spring Boot)

## Stack Baseline (`[EXISTS]` / `[TARGET]`)

- Target **Java 25 LTS** (Eclipse Temurin) and **Spring Boot 4.2.0** (Spring Framework 7.1, Jakarta EE 11, Tomcat 11, PostgreSQL JDBC `42.7.14`, Hibernate `7.4.15.Final`) via Maven `3.10.2`.
- Use Spring Boot 4 modular starters (`spring-boot-starter-webmvc`, `spring-boot-starter-data-jpa`, `spring-boot-starter-actuator`, `spring-boot-starter-validation`, plus `[TARGET]` `spring-boot-starter-security`, `spring-boot-starter-cache`, `spring-boot-starter-flyway` + `flyway-database-postgresql`) — never use legacy `spring-boot-starter-web` or `RestTemplate`.

## Architecture, Static Lint & Clean Code (`[TARGET]`)

- Organize packages by capability slice under `vn.edu.hust.powerlink` (`config/`, `security/`, `common/`, `topology/`, `outlet/`, `lending/`, `scheduler/`) with clean Controller -> Service -> Repository -> DTO separation (SRP, DRY, no SQL/business logic in controllers, no magic numbers, no `System.out.println`).
- Always use constructor injection for Spring beans (omit redundant `@Autowired` on single-constructor classes); never use field injection.
- Configure `maven-compiler-plugin` with `-Xlint:all` (enforcing zero warnings) plus JDK 25 / Spring Boot 4.2 compatible Maven static analysis plugins (Checkstyle / SpotBugs or PMD — exact verified versions pinned in `pom.xml` and `docs/TECH_STACK_DECISIONS.md`) passing with `0 errors, 0 warnings`.
- Use `RestClient` (`spring-boot-starter-restclient`) for outbound HTTP calls, RFC 9457 `ProblemDetail` (`spring.mvc.problemdetails.enabled=true`) without leaking stack traces or SQL internals, and `java.time.Clock` (`Asia/Ho_Chi_Minh` for HUST shift windows) for all time calculations.
- Read all DB URLs, credentials, ports, and signing/staff secrets from environment variables; never hardcode production secrets in source or `application.yml`.

## High-Throughput Concurrency & Resource Efficiency (`[TARGET]`)

- Enable **Java 25 Virtual Threads** (`spring.threads.virtual.enabled=true`). Never apply artificial throttling (sleeps or arbitrary caps that degrade genuine throughput); optimize via clean algorithms, minimal allocations, and non-blocking/fast SQL.
- **Bounded HikariCP Pool**: NEVER size `maximum-pool-size` to match virtual thread counts. Size connections strictly via `(DB_CPU_Cores * 2) + Effective_Spindle_Count` (e.g. `10–20` for single-node Docker PostgreSQL), enforce `spring.jpa.open-in-view=false` (`[EXISTS]`), and configure fast-fail `connection-timeout` (e.g. `3000` ms) plus `leak-detection-threshold` in dev/test.
- **Caching, ETag & Compression**: Use **Caffeine** (`@Cacheable` / `@CacheEvict`, verified version pinned in `docs/TECH_STACK_DECISIONS.md`) for low-churn topology/shift metadata, `ShallowEtagHeaderFilter` on read APIs for HTTP `304`, `server.compression.enabled=true`, and DTO projections / `@EntityGraph` (never serialize JPA entities directly or trigger N+1 queries).

## PostgreSQL 18.7 Flyway, Indexing & Race-Free SQL (`[TARGET]`)

- Manage schema and seed data via Flyway's **Odd/Even Two-Folder Layout** (`spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed`) with `spring.jpa.hibernate.ddl-auto=validate`:
  - `backend/src/main/resources/db/migration/schema/` — **odd versions only** (`V1`, `V3`, `V5`, ..., starting with consolidated `V1__init_schema.sql`) containing **DDL only** (tables, constraints, foreign keys, indexes).
  - `backend/src/main/resources/db/migration/seed/` — **even versions only** (`V2`, `V4`, `V6`, ..., starting with consolidated `V2__seed_initial_data.sql`) containing **DML seed/reference data only**.
  - Post pre-deploy `V1`/`V2` consolidation, all created/applied `schema/V*.sql` and `seed/V*.sql` migrations are strictly immutable; append new odd (`V3`, `V5`, ...) DDL migrations in `schema/` or even (`V4`, `V6`, ...) DML migrations in `seed/`.
- Design B-tree composite indexes, **Partial Indexes** (`WHERE status IN ('HELD', 'ACTIVE')` / `WHERE active = TRUE`), and **Covering Indexes (`INCLUDE`)**, verifying hot plans via `EXPLAIN (ANALYZE, BUFFERS)` on real PostgreSQL 18.7.
- Prevent oversell/TOCTOU using single-statement conditional `UPDATE ... WHERE available_batteries > 0 RETURNING ...` (backed by DB `CHECK` constraints `>= 0`), `SELECT ... FOR UPDATE SKIP LOCKED` for expiry/reset sweepers, and deterministic lock ordering (`ORDER BY id ASC`) when locking multiple rows. Keep `@Transactional` blocks strictly local to DB work (zero external HTTP calls inside transactions) and set `idle_in_transaction_session_timeout`.
