# RailwayX setup

## Dedicated reservation demonstration

Use Node.js 24, PostgreSQL 18 and PostgreSQL's `pg_dump` and `pg_restore` on PATH. The configured local role must have database creation permission or a database administrator can provision the dedicated empty target. Redis is optional.

1. Create an ignored `.env` from [the example](../.env.example) if you do not have one. Retain existing database credentials and the JWT key. For a fresh setup, generate a key locally using `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` and put it in `JWT_SECRET`.
2. Set `DB_NAME=railwayx_reservation_dev` and `HTTP_ALLOWED_ORIGINS=http://127.0.0.1:5173` for native development. Use `MAIL_TRANSPORT=local` or set up [SMTP](EMAIL_DELIVERY.md). Keep the same loopback host name in the browser and frontend configuration to use the refresh cookie.
3. If `railwayx_realdata_dev` does not exist, follow the [historical import](#historical-portfolio-demonstration) first.
4. Install dependencies and initialize the demonstration.

```powershell
npm.cmd ci
npm.cmd --prefix frontend ci
npm.cmd run reservation:setup
npm.cmd run reservation:demo
```

`reservation:setup` initializes the snapshot once and applies migrations. `reservation:migrate` applies schema changes to the dedicated database. `reservation:demo` applies migrations and adds missing dates for the 50 selected trains. Re-run it to extend the 30-day IST calendar.

The snapshot preserves the historical catalog and its bookings. Compatible accounts from earlier local databases are copied without changing their password hashes. Conflicting account credentials and earlier catalog-specific bookings remain in their source databases. The temporary snapshot archive is created outside the workspace and removed after restore. Run the setup on trusted local PostgreSQL using PostgreSQL client tools that match the server.

Start in separate terminals.

```powershell
npm.cmd run portfolio:api
npm.cmd run portfolio:web
```

Open [RailwayX](http://127.0.0.1:5173/) and check [readiness](http://127.0.0.1:3000/api/ready). Stop older servers through their own terminals if a port is already in use. The API launcher selects `railwayx_reservation_dev` and starts the server without migrations, data import or seeding. A dedicated Redis namespace separates cached journey identifiers from older catalogs.

Try `[local reference example omitted]` to `[local reference example omitted]` on a future boarding date within the current window. Select Sleeper, enter four synthetic passengers, confirm the hold, download the PDF, then cancel one passenger. Use [other demo routes](DEMO_ROUTES.md) and the [email guide](EMAIL_DELIVERY.md).

## Historical portfolio demonstration

Obtain the CSV through the official source in [DATA_SOURCES.md](DATA_SOURCES.md). Place it at `data/Train_details_22122017.csv` and run `npm.cmd run reference:import` to import into `railwayx_realdata_dev`. Keep the raw file and audit output local. See [DATA_IMPORT.md](DATA_IMPORT.md). The historical import target remains separate from the final reservation database.

## Portfolio demonstration

`npm.cmd run portfolio:setup` is the earlier synthetic catalog setup for `railwayx_portfolio_dev`. For the current reservation demonstration, use the dedicated commands above. The original database is outside the seeding and migration targets.

## Optional local Redis

Use an existing local Redis process. On Windows, start the portable binary in its own directory.

```powershell
./redis-server.exe --bind 127.0.0.1 --port 6380 --protected-mode yes --save '""' --appendonly no
```

Set `REDIS_URL=redis://127.0.0.1:6380` in the ignored backend environment. A blank value disables Redis. PostgreSQL remains required. [Runtime behavior](ARCHITECTURE.md#dependency-boundaries)

## QA commands

Point the suite at a new loopback PostgreSQL target ending in `_test`. With a separate test Redis listener, run the suite below. Omitting `TEST_REDIS_URL` skips the live Redis cases.

```powershell
$env:TEST_DB_NAME = 'railwayx_release_qa_test'
$env:TEST_REDIS_URL = 'redis://127.0.0.1:16379'
node db/setup.js test
npm.cmd test
npm.cmd run test:coverage
npm.cmd --prefix frontend test
npm.cmd --prefix frontend run test:integration
npm.cmd --prefix frontend run build
npm.cmd audit
npm.cmd --prefix frontend audit
```

Run only against the designated test services. See [test evidence](TEST_RESULTS.md).

Run the import fixture in its own new, empty test target.

```powershell
$env:TEST_DB_NAME = 'railwayx_reference_phase13_test'
node db/setup.js test
npm.cmd run test:reference
```

## Docker quick start

On a host with Docker Engine and Compose, copy `.env.docker.example` into an ignored `.env.docker` and fill in the database password and JWT secret. Container data uses a separate named PostgreSQL volume. Compose launches an idempotent migration service before Express.

```powershell
docker compose --env-file .env.docker up --build -d
docker compose --env-file .env.docker ps
docker compose --env-file .env.docker logs app migrate
```

For optional synthetic fixtures on the Compose development database:

```powershell
docker compose --env-file .env.docker --profile demo run --rm seed
```

Use the native frontend launcher against the Compose API port or serve the built frontend behind a same-site reverse proxy. For Vite, set `RAILWAYX_HTTP_ALLOWED_ORIGINS=http://127.0.0.1:5173` in the ignored Compose environment. Set `RAILWAYX_API_DOCS_ENABLED=true` to expose Swagger while checking locally. Set the `RAILWAYX_SMTP_*` and `RAILWAYX_MAIL_FROM*` values declared in [compose.yaml](../compose.yaml) for real mail. Compose supplies a container-local PostgreSQL catalog. The historical snapshot demo uses the native database instructions above.

For a graceful stop that preserves named volumes run `docker compose --env-file .env.docker stop`. For hosted runtime verification see [publishing](PUBLISHING.md).
