# Test results

## Phase 13 password policy cleanup

- `npm.cmd test` passed 71 tests on an isolated PostgreSQL database and a dedicated Redis listener, with zero failures and zero skips. Registration, password reset, and signed-in change reject seven characters, missing letters, digits or special characters, oversized values, and mismatched confirmation. Lowercase-only eight-character examples succeeded. The tests also cover trailing-space preservation at signup and sign-in with an existing fixture hash.
- The first backend run passed all 60 non-Redis cases and hit 11 connection failures because the configured test Redis listener was down. The rerun with the dedicated listener passed all 71.
- `npm.cmd --prefix frontend test` passed four tests. `npm.cmd --prefix frontend run test:integration` passed one test. `npm.cmd --prefix frontend run build` passed.
- Headless Chromium on local Vite verified checklist updates and show/hide controls on registration, reset and profile with mocked auth responses. OpenAPI and the Postman collection validated. The documented new-password examples satisfy the shared policy.

## Phase 13 release candidate

- Baseline was 78 backend tests, three frontend unit tests and one frontend integration test. The release removes 13 tracking-only backend cases and one tracking-only frontend unit case. The 65 relevant backend cases were retained and six cases were added for OTP, session rotation, recovery, profile/password changes, selective cancellation and delivery failure. The updated Vite integration retains reservation and queue coverage and checks scheduled stops.
- `npm.cmd run test:coverage` passed 71 backend tests, with zero failures and zero skips, on isolated PostgreSQL with live isolated Redis. Coverage was 94.35% lines, 86.21% branches and 91.82% functions. An earlier run exposed obsolete test tokens and legacy mixed-passenger confirmation behavior. Test users now have persisted sessions, and only passengers with cancellation ledger entries are exempt from hold confirmation. A subsequent coverage run hit the invalid-config spawn timeout. Configuration validation and PDF/SMTP loading were separated and the rerun passed.
- The frontend passed two unit tests and one Vite-to-PostgreSQL/Redis integration test. Vite production build passed. The separate reference import and concurrent provisioning case passed on a fresh empty `railwayx_reference_<id>_test` database.
- Chromium against the dedicated reservation database passed OTP signup, an incorrect code, session restore on refresh, sign-in after API restart, duplicate signup rejection, password reset, station autocomplete, class counts, ordered route, single- and four-passenger booking, PDF downloads, partial and full cancellation, local confirmation/cancellation email files, booking retrieval after a second API restart and sign-out. A 390-pixel mobile viewport had no horizontal overflow. No unexpected console or page errors occurred. A previous browser assertion raced the post-confirmation refresh and was corrected to wait for the passenger rows.
- API tests verified unauthorized ticket denial, generated PDF text, five-attempt OTP limits, expiry and replay, refresh rotation, CSRF protection, session revocation, concurrent duplicate confirm/cancel, refund rollback on outbox failure, queue promotion, bounded SMTP failure backoff and lease recovery. Redis loss and PostgreSQL connection failure/recovery were covered through isolated dependency tests.
- Both online npm audits reported zero known vulnerabilities. OpenAPI matched 32 Express operations and the Postman collection validated with blank secret fields. Syntax checks passed for 85 tracked JavaScript files. A targeted scan found no matches for eligible current local credential values in tracked text. Compose rendering and workflow lint passed locally. Actual Docker runtime, hosted GitHub Actions and real SMTP inbox delivery were unexecuted. Chromium used a local file mailbox.
- A disposable PostgreSQL 18.6 cluster on a separate loopback port passed a full stop and restart. Verified registration and confirmation before the restart, then verified password sign-in, case-normalized duplicate rejection and retrieval of the same PNR, confirmed status and assigned berth afterward. The original PostgreSQL service was outside this test. The configured development Redis listener returned PONG.
- Source data remained in its original databases. The final copy measured 42 MB and 1,245 visible stops. The verified origin-date window ran from December 21, 2026 through January 19, 2027 in IST, with 1,500 journeys and all 50 selected trains bookable in all three classes.

