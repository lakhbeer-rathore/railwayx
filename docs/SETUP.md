# RailwayX setup

## Historical portfolio demonstration

Use the 2017 CSV in a dedicated `railwayx_realdata_dev` database. Run `npm.cmd run reference:import`, then set `DB_NAME=railwayx_realdata_dev` in the ignored `.env`. Keep the port and CORS settings from the local setup below. Stop the older backend before restarting on port 3000. [Dataset location and licence](DATA_SOURCES.md) · [Import verification](DATA_IMPORT.md)

```powershell
npm.cmd run portfolio:api
```

In the frontend terminal:

```powershell
npm.cmd run portfolio:web
```

Try `[local reference example omitted]` → `[local reference example omitted]` ([local reference example omitted], historical code for Mumbai Central), `[local reference example omitted]` → `[local reference example omitted]` ([local reference example omitted]), or `[local reference example omitted]` → `[local reference example omitted]` (90001). Use a **boarding date** today through 29 days from the API startup date in IST. Search may also list reference services without simulated reservation inventory. For an overnight intermediate stop, the displayed origin date can differ from the selected boarding date.

Choose a class and use **Book now** to reach automatic allocation. For a demo, add four passengers, choose berth preferences, review, allocate and confirm the hold. The first full-group allocation uses the existing temporary hold. Open tracking from results or the ticket and subscribe to the historical timetable timeline. Use `TRACKING_MODE=demo` for accelerated time or `timetable` for date-based simulation.

## Portfolio demonstration

