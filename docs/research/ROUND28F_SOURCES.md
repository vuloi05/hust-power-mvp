<!-- cspell:words Testcontainers overlayfs NTFS ext4 Virtio VirtioFS runOrder reversealphabetical failedfirst runOrderRandomSeed Dfailsafe TestContext Customizer -->
# Round 28F — External Research & Authoritative Sources

- **Date**: `2026-12-15`
- **Purpose**: Ground root-cause diagnosis and state-isolation design for order-dependent backend Failsafe integration test failures (`FlywaySchemaAndSeedIT:365` expected `116000L` vs `32800L` when `VisionCameraAndFusionIT` executes first).

## 1. Maven Failsafe `runOrder` & Cross-OS Execution Ordering

1. **Apache Maven Failsafe Plugin — `integration-test` `runOrder` & `runOrderRandomSeed`**
   - Source: Apache Maven Failsafe Plugin Official Docs (`https://maven.apache.org/surefire/maven-failsafe-plugin/integration-test-mojo.html#runOrder`).
   - Key findings:
     - Default `runOrder` is `filesystem`, which runs test classes in the directory-iteration order returned by the host/container filesystem (`readdir()`).
     - On Windows Docker Desktop bind mounts (NTFS host bridged via gRPC-FUSE/VirtioFS), `FlywaySchemaAndSeedIT` happened to run before `VisionCameraAndFusionIT`, hiding state leaks. On GitHub Actions `ubuntu-24.04` (ext4 / overlayfs), `VisionCameraAndFusionIT` ran before `FlywaySchemaAndSeedIT`, exposing the polluted `room_cameras.loop_duration_ms = 32800` row.
     - Failsafe supports `-Dfailsafe.runOrder=random` (plus `-Dfailsafe.runOrderRandomSeed=<seed>` to replay exact permutations), `alphabetical`, and `reversealphabetical`, as well as explicit `-Dit.test=ClassA,ClassB` ordering for deterministic reproduction and multi-order verification.
     - Hardcoding `runOrder=alphabetical` or JUnit `@Order` masks order-dependent state leaks instead of fixing them and is explicitly rejected.

## 2. Spring TestContext Caching, `@ServiceConnection`, and Singleton Testcontainers

1. **Spring Framework Testing — TestContext Caching & Context Keys**
   - Source: Spring Framework Reference Documentation — TestContext Framework Context Caching (`https://docs.spring.io/spring-framework/reference/testing/testcontext-framework/ctx-management/caching.html`).
   - Key findings:
     - Spring caches `ApplicationContext` instances keyed by `@ContextConfiguration`, `@ActiveProfiles`, `@TestPropertySource`, `@Import`, and `ContextCustomizer`s (`@DynamicPropertySource`, `@AutoConfigureRestTestClient`).
     - In `backend/src/test/java`, 25 of 26 `*IT.java` classes share a single static `PostgresTestcontainersConfig.POSTGRES` container via `@ServiceConnection` (`destroyMethod = ""`), partitioned across 16 distinct Spring contexts (`C1`–`C16`), while `ProdFlywayCleanupIT` boots its own isolated `ProdPostgresConfig.PROD_POSTGRES` (`C17`).
     - Classes sharing the same Spring context (`C1`: `ExplainAnalyzeBaselineIT` + `ExplainAnalyzeM2BIT`; `C2`: `ExplainAnalyzeM2CIT` + `M3IT` + `R11IT` + `R25RoomsIT`; `C3`: `AdminApiIT` + `TopologyApiIT` + `PasswordResetIT` + `AuthJwtAndSessionIT`; `C4`: `HoldConcurrencyIT` + `LendingLifecycleIT` + `StudentLendingSseIT`; `C5b`: `RoomMapAndDeskLifecycleIT` + `SweeperIntegrationIT`) also share in-memory `CacheManager` (Caffeine `buildings`, `shifts`, `rooms`, `counters`), `TokenService`, and SSE brokers.
     - Therefore, every mutating IT class MUST restore **both** database rows and any shared Caffeine caches (`BUILDINGS`, `ROOMS`, `COUNTERS`) in `@AfterEach`.

2. **Testcontainers for Java — Singleton Container Pattern & State Isolation**
   - Source: Testcontainers Official Docs — JUnit 5 Lifecycle & Singleton Containers (`https://java.testcontainers.org/test_lifecycle/manual_containers/`).
   - Key findings:
     - Sharing a singleton container avoids per-class PostgreSQL boot + Flyway migration overhead (`~1–2s * 26 classes`), keeping CI fast, provided every test guarantees state isolation.
     - For databases populated by Flyway seed migrations (`V1`–`V30`), `TRUNCATE` is unsuitable because reference and demo fixtures (`buildings`, `rooms`, `desks`, `lending_counters`, `room_cameras`) must remain intact.
     - Instead, isolation requires two complementary practices:
       1. **Complete `@AfterEach` restoration** of every mutated seeded column/row (`room_cameras` including `loop_duration_ms`, `vision_desk_states`, `desks`, `outlet_ports`, `battery_units`, `lending_counters`, `desk_reports` including `consensus_active`, `app_users`, `staff_users`) and eviction of shared Caffeine caches.
       2. **Schema-level isolation for migration-contract tests**: PostgreSQL schemas (`CREATE SCHEMA ...` + `Flyway.configure().schemas(...)` + `DROP SCHEMA ... CASCADE` in `finally`), already used by `FlywaySchemaAndSeedIT` for `V7`–`V24` upgrade tests, allow pure Flyway SQL contract assertions to run without depending on any other test class's execution order, while `public`-schema checks still catch leaks across the suite.