## Phase 13 persistence and catalog

- `npm.cmd run reservation:setup` created the dedicated PostgreSQL snapshot and applied migration 007. The second run recognized the existing snapshot. SQL verified six accounts, four preserved bookings, 50 visible trains, 338 visible stations, three classes for every selected train and 1,500 dated journeys in the current IST window.
- `npm.cmd run reservation:demo` added 1,152 missing journeys, then zero on repeat. No pre-existing database was a write target.

## Phase 12 historical reservations

- Imported 10,164 historical trains, 8,127 stations and 177,542 ordered stops into `railwayx_realdata_dev`. Repeat import reused the committed checksum with no catalog writes. Concurrent provisioning of a leading-zero test route produced exactly 30 journeys and one coach/berth set.
- `npm test` passed all 78 cases, including the original 71. The additional cases cover malformed CSV, leading zeros, overnight offsets, automatic four-passenger preferences, adjacent-segment reuse, class counts, insufficient inventory rollback, competing allocation, queue promotion, group expiry, autocomplete and the tracking provider. The separate `npm run test:reference` case passed. Frontend unit tests passed 3/3, the Vite proxy integration passed 1/1 and the production build passed.
- Chromium on Windows passed a fresh four-passenger booking on train [local reference example omitted], [local reference example omitted] to historical [local reference example omitted]. Verified autocomplete, class selection, protected redirect, registration, login, preference form, review, hold, confirmation, history, PNR, cancellation, restored availability, mobile overflow and live Socket.IO timetable progress.
- PostgreSQL `EXPLAIN ANALYZE` samples and size are recorded in DATA_IMPORT.md. Existing database targets were excluded from setup and regression writes.
- OpenAPI and Postman schemas validated. All 23 documented REST operations matched the Express registrations.
- The exact `npm run portfolio:api` command started the historical catalog on a temporary loopback port and served readiness and station autocomplete.

## Portfolio demonstration

- `npm run portfolio:setup` applied migrations 001–005 and produced a 30-day window from 2026-12-20 through 2027-01-18 (IST). It inserted 240 journeys on the first run and zero on the immediate second run. The portable development Redis listener returned PONG on port 6380.
- Chromium verified registration, sign-in, station-backed search, two-passenger selection, holds, confirmation, history, PNR, cancellation, berth release and simulated tracking. A further reseed during the browser run added zero journeys and preserved the confirmed booking and PNR. The final browser run had no unexpected console errors.
- On a new dedicated regression database, `npm test` passed 71/71. The frontend passed 3/3 unit tests and 1/1 Vite-to-backend integration test using separate synthetic fixtures and test Redis.

## Phase 11 frontend milestone

- `npm --prefix frontend run build` and `npm --prefix frontend test` passed with three unit cases. The separate Vite proxy integration test passed against isolated PostgreSQL and live Redis, including authentication, expired JWT rejection, ownership, multi-passenger booking, cancellation, seat release, RAC and waiting-list promotion, and live simulated Socket.IO updates.
- The completed integration case also proved subscription cleanup and the front-end API error reported after stopping the backend. The isolated backend regression suite passed 71 tests, with 0 failures and 0 skips. No server change or migration was required.
- The new frontend CI job passed local workflow validation. The package lock, first-party code and raster hero asset are tracked. Local environments, dependencies and build output are ignored. Hosted Actions and Docker runtime were outside this rerun.
- Installed Chromium on Windows passed the browser workflow against the migrated isolated development database. Verified protected-route redirect, registration, login, station-backed search, selection of two berths, countdown, confirmation, history, PNR, cancellation and restored availability, empty search, tracking subscription and live progress, unsubscribe and logout. Checked a 390-pixel mobile layout with no horizontal overflow. An initial browser pass found a missing favicon. The final run had no unexpected console errors.
- RAC and wait-list promotion, expired tokens, cross-owner 404, seat conflicts, API outage handling and subscription cleanup were covered by the frontend integration or unit checks. The browser pass covered the standard reservation rather than reproducing each API failure visually.

