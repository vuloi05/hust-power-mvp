---
name: postgres-performance-and-migrations
description: Use when designing PostgreSQL 18.7 schemas, Flyway migrations, partial/covering indexes, EXPLAIN ANALYZE checks, or concurrency-safe atomic updates and SKIP LOCKED sweepers in PowerLink.
---

# PostgreSQL 18.7 Performance, Concurrency & Migrations Workflow

## When to Apply

- Creating or reviewing database tables, Flyway SQL migrations, JPA entity mappings, repository queries, inventory counters, desk occupancy updates, or scheduled expiry/reset sweepers.

## 1. Immutable Flyway Migrations & Schema Validation

- Use `spring-boot-starter-flyway` + `flyway-database-postgresql` configured with `spring.flyway.locations: classpath:db/migration/schema,classpath:db/migration/seed`.
- **Odd/Even Two-Folder Separation**:
  - `backend/src/main/resources/db/migration/schema/V<odd>__<snake_case>.sql` (**odd versions only**: `V1`, `V3`, `V5`, ..., starting with consolidated `schema/V1__init_schema.sql`) for **DDL schema changes only** (`CREATE`/`ALTER`/`INDEX`/`CONSTRAINT`).
  - `backend/src/main/resources/db/migration/seed/V<even>__<snake_case>.sql` (**even versions only**: `V2`, `V4`, `V6`, ..., starting with consolidated `seed/V2__seed_initial_data.sql`) for **DML seed/reference data only** so `docker compose up -d --build --wait` boots demo-ready immediately.
- Set `spring.jpa.hibernate.ddl-auto=validate` so Hibernate strictly verifies JPA entities against Flyway-managed tables.
- **Immutability Rule (Post Pre-Deploy `V1`/`V2` Consolidation)**: Once a `V*.sql` migration has been created or applied after the pre-deploy `V1`/`V2` consolidation, NEVER edit, reorder, or rename it; append a new same-parity sequential version (`V3`, `V5` in `schema/` for DDL; `V4`, `V6` in `seed/` for DML). If parallel branches collide on version `V<N>`, renumber the later migration to `V<N+2>` (preserving odd/even parity) and verify `flyway validate` on both fresh and upgraded DBs.
- Enforce domain invariants inside PostgreSQL (`CHECK (available_batteries >= 0 AND available_batteries <= total_batteries)`, `CHECK (free_ports >= 0)`, `NOT NULL`, foreign keys, and partial unique indexes restricting each student to at most one active hold/loan/desk session).

## 2. High-Performance Indexing (Partial & Covering Indexes)

- Design indexes around real HUST query paths rather than indexing every column blindly:
  - **Partial Indexes**: Index only active hot subsets, e.g. `WHERE status IN ('HELD', 'ACTIVE')` for hold/loan sweepers or `WHERE active = TRUE` for shifts/active desk sessions, keeping index trees compact and cache-resident.
  - **Covering Indexes (`INCLUDE`)**: Add read-mostly projection columns via `INCLUDE (...)` on hot building/room/counter lookup indexes so PostgreSQL 18.7 serves reads via **Index-Only Scan** without unnecessary heap fetches.
  - **Composite Key Ordering**: Place equality columns (`building_id`, `room_id`, `status`) ahead of range/sort columns (`expires_at`, `floor_number`, `code`).
- Inspect critical query and sweeper plans against real seeded PostgreSQL 18.7 data using `EXPLAIN (ANALYZE, BUFFERS)` to confirm Index Scan / Index-Only Scan and zero unexpected Seq Scans on transactional tables.

## 3. Zero-Oversell Concurrency Patterns (No TOCTOU)

- **Never** perform read-check-then-write in Java (`findById` -> `if (count > 0)` -> `save`) for battery stock or desk ports.
- **Single-Statement Conditional Atomic Update (Quick Hold, Checkout, Extend, Check-in)**:
  - Execute under PostgreSQL `READ COMMITTED` via native/JPQL atomic `UPDATE ... SET available_batteries = available_batteries - 1 WHERE id = :counterId AND available_batteries > 0 RETURNING available_batteries` (or `free_ports >= :requestedPorts`).
  - PostgreSQL locks the row and re-evaluates the `WHERE` predicate after concurrent commits, guaranteeing zero oversell (`0` negative stock) without prolonged pessimistic locks.
- **Background Sweepers & Unit Allocation (`SKIP LOCKED`)**:
  - For scheduled tasks expiring 5-minute holds (`status = 'HELD' AND expires_at < :now`), resetting end-of-shift desks, or selecting an available physical battery unit, query `SELECT ... FROM ... WHERE ... ORDER BY id ASC LIMIT :batchSize FOR UPDATE SKIP LOCKED` inside short transactions so concurrent sweepers or user requests never block each other.
- **Deadlock Prevention (Deterministic Lock Ordering)**:
  - Whenever a single transaction locks or updates multiple rows (battery swap, hold-to-loan checkout, desk release + room summary), acquire row locks in strict deterministic order (`ORDER BY id ASC`).

## 4. Transaction Hygiene & Pool Safety

- Keep `@Transactional` blocks ultra-short: NEVER perform outbound HTTP calls or slow work inside an open database transaction.
- Configure PostgreSQL session guardrails (`idle_in_transaction_session_timeout` e.g. `15s` and `lock_timeout` e.g. `3s`) alongside bounded HikariCP `(DB_CPU_Cores * 2) + Effective_Spindle_Count` and `spring.jpa.open-in-view=false`.
