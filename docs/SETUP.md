# RailwayX setup

## Dedicated reservation demonstration

Install Node.js 24 and PostgreSQL 18. For a fresh clone, create an ignored `.env` from `.env.example`. Use loopback PostgreSQL, set the credentials for a role that can create the demo database, and choose a new name ending in `_dev`, such as `railwayx_synthetic_dev`. Generate a 32-byte hex JWT secret locally. Set `HTTP_ALLOWED_ORIGINS=http://127.0.0.1:5173` and `MAIL_TRANSPORT=local` to use the development inbox documented in [Email delivery](EMAIL_DELIVERY.md). Redis is optional. Do this in a fresh clone or with per-terminal overrides if you already have a working private environment.

```powershell
npm.cmd ci
npm.cmd --prefix frontend ci
node db/setup.js dev
```

The last command applies migrations and prints synthetic station codes and journey dates. Run `node server.js` in one terminal and `npm.cmd run portfolio:web` in another. Open [RailwayX](http://127.0.0.1:5173/). Use the printed route and date. Register a demo account, retrieve the OTP from the local mailbox and verify it. The automatically seeded fixture identity is disabled for interactive sign-in. The same synthetic fixture is available from the Compose demo profile using a separate container database.

## Historical portfolio demonstration

This optional workflow requires a separately obtained CSV and explicit commands. It does not run during startup. See [source attribution and import](DATA_SOURCES.md#data-import). If a local historical reservation database is already configured, its existing start command stays `npm.cmd run portfolio:api`. It uses the dedicated database and never seeds on startup.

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