## Release preparation

- Applied migrations 001–005 on the fresh isolated `railwayx_release_test` database. The live Redis coverage run passed 71 tests, failed 0 and skipped 0. Coverage measured 95.96% lines, 90.35% branches and 92.27% functions. The current `npm audit` reported zero vulnerabilities.
- Revalidated OpenAPI, all 22 route/method registrations, the Postman 2.1 schema and blank Postman credential fields. Tracked JavaScript passed syntax checks. The application, demo and QA Compose configurations passed static validation alongside `actionlint` and Bash syntax.
- Checked 55 relative Markdown links and reran the documented synthetic demo setup in `railwayx_release_demo_dev`. Native HTTP checks returned 200 for liveness, readiness, Swagger UI, OpenAPI JSON, the tracking page and a simulated journey snapshot.
- Reviewed 515 reachable Git objects, including checks across 345 named file blobs, for sensitive filenames, recognizable credentials, literal private data and the eligible local credential value without printing it. The only content finding was a workstation path in an older project-context revision. Commit author/committer metadata also includes a Gmail address. No historical rewrite was made.
- Hosted CI, live container checks and visual browser verification remain pending. No remote was configured.

## Phase 10 final verification

- Plain `npm test` and `npm run test:coverage` each passed all 71 tests with zero failures and zero skips on isolated PostgreSQL and loopback Redis. Coverage was 95.96% lines, 90.34% branches and 92.27% functions. An earlier run overlapping dependency installation timed out in the invalid-settings startup test. Both final runs passed without a test timeout change.
- Migrations 001–005 were applied on a fresh test target, and setup repeated successfully. The documented dev setup also passed on `railwayx_phase10_dev` with synthetic fixtures. No new migration was added.
- `npm audit` reported zero vulnerabilities. The Compose application, demo and QA configurations, `actionlint`, Bash syntax and tracked JavaScript syntax checks passed. Production HTTP checks confirmed disabled documentation returned 404 while liveness returned 200.
- Repository review checked private-file paths across reachable Git history and screened 330 historical text blobs for recognizable credential formats. It flagged no candidates. Local Markdown links and anchors passed. Existing screenshots remained untracked.
- Unexecuted: browser interaction, Docker build and runtime, and GitHub Actions. The browser inventory returned no available provider. There is no Docker Engine and no configured GitHub remote.

## Phase 10 API packaging

- Swagger Parser accepted OpenAPI 3.0.3. The path/method inventory matched all 22 registered JSON operations. The Postman export passed its v2.1 schema and the environment template passed variable checks.
- Newman passed 36 requests and 55 assertions against `railwayx_phase10_test` and isolated Redis, including core reservation, conflicting allocation, RAC admission and promotion, metrics, and simulated tracking. Each response matched its documented schema. Swagger HTML, local assets, raw JSON and scoped CSP passed HTTP checks.
- The browser host and native Windows pipe were unavailable. Swagger and tracking visual interaction remain unexecuted.

## Phase 9 database and Compose milestone

