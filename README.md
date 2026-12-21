# RailwayX

RailwayX is a full-stack railway reservation application built around a PostgreSQL allocation engine. It solves a specific inventory problem: multiple passengers can use the same berth on separate legs of a journey, while simultaneous requests must never reserve overlapping legs.

RailwayX is an independent portfolio project with no affiliation with Indian Railways or IRCTC. Inventory, fares, confirmations and refunds are simulated. Its tickets are invalid for travel.

## Features

- Train and station search, ordered routes, and class- and segment-level availability.
- Automatic or manual allocation for up to six passengers, expiring holds, and RAC and waiting-list promotion.
- Email verification, password recovery, short-lived JWTs backed by revocable PostgreSQL sessions, and owner-scoped bookings.
- PNR lookup, booking history, passenger-level cancellation, simulated refunds, PDF tickets, and asynchronous booking email.

## Architecture

```mermaid
flowchart LR
    Web[React and Vite] --> API[Express REST API]
    API --> DB[(PostgreSQL)]
    API --> Redis[(Optional Redis)]
    API --> PDF[PDFKit]
    DB --> Workers[Hold expiry and email workers]
    Workers --> Mail[SMTP or local mailbox]
```

The Express modular monolith uses Node.js 24 and JavaScript. PostgreSQL 18 stores routes, dated journeys, inventory, bookings, sessions, and the email outbox. React, Vite, Axios, and plain CSS provide the web client. Redis caches scheduled train searches and provides shared request limits. Booking availability and allocation use PostgreSQL directly.

Reservation transactions lock the journey before changing booking state. A GiST exclusion constraint rejects overlapping active allocations for the same journey and berth. Half-open ranges let adjacent legs share one berth. Cancellation, refund records, queue promotion, and email intent can commit together. SMTP delivery runs separately and retries failures. [Architecture](docs/ARCHITECTURE.md) · [Allocation and concurrency](docs/BERTH_ALLOCATION.md) · [Schema](docs/DATABASE_SCHEMA.md) · [Authentication](docs/AUTHENTICATION.md) · [Email delivery](docs/EMAIL_DELIVERY.md)

## Run locally

Install Node.js 24 and PostgreSQL 18. In PowerShell, create an ignored environment file and follow the [setup guide](docs/SETUP.md) to configure a new synthetic development database, a JWT secret, and the local development mailbox.

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd ci
npm.cmd --prefix frontend ci
node db/setup.js dev
```

Run `node server.js` and `npm.cmd run portfolio:web` in separate terminals. Open [the app](http://127.0.0.1:5173/) and search using the station codes and dates printed by the fixture command. Use a synthetic account and retrieve its verification code from the local mailbox.

The API exposes [Swagger UI](http://127.0.0.1:3000/docs/) in the default development configuration. Explore the [32-operation OpenAPI specification](api/openapi.json), [API guide](docs/API.md), or [Postman collection](postman/RailwayX.postman_collection.json) with its [local environment template](postman/RailwayX.local.postman_environment.json).

## Test and CI

Run `npm.cmd test` against a dedicated PostgreSQL test database. Use `npm.cmd run test:coverage`, `npm.cmd --prefix frontend test`, and `npm.cmd --prefix frontend run build` for coverage, frontend tests, and the production build. See [test setup](docs/SETUP.md#qa-commands) for migrations, Redis, and frontend integration. The documented native coverage run reported **93.54% lines, 87.56% branches, and 92.11% functions**. [Verification results](docs/TEST_RESULTS.md)

The [GitHub Actions run for v1.0.0](https://github.com/lakhbeer-rathore/railwayx/actions/runs/50789801368) passed frontend tests and build, backend integration and coverage, and the Compose smoke test. [Docker Compose setup](docs/SETUP.md#docker-quick-start) starts the API and database with an explicit migration job and an optional synthetic seed profile.

## Repository layout

| Path | Purpose |
| --- | --- |
| `src/`, `server.js` | Express API, domain services, infrastructure, and workers |
| `frontend/` | React client and frontend tests |
| `db/` | Migrations, synthetic fixtures, and optional historical import |
| `test/`, `.github/workflows/` | Backend tests, concurrency checks, and CI |
| `api/`, `postman/`, `docs/` | API contract, request examples, and engineering documentation |

## Limitations

Timetable data is historical and optional. The public setup uses synthetic fixtures. RAC, wait-list promotion, and refunds follow a simplified application policy. The app provides no real payments, live train tracking, or cloud deployment. See [data sources and attribution](docs/DATA_SOURCES.md) for the historical dataset and redistribution status.