Use this setup when you want a recognizable catalog in the React app. RailwayX uses real station names and codes as reference data. Train numbers, routes, schedules, fares, availability and simulated tracking are made for this local demonstration. Use official sources for actual railway information. [Indian Railways station directory](https://indianrailways.gov.in/station_name.pdf)

For a fresh clone, copy `.env.example` to `.env` if it does not yet exist. Configure local PostgreSQL credentials and a 64-character hexadecimal `JWT_SECRET`. Set `DB_NAME=railwayx_portfolio_dev`, `HTTP_ALLOWED_ORIGINS=http://127.0.0.1:5173` and `TRACKING_ALLOWED_ORIGINS=http://127.0.0.1:5173`. For accelerated tracking, set `TRACKING_DEMO_ENABLED=true`, `TRACKING_MODE=demo`, `TRACKING_TIME_SCALE=60` and `TRACKING_DEMO_LEAD_SECONDS=3`. The existing local workspace has these settings in its ignored environment file.

Run once or use the setup built into API startup. PostgreSQL needs to allow the configured role to create the database, or a local administrator can provision it first.

```powershell
npm.cmd ci
npm.cmd run portfolio:setup
npm.cmd run portfolio:api
```

Run the web app in a second terminal:

```powershell
npm.cmd --prefix frontend ci
npm.cmd run portfolio:web
```

Use [RailwayX](http://127.0.0.1:5173/) and register a synthetic account. If an older RailwayX backend is running on port 3000, stop it with Ctrl+C in its terminal before starting the portfolio API. The port 5173 frontend may keep running and reconnect to the restarted API. The backend's [readiness endpoint](http://127.0.0.1:3000/api/ready) reports PostgreSQL and Redis status.

`portfolio:setup` targets only the loopback PostgreSQL database `railwayx_portfolio_dev`, applies migrations 001–005 and loads 14 stations, 8 trains, 24 coaches and 368 berths. The database uses the existing Sleeper (`SL`), 3AC (`3A`) and 2AC (`2A`) class codes. Each run has two RAC slots and falls back to the existing waiting-list policy when filled. The seed uses stable natural keys and an advisory transaction lock. On a later date it adds missing journeys without changing existing ones or booking history. The generic `dev` command and the automated tests use their own separate fixtures.

The startup log prints the first and last usable **origin dates**. The window covers today through the following 29 days in India Standard Time. The first run on 20 December 2026 seeded dates through 18 January 2027. Choose any printed date with any route below.

| Search from | Search to | Demo service |
| --- | --- | --- |
| synthetic example (`synthetic example`) | synthetic example (`synthetic example`) | 90101 via Dewas and Ujjain |
| synthetic example (`synthetic example`) | synthetic example (`synthetic example`) | 90102 via Ujjain and Dewas |
| synthetic example (`synthetic example`) | Nagpur Junction (`NGP`) | 90103 via Itarsi, arriving the next day |
| Nagpur Junction (`NGP`) | synthetic example (`synthetic example`) | 90104 via Itarsi |
| Mumbai Central (`MMCT`) | Ahmedabad Junction (`ADI`) | 90105 via Surat and Vadodara |
| Ahmedabad Junction (`ADI`) | Mumbai Central (`MMCT`) | 90106 via Vadodara and Surat |
| New Delhi (`synthetic example`) | Agra Cantt (`AGC`) | 90107 via Mathura |
| New Delhi (`synthetic example`) | Kota Junction (`KOTA`) | 90108 via Mathura |

Try `[local reference example omitted]` → `[local reference example omitted]` for a shorter segment of 90101. To see the queue, book all six 2AC berths for one journey and the same segment, then make three queue-enabled requests. The first two can enter RAC and the third can waitlist. Cancel the initial booking and refresh the queued bookings to see promotion. From a search result, choose **Track**, then **Subscribe**. Demo mode advances from the API process's startup clock. Restart the API to replay a journey that has already finished.

In pgAdmin, open the Query Tool under **Databases → railwayx_portfolio_dev**. These read-only queries identify the connection and scheduled dates:

```sql
SELECT current_database();
SELECT code, name FROM stations ORDER BY name;
SELECT t.train_number, j.journey_date, j.id AS journey_id
FROM train_journeys j JOIN trains t ON t.id = j.train_id
WHERE t.train_number = 90101 AND j.status = 'SCHEDULED'
ORDER BY j.journey_date;
```

Development Redis uses `redis://127.0.0.1:6380/0` with namespace `railwayx:portfolio` when configured. After a reboot, restart the optional portable Redis process using the next section. PostgreSQL and bookings remain available while Redis is down.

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

## Docker quick start

Use a supported Linux-container Docker Engine with Compose v2 or later. Confirm `docker version` shows both client and server, and run `docker compose version`. On a supported Windows computer, verify hardware virtualization and WSL 2.1.5 or later, then install and start Docker Desktop using its WSL 2 backend. Enable or update WSL only with the machine owner's approval. Docker lists 8 GB system RAM. The verified development laptop has 5.94 GiB usable RAM and no Docker or WSL. Use a Docker-capable machine for this verification or use the native setup above. [Docker Desktop Windows requirements](https://docs.docker.com/desktop/setup/install/windows-install/)

In PowerShell, create the ignored environment file once. Open it and fill both blank secrets with independent 32-byte random keys encoded as 64 hex characters. Generate each value with `node -p "require('node:crypto').randomBytes(32).toString('hex')"` in a private terminal. The template enables Swagger UI at `/docs/` for the local demo. Set `RAILWAYX_API_DOCS_ENABLED=false` to disable it, including when reusing the template for a production configuration.

```powershell
Copy-Item .env.docker.example .env.docker
docker compose --env-file .env.docker config --quiet
docker compose --env-file .env.docker up --build -d
docker compose --env-file .env.docker ps -a
curl.exe --fail http://127.0.0.1:3000/api/health
curl.exe --fail http://127.0.0.1:3000/api/ready
```

For a standalone image build, run `docker build -t railwayx:local .`. Compose publishes only the loopback HTTP port. Set `RAILWAYX_HTTP_PORT` to a free port if 3000 is taken. Native PostgreSQL and Redis can keep running while the app stack runs. Redis takes no durable data and can be disabled by setting `RAILWAYX_REDIS_URL=`. A Redis outage can yield HTTP 200 with `degraded` readiness. PostgreSQL failure yields HTTP 503.

### Migrations and optional tracking fixtures

PostgreSQL initializes the `railwayx_container` database on an empty volume. The one-shot migration job runs the versioned SQL and must exit successfully before Compose starts the app. When upgrading, back up first, update the checked-out code, then run:

```powershell
docker compose --env-file .env.docker stop app
docker compose --env-file .env.docker build app
docker compose --env-file .env.docker run --rm migrate
docker compose --env-file .env.docker up -d app
```

Resume traffic once the migration command exits zero and the readiness endpoint passes. Each migration runs once under the existing advisory lock and checksum ledger. Keep existing migration files byte-stable apart from line endings and add a new numbered file for schema changes.

Set `RAILWAYX_TRACKING_DEMO_ENABLED=true`, `RAILWAYX_TRACKING_MODE=demo` and `RAILWAYX_TRACKING_TIME_SCALE=60` in `.env.docker` and recreate the app with `docker compose --env-file .env.docker up -d`. In development mode only, run the demo seed explicitly:

```powershell
docker compose --env-file .env.docker --profile demo run --rm seed
```

Each seed invocation adds a new synthetic fixture. Open `http://127.0.0.1:3000/tracking/?journey=<journey-id>` using an ID from the printed `journeys` array. The seeded rider has login disabled. Register a separate demo account to exercise booking. See the manual tracking verification steps above.

### Logs, shutdown and PostgreSQL persistence

```powershell
docker compose --env-file .env.docker logs --tail=100 app migrate postgres redis
docker compose --env-file .env.docker restart postgres app
docker compose --env-file .env.docker down
```

Normal `down` sends the app a termination signal and retains the named PostgreSQL volume. `down --volumes` deletes that database volume and its contents. Keep the same Compose project name and database credentials when restarting. The official PostgreSQL image uses the initial password only when initializing an empty volume. For an existing volume, coordinate a database password rotation with the corresponding environment update. [PostgreSQL Docker storage guide](https://docs.docker.com/guides/postgresql/immediate-setup-and-data-persistence/)

To back up, use a fresh filename and store the dump outside Git with restricted access:

```powershell
docker compose --env-file .env.docker exec -T postgres pg_dump -Fc -U railwayx -d railwayx_container -f /tmp/railwayx.dump
docker compose --env-file .env.docker cp postgres:/tmp/railwayx.dump ./railwayx.dump
```

Verify the dump with `pg_restore --list` and rehearse restoration into a fresh isolated PostgreSQL database. If startup stalls, inspect `ps -a` and migration logs first. Check disk space and container memory on a slow host. The local stack shares a database owner between app and migration jobs. A public deployment would need separate application permissions and deployment-managed secrets.

### Isolated container dependencies for tests

Run this in a dedicated PowerShell session. Reuse the same disposable password for the QA volume between runs. Keep the application database out of `TEST_DB_NAME`.

```powershell
$env:RAILWAYX_TEST_DB_PASSWORD = 'replace-with-your-disposable-qa-password'
docker compose -f compose.test.yaml up -d --wait
$env:DB_HOST = '127.0.0.1'
$env:DB_PORT = '55432'
$env:DB_USER = 'railwayx_qa'
$env:DB_PASSWORD = $env:RAILWAYX_TEST_DB_PASSWORD
$env:DB_NAME = 'railwayx_qa_workspace'
$env:DB_SSL = 'false'
$env:TEST_DB_NAME = 'railwayx_compose_test'
$env:TEST_REDIS_URL = 'redis://127.0.0.1:16380'
npm.cmd ci
node db/setup.js test
npm.cmd run test:coverage
docker compose -f compose.test.yaml down
```

Tests load their own synthetic fixtures. The QA project uses different ports and a separate volume. Ordinary shutdown keeps the QA volume. GitHub Actions runs equivalent isolated dependencies with dynamic host ports, syntax checks, coverage and audit, plus a Compose smoke job for build, migrations, seed, readiness, Redis degradation and recovery, restart persistence and shutdown. It runs on pushes, pull requests and manual dispatch. No remote or Actions run was available during Phase 9.