- On Node 24.14.0, `TEST_DB_NAME=railwayx_phase9_test` with `node db/setup.js test` applied migrations 001–005 to a dedicated database. A second run passed. Guard checks rejected the native PostgreSQL hostname in Compose migration mode and a production seed request before connecting.
- `npm run test:coverage` with isolated PostgreSQL and live test Redis passed 71, failed 0 and skipped 0. Coverage was 95.91% lines, 90.32% branches and 94.55% functions.
- Portable Compose v5.8.1 passed `config --quiet` for the application, the demo profile and the separate QA project. Docker Engine and WSL were unavailable. Image build and live container checks remain unexecuted.
- Production-only `npm ci --omit=dev` passed in a temporary directory. Express was installed and the Socket.IO client dev dependency was absent. Full `npm audit` reported zero vulnerabilities.
- `node --check` passed for all tracked JavaScript. `actionlint` 1.7.12 initially flagged numeric service-port selectors. Quoted selectors cleared both findings, and `bash -n` passed for the Compose smoke script. Compose rejected a blank required environment file as expected.
- Not executed: GitHub Actions, Docker image build, fresh container volume, container migrations/seed, application startup and booking flows inside containers, containerized dependency suite, container restart/persistence and graceful container stop. Native integration covers booking, Redis fallback, Socket.IO and application shutdown. No new browser run.

## Phase 8A baseline

- `TEST_DB_NAME=railwayx_phase8_test` with `node db/setup.js test` created an isolated database and applied migrations 001–005. Running setup again passed without changing recorded migrations.
- Test Redis on port 16379 answered PONG. `npm.cmd test` with that endpoint and the fresh PostgreSQL database ran all 63 cases with zero failures or skips.

## Phase 8 expanded suite

- Added eight cases: four PostgreSQL lock-gated races, literal SQL punctuation handling, PostgreSQL and Redis startup failure/recovery, and rejection of unsafe test targets. Existing cases retain JWT, ownership, escalation, input, CORS, logging, metrics, runtime outages, cache/limits, tracking and shutdown coverage.
- Initial coverage attempt: 69 passed, 1 failed, 0 skipped. The role test received a 500 after roughly the 3-second database connection budget. The test harness now keeps idle connections longer and uses a larger connection and HTTP budget. Production timeouts are unchanged.
- `npm.cmd run test:coverage` rerun: 71 passed, 0 failed, 0 skipped. Native Node coverage of loaded server and src files measured **95.91% lines, 90.30% branches and 94.55% functions**. This excludes browser execution, migration SQL and test code.
- Subsequent plain `npm.cmd test` repeat: 71 passed, 0 failed, 0 skipped in approximately 71 seconds.
- Lock gates observed blocked PostgreSQL backends before releasing them. Verified one committed assignment for six claims, two valid adjacent ranges, FIFO RAC/waiting-list promotions, no partial competing group, and confirmation losing to an expiry worker while a second worker skipped the lock.
- Checked 68 JavaScript files for syntax. `git diff --check` passed, and .env remains ignored with only .env.example tracked. npm audit reported zero known vulnerabilities. Browser visual verification was unexecuted because the browser host and native bridge were unavailable. Instructions remain in SETUP.md.

## Phase 8 local benchmark

`npm.cmd run benchmark` completed against railwayx_phase8bench_test with loopback PostgreSQL 18.6 and portable Redis 8.12.2. The host reported Windows x64 build 26300, Node 24.14.0, Ryzen 3 3250U, four logical CPUs and 5.9 GiB RAM. The application and load generator shared the laptop. Each operation used four concurrent clients. This was a single small loopback workload on synthetic data.

| Operation | Requests | Successful | Conflicts | Unexpected failures | Median ms | p95 ms | Requests/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Cold search | 24 | 24 | 0 | 0 | 17.76 | 297.75 | 76.67 |
| Warm search | 24 | 24 | 0 | 0 | 13.25 | 18.17 | 281.40 |
| Seat availability | 24 | 24 | 0 | 0 | 27.21 | 45.94 | 136.34 |
| Authenticated booking lookup | 24 | 24 | 0 | 0 | 35.42 | 68.24 | 92.34 |
| Contended reservations | 12 | 3 | 9 | 0 | 38.18 | 114.56 | 73.45 |

The script confirmed 24 cache misses and 24 hits. In each of three contention journeys, PostgreSQL retained exactly one booking and one held passenger assignment. No optimization or schema change followed these observations.

## Phase 7 final verification

