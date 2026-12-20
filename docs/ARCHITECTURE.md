# Architecture

The historical importer stages CSV rows in PostgreSQL and validates routes before publishing one versioned catalog in its isolated database. The stored historical number is text. Bounded inventory gives a subset of trains a rolling simulated calendar. Class availability and automatic group allocation use PostgreSQL segment predicates, the existing journey lock, and the same GiST constraint and queue transitions as the advanced manual flow. Historical tracking uses timetable distances and leaves coordinates null. A provider interface prepares a route and projects snapshots and station events without changing the Socket.IO subscription protocol. [Import](DATA_IMPORT.md) · [Allocation](BERTH_ALLOCATION.md)

The independent React frontend uses Vite's development proxy for `/api` and `/socket.io`. Axios sends bearer tokens on authenticated requests, and Socket.IO follows the selected journey only while subscribed. The React seat grid is advisory. Reservation and queue writes still use the existing PostgreSQL transaction and constraints. See the .

See the [implementation diagrams](DIAGRAMS.md) and [API contract walkthrough](API.md) alongside this reference.

## Container topology

The Node 24 runtime image runs Express and Socket.IO on the same port as a non-root user. The development Compose network resolves `postgres` and `redis` internally and publishes only the app port to loopback. A one-shot job waits for PostgreSQL to accept TCP connections and applies migrations before the app starts. The readiness probe requires PostgreSQL and allows degraded Redis. Redis starts independently and uses memory only. The PostgreSQL 18 data volume survives ordinary Compose shutdown.

The QA stack uses a separate Compose project and test database, with explicit loopback ports for the native Node test runner. The CI jobs use disposable service databases and a separate fresh Compose smoke stack.

`server.js` loads environment variables and starts the app. `src/app.js` creates Express, parses JSON, mounts routes and exposes liveness. Routes dispatch to controllers for HTTP input and output. Services own SQL and booking transactions. `src/db/db.js` exports one pg Pool. Reads use pool.query. Writes reserve a client for the entire transaction, roll back on failure and release it in finally.

| HTTP route | Current behavior |
| --- | --- |
| GET /api/health | Express liveness |
| GET /api/stations | Station catalog |
| GET /api/trains and /api/trains/:id | Train catalog and detail |
| GET /api/trains/search?from=&to=&date= | Ordered stops on a scheduled journey with exactly the stored journey date |
| GET /api/coaches/:trainId | Coach catalog with class |
| GET /api/seats/train/:trainId/coach/:coachId | Physical seat catalog |
| GET /api/journeys/:journeyId/seats?coachId= or ?coachClass= | Seat availability for one coach or across a class on a whole scheduled journey |
| POST /api/auth/register and /api/auth/login | Public registration and credential exchange |
| GET /api/auth/me | Bearer-token profile |
| POST /api/bookings | Authenticated creation with optional from/to and allowWaitlist |
| GET /api/bookings?limit=&beforeId= | Authenticated, owner-scoped booking summary history |
| GET /api/bookings/:id and /api/bookings/pnr/:pnr | Fetches booking and passenger details |
| PATCH /api/bookings/:id/confirm | Confirms pending booking with held seats |
| PATCH /api/bookings/:id/cancel | Cancels an active booking, releases seats and processes the journey queue |

Creation locks the scheduled journey row, validates user and seat membership, generates a 20-character hexadecimal PNR and inserts all passengers in one transaction. Standard passengers receive HELD with a configurable shared deadline. Opted-in passengers may hold confirmed berths, RAC slots or wait-list positions. Pricing is a flat 500 per passenger. Confirm, cancel and expiry lock journey before booking. Confirmation rolls back if any hold is invalid or expired. Cancellation and expiry promote eligible passengers before commit. See [schema](DATABASE_SCHEMA.md) for the database guardrails.

Seat availability and booking accept optional station codes from and to together. Omitting both selects the whole route. Search supplies station codes, sequences and overnight offsets. Booking details include the stored segment range and station endpoints where known.

Health, catalog, search, availability, registration and login are public. Every booking route and the user profile require an access token. The SQL predicates for ID, PNR and transition lookups include user_id. Both USER and ADMIN roles follow the same ownership policy. Core reservation routes share JSON error handling in src/http.js. An elapsed deadline blocks confirmation, and the seat remains occupied until the periodic worker or cancellation releases it.

Future architecture retains a modular monolith. Authentication scopes reservation access. A reservation module manages segment inventory and booking transitions in PostgreSQL. Redis supports cache and rate limits. A tracking module publishes simulated positions by journey to Socket.IO rooms. Each phase verifies its interfaces before the next adds a dependency.

## Redis boundary

The public train-search service reads from Redis before querying PostgreSQL. Redis stores versioned results with a per-entry TTL, and the cache checks row shape and route/date before returning them. Seat availability, booking reads and writes, holds and promotions remain PostgreSQL-only.

The rate-limit middleware atomically increments an expiring Redis counter by endpoint and identity. Registration, login, search and availability use the socket peer IP. Booking creation uses the verified JWT user ID. The auth endpoints also enforce a bounded local counter. Search, availability and booking creation proceed if a Redis counter is unavailable. Database constraints still decide what a booking request can allocate.

Application shutdown stops and awaits the expiry worker, drains HTTP, closes the Redis connection or reconnect attempt, and ends the PostgreSQL pool.

## Simulated tracking

Socket.IO shares the HTTP server. Public snapshot, progress and ETA views live under /api/tracking, and the demo is served under /tracking/. Subscriptions isolate broadcasts in journey rooms. A single bounded scheduler walks active subscribed journeys, batches PostgreSQL status reads and stops tracking cancelled or completed journeys. Shutdown closes Socket.IO, HTTP, the scheduler and expiry worker before releasing Redis and PostgreSQL. [Tracking contract and demo](TRACKING.md)

## Operational boundaries

- HTTP responses receive a server-generated X-Request-Id. Ordinary app errors use `{ success: false, message, code, requestId }`. Established codes such as SEAT_CONFLICT are preserved. Logs contain the template and response metadata without raw paths or request bodies.
- GET /api/health checks process liveness and uptime. GET /api/ready returns 503 when PostgreSQL is unavailable and 200 with degraded status when only configured Redis is unavailable.
- Station and train catalogs use page/limit with deterministic sorting. Booking history keeps its descending ID cursor and its 50-row maximum.
- GET /api/metrics is registered only when METRICS_TOKEN is configured. It exposes fixed numeric aggregates for HTTP, search cache, sockets and hold expiry. Counters are per process and reset at restart.
- Shutdown drains HTTP and Socket.IO, stops both workers and closes the stores. The configured deadline closes outstanding HTTP and PostgreSQL connections and stops Redis.
