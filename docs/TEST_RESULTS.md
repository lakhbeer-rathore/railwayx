# Test results

## Phase 2 database milestone

- PostgreSQL 18.6 schema-only pg_dump succeeded. Test and original exports differed in PostgreSQL's equivalent status-array casts. Normalized comparison passed after excluding the migration ledger and dump wrappers.
- `node db/setup.js test` created and migrated railwayx_test. Repeated invocation and a synthetic seed transaction passed.

## Phase 1, 11 December 2026

| Check | Observed result |
| --- | --- |
| `node --version`, `npm.cmd --version`, `psql --version` | Node v24.14.0, npm 11.9.0, psql 18.6. |
| `node --check` on all 26 source JavaScript files | Passed. |
| `npm.cmd test` | Failed as expected. Package script is a placeholder and exits 1. |
| `npm.cmd ls --depth=0` | Passed. dotenv 18.0.7, Express 5.3.0 and pg 8.23.1 installed. |
| `npm.cmd audit --omit=dev --fetch-retries=0` | Initial registry request failed. Retry with registry access completed and exited 1, reporting one high advisory for body-parser (GHSA-27r3-jxmh-p828) and one moderate advisory for qs (GHSA-6pq8-jhm2-2vcw). No dependencies changed. |
| Ad hoc Node probe with `BEGIN READ ONLY` | Connected to PostgreSQL 18.6. Catalog confirmed nine tables, the named seat index, PNR unique constraint and seat/train trigger. No schema or data writes. |
| Ephemeral HTTP listener with existing fixtures | `GET /api/health`, station catalog (6), train catalog (4), train detail, coach catalog (6), seat catalog (24), journey availability (24), valid train search (1), booking-by-ID and booking-by-PNR all returned 200. |
| Read-only request validation probe | Missing search parameters and malformed PNR returned 400. Search date 2026-02-31 returned 500 where 400 was expected. |
| Reservation writes, rollback, and concurrency | Unrun. Existing database was inspected read-only and no isolated test database had been set up. A confirmed and a cancelled booking existed, with one confirmed and one released assignment. |