| Check | Observed result |
| --- | --- |
| `npm.cmd test` with isolated TEST_REDIS_URL on port 16379 | 63 passed, zero failures or skips, including all 52 previous tests. Redis outage readiness remained HTTP 200 with degraded status. |
| Hardening cases | Verified request IDs, template-only telemetry, redaction, safe correlated errors, malformed and oversized JSON, CORS, Helmet, PostgreSQL downtime and stalls, deterministic pages, metrics credentials, invalid configuration and forced shutdown. |
| `node --test --test-name-pattern=shutdown test/hardening.integration.test.js` | One focused case passed after extending it to hold both an incomplete HTTP body and a stalled PostgreSQL query. Both connections closed at the configured deadline. |
| Tracking demo | HTTP delivery verified for the HTML and local Socket.IO asset under the same-origin CSP. Live tracking tests passed. Computer-use inventory reported both browser host and native bridge unavailable, so visual verification remains open. |
| `npm.cmd audit --fetch-retries=0` | Zero known vulnerabilities. Installed Pino 10.4.0, Helmet 9.0.0 and cors 2.8.6. |
| `git diff --check`, `git check-ignore -- .env` and `node --check public/tracking/demo.js` | Passed. The original database was untouched. |

### Read-only query-plan observations

Ran EXPLAIN (ANALYZE, BUFFERS) under BEGIN READ ONLY against the isolated database with 398 bookings, 469 passengers and 411 journeys. These are single local observations.

| Query | Execution time | Observed plan |
| --- | ---: | --- |
| Scheduled train search | 1.029 ms | Used station code, route sequence and train/date indexes, plus a sequential scan on one small route relation. |
| Coach/segment availability | 1.702 ms | Used journey and coach primary keys and a seat index bitmap, with a sequential scan for the active-assignment subplan. |
| Owner-scoped booking history | 0.404 ms | Used idx_bookings_user_id_id via a bitmap scan and sorted two result rows before limiting. |

Search and availability do not issue a query per seat, and booking history is one indexed query. Creation still performs bounded per-passenger writes for groups of up to 20, and promotion loops over actual placements inside one transaction. The observations do not justify a new index on this fixture scale.

## Phase 7A–7D tracing, readiness and security

- `node --test test/hardening.integration.test.js` passed all seven focused cases, including true TCP proxy disconnect/stall, recovery, safe logs, browser security headers, CORS and generic correlated errors.
- Early focused runs failed because the PostgreSQL test proxy was missing its socket pipe. After fixing it, terminating a checked-out probe revealed a PostgreSQL client error event during teardown. The probe now handles that event and discards the connection on timeout. The corrected runs had zero failures or skips.

## Phase 6 final verification

| Check | Observed result |
| --- | --- |
| `npm.cmd test` with TEST_REDIS_URL on isolated loopback port 16379 | 52 passed, zero failed or skipped. All 40 existing reservation, auth and Redis tests passed. |
| `node --test test/tracking.integration.test.js` after the final response header check | 12 passed, zero failed or skipped. Verified real Socket.IO subscriptions, reconnect, room separation, transport origins, caps, terminal events and graceful shutdown. |
| Simulator and demo | Verified timetable projection, overnight ETA, fixed delay, arrival/departure, live scheduler, REST no-store views and delivery of all local demo assets. The browser host and native bridge were unavailable, so visual rendering was not verified. |
| `npm.cmd audit --fetch-retries=0` | Initially reported three high findings in the Socket.IO development client's dependency chain. Added a scoped engine.io-client override and refreshed the lockfile. With ws 8.23.2 resolved for server and client, final audit reported zero vulnerabilities. [Advisory](https://github.com/advisories/GHSA-37g9-w4hg-h9qr) |
| `git diff --check`, `node --check public/tracking/demo.js`, `git check-ignore -- .env` | Passed. Local credentials stayed ignored. |

## Phase 6A–6C Socket.IO and simulator

