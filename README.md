# RailwayX

RailwayX is a backend-focused full-stack railway reservation and simulated train-tracking project. Travelers can find trains, book berths for the legs they travel and manage bookings in a React app. PostgreSQL protects the inventory when multiple requests arrive together or a hold expires.

## What it does

- Search dated journeys by station pair. Browse stations, trains, coaches and physical seats. Check live availability by coach or class and travel segment.
- Register and sign in with expiring JWT access tokens. Read and manage your own bookings by ID or PNR. View paginated booking history.
- Book for up to 20 passengers. Confirm a temporary hold, cancel the whole booking, or opt into simplified RAC and waiting-list allocation.
- Follow synthetic train positions, progress and ETAs through read-only REST and Socket.IO. The simulator uses timetable and journey data. It has no live railway feed.
- Inspect liveness, dependency readiness, structured logs and optional token-protected metrics. Redis accelerates public search and supports rate limiting.

**Stack** JavaScript (CommonJS), Node.js 24, Express 5, PostgreSQL 18 with node-postgres, Redis, Socket.IO, Helmet, Pino, Swagger UI and the Node test runner.

The frontend uses React, Vite, React Router, Axios, Context, Socket.IO Client, Lucide and plain CSS. See the [setup guide](docs/SETUP.md) for startup and API configuration.

## How reservations work

Express routes and controllers validate input and call service modules. A journey is a dated run of a train. Its ordered stops define a half-open travel range, so A → B and B → C can reuse the same physical berth. A PostgreSQL GiST exclusion constraint rejects intersecting active allocations for the same journey and seat, including when a request read availability before another request committed.

The booking service locks the journey and writes the booking and passengers in one transaction. A normal booking holds every selected berth for 10 minutes by default. Confirmation requires every hold to be valid, and the expiry worker releases expired pending groups. Cancellation and expiry promote eligible queue passengers in the same transaction. RAC is a limited journey-wide standby tier, followed by a waiting list. Promotion prefers eligible RAC passengers, then earlier waiting-list entries, and assigns a berth of the requested class.

PostgreSQL is authoritative for users, inventory, ownership and queues. Redis caches schedule search with a TTL. Availability reads current PostgreSQL allocations. JWT middleware verifies the token and reloads the active account before accessing owner-scoped data. See the [architecture diagrams](docs/DIAGRAMS.md), [database schema](docs/DATABASE_SCHEMA.md) and [reservation decisions](docs/DECISIONS.md).

## Run locally

You need Node.js 24 and PostgreSQL 18. Redis is optional for local use and required for the full integration run. In PowerShell:

```powershell
npm.cmd ci
Copy-Item .env.example .env
```

Edit the ignored `.env` with local PostgreSQL credentials, a dedicated `DB_NAME` ending in `_dev`, and a random 32-byte `JWT_SECRET` encoded as 64 hex characters. Run:

```powershell
node db/setup.js dev
node server.js
```

The dev setup applies versioned migrations and adds a synthetic fixture. Save its station codes, dates and journey IDs. The example rider is disabled, so register a fresh synthetic account for the demo. Open [Swagger UI](http://localhost:3000/docs/) or [readiness](http://localhost:3000/api/ready). Use the [setup guide](docs/SETUP.md) for test and Redis configuration.

When using the React frontend, set `HTTP_ALLOWED_ORIGINS` and `TRACKING_ALLOWED_ORIGINS` to `http://127.0.0.1:5173` in the backend process. Run the frontend independently in a second terminal:

```powershell
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run dev
```

Open [RailwayX](http://127.0.0.1:5173/). Search using the fixture's station codes and origin date. The frontend includes reservation and queue workflows, PNR lookup and simulated tracking. [Local setup](docs/SETUP.md)

### Run with Docker

On a supported machine with Docker Engine and Compose, copy the template and set independent random database and JWT secrets:

```powershell
Copy-Item .env.docker.example .env.docker
docker compose --env-file .env.docker up --build -d
curl.exe --fail http://127.0.0.1:3000/api/ready
```

Compose waits for PostgreSQL and migrations. Demo seed data is opt-in. The [setup guide](docs/SETUP.md) covers prerequisites, optional seed and tracking, QA dependencies, logs, persistent volumes and shutdown. The Docker and GitHub Actions configurations passed static checks. Live container and GitHub-hosted verification remain pending.

## Explore the API

- [OpenAPI contract](api/openapi.json) and [API walkthrough](docs/API.md). Development serves Swagger UI at `/docs/` and the OpenAPI file at `/docs/openapi.json`.
- Import the [Postman collection](postman/RailwayX.postman_collection.json) and [local environment](postman/RailwayX.local.postman_environment.json). Set `from`, `to` and `date` from the seed, then run **Core reservation** in order. The collection stores the token and booking identifiers locally. The optional queue folder demonstrates RAC and waiting-list promotion.
- [Tracking demo and Socket.IO event reference](docs/TRACKING.md).

## Tests and local benchmark

Configure a distinct loopback `TEST_DB_NAME` ending in `_test` and an isolated `TEST_REDIS_URL`. Then run:

```powershell
node db/setup.js test
npm.cmd test
npm.cmd run test:coverage
npm.cmd audit
```

The final native suite passed **71 tests with 0 failures and 0 skips**. Coverage was **95.96% lines, 90.34% branches and 92.27% functions**. The Postman suite passed **36 requests and 55 assertions**. See [verification results](docs/TEST_RESULTS.md).

In the Phase 8 loopback benchmark, four concurrent clients sent 108 requests on a Ryzen 3 3250U Windows laptop with about 5.9 GiB usable RAM. Cold search measured 17.76 ms median and 297.75 ms p95. Warm search measured 13.25 ms median and 18.17 ms p95. Of 12 competing reservations across three journeys, three succeeded and nine returned expected conflicts. PostgreSQL retained one allocation per journey. The application, database, Redis and load generator shared the same machine and used synthetic data. [Full workload and measurements](docs/TEST_RESULTS.md#phase-8-local-benchmark)

## Repository map

| Path | Contents |
| --- | --- |
| `server.js`, `src/` | HTTP server, services, auth, tracking, Redis and observability |
| `frontend/` | React application, API and Socket.IO clients, styles and frontend tests |
| `db/` | PostgreSQL migrations and synthetic seed |
| `api/`, `postman/`, `public/` | OpenAPI, request collection, Swagger UI and tracking demo |
| `test/` | Native integration tests and benchmark |
| `docs/` | Setup, diagrams and verification |
| `Dockerfile`, `compose*.yaml`, `.github/workflows/` | Local packaging and CI configuration |

## Limits and future work

The fare is a flat demo amount. The system cancels whole bookings, uses journey-wide RAC slots and does not verify email or implement password recovery, refresh tokens or payments. The simulator and metrics are process-local. Multi-instance operation would need coordinated tracking and shared event fan-out. Future work includes migration-role separation for public deployments, verified container and CI runs, and load testing on representative infrastructure.

For release steps and hosted verification, see [publishing RailwayX](docs/PUBLISHING.md).
