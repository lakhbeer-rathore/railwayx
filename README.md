# RailwayX — Secure and Concurrency-Safe Railway Reservation System

RailwayX is a backend-focused railway reservation project. It supports concurrency-safe, segment-aware berth allocation, group booking, automated RAC and waiting-list promotion, and passenger-level cancellation.

RailwayX is an independent educational project and is not affiliated with Indian Railways or IRCTC. The curated catalog comes from a 2017 reference timetable. Daily operations, available berths, fares and refunds are simulated. **Demonstration tickets are not valid for travel.**

## Start the demo

Use Node.js 24 and PostgreSQL 18. Redis is optional for normal booking. Start with the [database and email setup](docs/SETUP.md).

```powershell
npm.cmd ci
npm.cmd --prefix frontend ci
npm.cmd run reservation:setup
npm.cmd run reservation:demo
```

Start the backend and frontend in separate terminals.

```powershell
npm.cmd run portfolio:api
npm.cmd run portfolio:web
```

Open [RailwayX](http://127.0.0.1:5173/). Try [local reference example omitted] `[local reference example omitted]` to [local reference example omitted] `[local reference example omitted]` on a date in the current IST window. The [demo guide](docs/DATA_SOURCES.md#railwayx-demonstration-routes) lists more routes. Run `reservation:demo` again to extend the 30-day calendar. The normal backend launcher only starts the application and always selects the dedicated reservation database.

## What to demonstrate

1. Register, verify the email code and sign in.
2. Select a train and class, then enter up to six passengers and their berth preferences.
3. Review the simulated fare, allocate berths and confirm the temporary hold.
4. Open the booking by PNR or from My Bookings and download the PDF.
5. Cancel one passenger, compare the remaining berths and simulated refund, then download the updated ticket.

PostgreSQL transactions serialize writes per journey. Half-open station ranges and a GiST exclusion constraint let adjacent segments share a physical berth and reject conflicting overlapping reservations. RAC and waiting-list promotion run in the inventory-changing transaction. Refund records and booking email events commit with the corresponding state change. [Architecture](docs/ARCHITECTURE.md) · [Allocation](docs/BERTH_ALLOCATION.md) · [Cancellation](docs/BERTH_ALLOCATION.md#passenger-cancellation-and-simulated-refunds)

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

Follow the [test commands](docs/SETUP.md#qa-commands) and see [recorded results](docs/TEST_RESULTS.md). [Docker Compose](docs/SETUP.md#docker-quick-start) and [hosted CI](docs/PUBLISHING.md#check-the-first-hosted-ci-run) have separate runtime checks. SMTP requires your own configuration for inbox delivery. Local mailbox verification writes messages to files. Queue capacity and refunds follow the documented RailwayX policy. No payment is collected.