- `node --test test/tracking.integration.test.js`: 6 passed, zero failures or skips. Covered origin policy, invalid subscriptions, unauthorized publish, initial snapshots, room separation, unsubscribe, reconnect, overnight ETA and delay, dwell and departure, completion, cancellation and shutdown.
- Tests used synthetic routes in the isolated PostgreSQL database with a controlled clock and no wall-clock movement delays.

## Phase 5 final verification

| Check | Result |
| --- | --- |
| `npm.cmd test` with TEST_REDIS_URL pointing to the dedicated port 16379 instance | 40 passed, zero failed or skipped. All 30 previous auth and reservation cases passed. |
| Redis-enabled cases | Connectivity, normalized cache keys, cache hit/miss, TTL, explicit invalidation, malformed data, reconnect, bounded response waits and graceful shutdown during reconnect. |
| Rate and reservation outage cases | HTTP 429 and Retry-After, fixed-window expiration, verified booking identity, forwarded-IP rejection, bounded auth fallback, and active PostgreSQL booking, expiry and promotions during a Redis outage. |
| Development and test isolation | Portable Redis 8.12.2 test instance on port 16379 passed the suite. The separate port 6380 development process returned PONG. Tests used randomized namespaces and exact-key invalidation. |
| `npm.cmd audit --fetch-retries=0` | Passed, zero known vulnerabilities. |
| `npm.cmd ls redis` and `git check-ignore -- .env` | node-redis 5.12.5 installed. Local .env remains ignored. |

## Phase 5B–5D search and outage behavior

- Full `npm.cmd test` with TEST_REDIS_URL pointing to the isolated instance passed 35 tests, zero failed or skipped. Tests observed a live PONG, cache hits/misses, normalized keys, distinct dates and station pairs, TTL, targeted invalidation, corrupt entries, forced disconnection and reconnection, and shutdown.
- No reservation state is cached. Existing 30 PostgreSQL reservation and security regression tests passed.

## Phase 5A Redis setup

- No Redis service, listening Redis ports or installed WSL distribution were detected. The Redis 8.12.2 community portable archive matched the publisher's SHA-256 and ran on loopback port 16379. No operating system installation was performed.
- `npm.cmd ls redis` verified node-redis 5.12.5. A server lifecycle probe returned PONG and asserted that Redis commands were disabled and HTTP stopped after shutdown.

## Phase 4D final verification

| Check | Result |
| --- | --- |
| `node db/setup.js test` with TEST_DB_NAME=railwayx_phase4_test | Fresh isolated database applied migrations 001–005. |
| `npm.cmd test` on railwayx_phase4_test | 30 passed, 0 failed, 0 skipped. All 19 prior auth and reservation cases passed. |
| Migration replay fixture | Preserved legacy confirmed and cancelled records and historic passengers. Complete routes backfilled [10,40), incomplete routes became unbounded, and PostgreSQL rejected an overlapping insert. Fixture schema was rolled back. |
| Parallel queue admission | With one RAC slot, parallel requests produced exactly one RAC passenger and one waiting passenger. |
| `npm.cmd audit --omit=dev --fetch-retries=0` | Passed, zero known vulnerabilities. |
| `git diff --check` and `git check-ignore -- .env` | Passed. Local .env remains ignored. |

## Phase 4C RAC and waiting list

- `node db/setup.js test` applied migration 005 to the populated isolated database. `npm.cmd test` passed 28 tests, with zero failures or skips.
- New cases covered per-journey RAC capacity, database rejection of occupied slot removal, FIFO wait-list positions, partially confirmed groups, same-class substitution, cancellation and expiry promotions, segment eligibility and concurrent cancellation.

## Phase 4B automatic expiration

- `node db/setup.js test` applied migration 004 on the isolated database.
- `npm.cmd test`: 24 passed, 0 failed, 0 skipped. Verified configured group deadline, periodic release including an unexpired member of a due group, retained history, parallel sweeps, confirmation versus expiry and zero work on a repeat sweep.

