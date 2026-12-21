# RailwayX — Secure and Concurrency-Safe Railway Reservation System

RailwayX is a backend-focused railway reservation project. It supports concurrency-safe, segment-aware berth allocation, group booking, automated RAC and waiting-list promotion, and passenger-level cancellation.

RailwayX is an independent educational reservation system. It has no affiliation with Indian Railways or IRCTC. The public demo uses synthetic inventory, fares and refunds. Demonstration tickets are invalid for travel.

## Start the synthetic demo

Install Node.js 24 and PostgreSQL 18. Create an ignored local environment from the example, configure PostgreSQL credentials, select a new `railwayx_synthetic_dev` database and set `MAIL_TRANSPORT=local`. Generate a local JWT secret. See [setup](docs/SETUP.md) for the settings and how to read an OTP from the local mailbox.

```powershell
npm.cmd ci
npm.cmd --prefix frontend ci
node db/setup.js dev
```

Use the station codes and dates printed by the fixture command. In separate terminals:

```powershell
node server.js
npm.cmd run portfolio:web
```

Open [RailwayX](http://127.0.0.1:5173/). The optional [historical import](docs/DATA_SOURCES.md) requires a user-supplied CSV. Synthetic setup works without that dataset.

## What to demonstrate

1. Register, verify the email code and sign in.
2. Select a train and class, then enter up to six passengers and their berth preferences.
3. Review the simulated fare, allocate berths and confirm the temporary hold.
4. Open the booking by PNR or from My Bookings and download the PDF.
5. Cancel one passenger, compare the remaining berths and simulated refund, then download the updated ticket.

PostgreSQL transactions serialize writes per journey. Half-open station ranges and a GiST exclusion constraint let adjacent segments share a physical berth and reject conflicting overlapping reservations. RAC and waiting-list promotion run in the inventory-changing transaction. Refund records and booking email events commit with the corresponding state change. [Architecture](docs/ARCHITECTURE.md) · [Allocation](docs/BERTH_ALLOCATION.md) · [Cancellation](docs/BERTH_ALLOCATION.md#passenger-cancellation-and-simulated-refunds)

## Architecture

```mermaid
flowchart LR
  Browser[React and Vite] --> API[Express API]
  API --> DB[(PostgreSQL)]
  API --> Cache[(Optional Redis)]
  API --> PDF[PDFKit]
  DB --> Worker[Expiry and email workers]
  Worker --> Mail[SMTP or local mailbox]
```

Trains have ordered station stops, coaches and berths. Dated journeys carry bookings and passenger assignments. PostgreSQL stores sessions, cancellation records and outbox events. [Database schema](docs/DATABASE_SCHEMA.md) ? [Authentication](docs/AUTHENTICATION.md) ? [Outbox and email](docs/EMAIL_DELIVERY.md)

## Stack and repository

| Directory | Responsibility |
| --- | --- |
| `src/` | Express routes, domain services, scrypt, JWT sessions, PostgreSQL, Redis, PDFKit and Nodemailer |
| `frontend/` | React and Vite pages, Axios, routing and plain CSS |
| `db/` | SQL migrations, development fixtures and historical import tooling |
| `test/` | Node test runner, PostgreSQL integration, concurrency and Redis recovery |
| `api/`, `postman/` | OpenAPI and importable HTTP workflows |
| `docs/` | Setup, data provenance and QA |

Swagger UI is at [localhost:3000/docs/](http://localhost:3000/docs/) in the default development configuration. The specification is [api/openapi.json](api/openapi.json). Import the [Postman collection](postman/RailwayX.postman_collection.json) and [environment template](postman/RailwayX.local.postman_environment.json) for individual requests. Use the local inbox or SMTP to get the code before manually sending the verification request.

## Verification and limitations

The release passed 71 backend tests, four frontend unit tests, one frontend integration test and a production build. A fresh synthetic database passed the train-search smoke test. Docker runtime and hosted CI remain unverified.

Follow the [test commands](docs/SETUP.md#qa-commands) and see [recorded results](docs/TEST_RESULTS.md). [Docker Compose](docs/SETUP.md#docker-quick-start) and [hosted CI](docs/PUBLISHING.md#check-the-first-hosted-ci-run) have separate runtime checks. SMTP requires your own configuration for inbox delivery. Local mailbox verification writes messages to files. Queue capacity and refunds follow the documented RailwayX policy. No payment is collected.


