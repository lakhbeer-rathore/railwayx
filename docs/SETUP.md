# Local PostgreSQL setup

## Optional local Redis

Use a supported Redis instance or a dedicated loopback development process. On this Windows workstation, the Phase 5 checks used the community Redis 8.12.2 x64 Cygwin portable ZIP, without the service installer. Download the ZIP, verify its SHA-256 against the release metadata and extract it into a user-owned directory. [Portable Windows release](https://github.com/redis-windows/redis-windows/releases/tag/8.12.2)

From the extracted folder, run `./redis-server.exe --bind 127.0.0.1 --port 6380 --protected-mode yes --save '""' --appendonly no` in Windows PowerShell. Set `REDIS_URL=redis://127.0.0.1:6380` in the ignored .env for development. For tests, start another process with port 16379 and use a distinct namespace. Keep the endpoints on loopback. A blank REDIS_URL disables Redis and the API still starts. Stop your foreground instance with Ctrl+C. Use a non-service binary for the commands above.

REDIS_CONNECT_TIMEOUT_MS defaults to 1000 and REDIS_COMMAND_TIMEOUT_MS to 250. The process reconnects with node-redis backoff and skips offline command queuing. Use a separate REDIS_NAMESPACE for each environment sharing a Redis instance.

For the complete suite in Windows PowerShell, set `$env:TEST_REDIS_URL = 'redis://127.0.0.1:16379'` and run `npm.cmd test` after preparing the isolated PostgreSQL test database. The live tests use a random Redis namespace and simulate outages through their own loopback TCP proxy. Omitting TEST_REDIS_URL runs the PostgreSQL suite and explicitly skips the live Redis group. Never point the test variable at a shared production service.

Search keys look like `railwayx:local:search:v1:[local reference example omitted]:[local reference example omitted]:2030-03-01`. REDIS_SEARCH_TTL_SECONDS defaults to 60. After a schedule commit, delete only exact affected keys if known. For bulk changes or urgent invalidation, bump REDIS_SEARCH_CACHE_VERSION and restart app instances together so in-flight readers using the previous version cannot refill the new namespace. Old keys expire naturally. The key date is the journey's scheduled origin date.

Rate configuration defaults to a 60-second RATE_LIMIT_WINDOW_SECONDS. The defaults per window are registration 10, login 20, search 120, availability 120, and booking creation 30. Use the RATE_LIMIT_* variables in .env.example to set thresholds. The API returns HTTP 429 and Retry-After after the configured threshold. For a Redis ACL, allow GET/SET and the small EVAL limiter with INCR/PTTL/PEXPIRE scoped to the app namespace. Keep credentials in the ignored environment configuration.

## PostgreSQL and application

Install Node.js 24 and PostgreSQL 18, then run `npm ci`. For a fresh configuration, copy .env.example to .env and enter local PostgreSQL credentials. Keep an existing .env intact. Use a dedicated empty database ending in _dev for synthetic development data. Use a different database ending in _test for integration tests.

Generate a 32-byte random JWT signing key encoded as 64 hex characters and set JWT_SECRET in the ignored .env. For a one-session PowerShell key, run `$env:JWT_SECRET = node -p "require('node:crypto').randomBytes(32).toString('hex')"`. JWT_ACCESS_TTL_SECONDS defaults to 900 and accepts 60–3600. The application fails at startup if the key or lifetime is invalid. The integration suite uses a randomly generated key in its own process.

- `node db/setup.js dev` creates the development database if needed, migrates it and prints a new synthetic fixture with journey, seat and user IDs. Run `node server.js` to use that database when DB_NAME points to it.
- `node db/setup.js test` prepares TEST_DB_NAME, defaulting to railwayx_test. Run it again after adding migrations. Use a role with CREATEDB for provisioning, or have a local administrator create the target database and grant your role ownership first.
- `npm test` runs the HTTP/PostgreSQL integration suite. It verifies the test database identity and migration ledger before writing synthetic fixtures. Each run creates a distinct fixture set so repeated runs require no truncation or deletion. Synthetic rows accumulate only in the test database.

The migration runner uses transactional DDL, a database-local advisory lock and a checksum ledger. An existing untracked RailwayX schema causes migration to fail and roll back. The original database needs no migration for Phase 2.

For manual smoke testing, use the journey and seat fixtures printed by development setup. Search with `GET /api/trains/search?from=<from>&to=<to>&date=2030-03-01` and inspect seats with `GET /api/journeys/<journeyId>/seats?coachId=<coachId>` or `?coachClass=SL`.

1. Register with `POST /api/auth/register` and JSON fields name, email and password. Passwords must be 12–256 UTF-8 bytes. The development fixture account has login disabled. Register a new account for manual use.
2. Log in with `POST /api/auth/login` using email and password. Pass the returned accessToken as `Authorization: Bearer <token>` to `GET /api/auth/me` and all booking endpoints.
3. Create a pending booking with `POST /api/bookings` and JSON fields journeyId and passengers. Each passenger needs name, age and seatId. Use its ID with `PATCH /api/bookings/<id>/confirm` or `/cancel`.
4. List your bookings with `GET /api/bookings?limit=20`. Pass the returned nextBeforeId as beforeId for the next page.

For a segment, include both from and to station codes on booking and availability requests. Omitting both selects the entire journey. Set `allowWaitlist: true` to accept immediate confirmation on a suitable full berth or admission to RAC or the waiting list. The requested seat defines the class and preference. Promotions can assign another full berth of the same class. Query booking details for passenger reservation_status and waitlist_position.

SEAT_HOLD_SECONDS defaults to 600. SEAT_EXPIRY_SWEEP_MS defaults to 5000. The worker starts with `node server.js`. For synthetic journeys, set rac_capacity on the journey in PostgreSQL as a trusted operator before accepting bookings. It defaults to 2, with 0 disabling RAC. Reductions that would discard occupied slots are rejected. Increasing capacity takes effect on the next queue pass.

The browser tracking demo is available under /tracking/ with synthetic journeys. See [tracking setup and event reference](TRACKING.md).

## Hardening settings and verification

- PORT, DB_HOST, DB_NAME, DB_USER and JWT_SECRET are checked at startup. Use DB_SSL=true with a trusted server certificate when using TLS for PostgreSQL. DB_POOL_MAX defaults to 10.
- LOG_LEVEL defaults to info. Prefer structured application stdout logs. Set METRICS_TOKEN only for an operator endpoint, using a separate random 64-character hex value, and send it in the Authorization bearer header over a protected connection.
- HTTP_ALLOWED_ORIGINS and TRACKING_ALLOWED_ORIGINS accept comma-separated exact origins. TRUSTED_PROXY_CIDRS is blank by default. Only list proxies that you control and that replace incoming forwarding headers. For a TLS-terminating proxy, configure the public Socket.IO origin explicitly.
- HTTP_JSON_LIMIT_BYTES defaults to 65536. Request reception defaults to 30 seconds and the shutdown deadline to 10 seconds. NODE_ENV=production enables HSTS and disables the tracking demo assets by default.
- To read the catalogs, request /api/stations or /api/trains with page and limit. Defaults are page 1 and 50 rows, with a maximum limit of 100. Follow nextPage until null. Booking history still uses beforeId.

For visual tracking verification, seed the isolated development database, set TRACKING_DEMO_ENABLED=true, TRACKING_MODE=demo and TRACKING_TIME_SCALE=60, then start `node server.js`. Open /tracking/?journey=<seed-id> on the same HTTP origin. Confirm the browser shows Connected. Click Subscribe and confirm speed, coordinates and progress change. Click Unsubscribe and confirm the display stops receiving updates. Check the browser console for CSP or connection errors. The automated suite covers the HTTP assets, headers and Socket.IO stream.

## QA commands

With isolated PostgreSQL and Redis running, set `$env:TEST_DB_NAME = 'railwayx_phase8_test'` and `$env:TEST_REDIS_URL = 'redis://127.0.0.1:16379'`. Run `node db/setup.js test`, `npm.cmd test` and `npm.cmd run test:coverage`. Node reports line, branch and function coverage for loaded server and src files.

For the benchmark, point TEST_DB_NAME at a separate local database ending in _test, such as railwayx_phase8bench_test. Run setup for that database and then `npm.cmd run benchmark` when the integration suite is idle. The script seeds synthetic bookings and runs 108 requests with a concurrency of four. Its Redis keys use a random namespace and expire. Synthetic database rows are retained across runs.