## Phase 4A segments

- PostgreSQL 18.6 reported btree_gist 1.8 available. Migration 003 succeeded against the populated railwayx_test database, retaining 61 bookings and 79 passenger rows with 79 whole-route backfills and zero mismatches.
- `npm.cmd test`: 22 passed, 0 failed, 0 skipped. Added segment validation, adjacent/overlapping availability, concurrent adjacent commits and concurrent overlap conflicts, and a direct PostgreSQL constraint rejection.

## Phase 3 authentication and ownership

| Check | Observed result |
| --- | --- |
| `node db/setup.js test` on railwayx_test and a fresh railwayx_phase3_test | Both passed. Migration 002 applied to the existing database. The fresh database applied 001 and 002, and a repeated setup was a no-op. |
| `npm.cmd test` | 19 passed, 0 failed, 0 skipped. All ten Phase 2 reservation cases still pass using authenticated bookings. The full suite passed on both isolated databases, including a final rerun on railwayx_phase3_test. |
| Credential and token checks | Successful registration/login/profile, no password hashes in HTTP responses, duplicate and simultaneous registrations, bad inputs, disabled legacy users, wrong credentials, missing and invalid tokens, expiration, issuer/audience/algorithm checks, and privilege escalation. |
| Authorization checks | Scoped history and cursor, identity from JWT, denial of other users' ID and PNR reads and transitions, role checks with promotion and demotion, disabled account access rejection and administrator ownership enforcement. |
| `npm.cmd audit --omit=dev --fetch-retries=0` | Passed with zero known vulnerabilities. jsonwebtoken 9.0.3 is the only new direct dependency. |
| Original database read-only verification | Three users, two bookings and no login_enabled column. All migration and test writes used isolated databases. |

## Phase 3 migration

- Read-only review found three original users and zero normalized email collisions. No hashes or personal fields were printed.
- `node db/setup.js test` applied migration 002 to railwayx_test. Immediately after migration and before auth enforcement, `npm.cmd test` passed all ten existing tests.

## Phase 2 reservation milestone

| Command or check | Result |
| --- | --- |
| `node db/setup.js dev` with DB_NAME=railwayx_phase2_dev | Created a separate development database, applied migration 001 and inserted a synthetic fixture. |
| `npm.cmd test` | Ten passed, zero failed or skipped on PostgreSQL 18.6. Repeated after the final hold timestamp change. |
| `TZ=Asia/Kolkata` with `npm.cmd test` | Ten passed, zero failed or skipped. The run date stayed a calendar string. |
| Isolation check | Configuration rejected the original database as a test target. A read-only check of the original found the same two bookings and two passenger rows as Phase 1 and no migration ledger. |
| Search and availability | Verified scheduled run dates, stop order, overnight departure metadata, leap date validity, normalized station codes, invalid dates, coach and class inventory, and foreign coach rejection. |
| Booking lifecycle | Verified multi-passenger booking, ID and case-insensitive PNR lookup, confirm/cancel, released seat reuse, malformed requests and invalid seat/journey/user IDs. |
| Atomicity and concurrency | Verified rollback after the second passenger hit an active-seat conflict. Two simultaneous HTTP requests produced 201 and 409, with one committed assignment per journey. The same physical seat was bookable on a different date. |
| Legacy holds and PNR | Mixed and expired holds returned 409 without partially confirming. Availability agreed with the index for simulated legacy drift. Forced PNR collisions retried and stopped after five attempts. |
| `npm.cmd update body-parser qs --no-fund --fetch-retries=0` and `npm.cmd ls body-parser qs` | Updated to body-parser 2.4.0 and qs 6.17.2 under Express 5.3.0. |
| `npm.cmd audit --omit=dev --fetch-retries=0` | Passed. npm reported zero known vulnerabilities. |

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
