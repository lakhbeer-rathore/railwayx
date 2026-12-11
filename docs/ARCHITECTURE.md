# Architecture

`server.js` loads environment variables and starts the app. `src/app.js` creates Express, parses JSON, mounts routes and exposes liveness. Routes dispatch to controllers for HTTP input and output. Services own SQL and booking transactions. `src/db/db.js` exports one pg Pool. Reads use pool.query. Writes reserve a client for the entire transaction, roll back on failure and release it in finally.

| HTTP route | Current behavior |
| --- | --- |
| GET /api/health | Express liveness |
| GET /api/stations | Station catalog |
| GET /api/trains and /api/trains/:id | Train catalog and detail |
| GET /api/trains/search?from=&to=&date= | Ordered stops on a scheduled journey with exactly the stored journey date |
| GET /api/coaches/:trainId | Coach catalog with class |
| GET /api/seats/train/:trainId/coach/:coachId | Physical seat catalog |
| GET /api/journeys/:journeyId/seats?coachId= | Seat availability for a coach on a whole journey |
| POST /api/bookings | Creates a pending booking from caller-supplied user, journey and passengers |
| GET /api/bookings/:id and /api/bookings/pnr/:pnr | Fetches booking and passenger details |
| PATCH /api/bookings/:id/confirm | Confirms pending booking with held seats |
| PATCH /api/bookings/:id/cancel | Cancels pending or confirmed booking and releases seats |

Creation locks the scheduled journey row, validates user and seat membership, creates a PNR from ten hexadecimal UUID characters and inserts passengers under the same transaction. Seated passengers receive HELD with a ten-minute deadline. Passengers without a seat receive RELEASED. Pricing is a flat 500 per passenger. Confirm and cancel lock the booking row. Confirmation additionally locks seated passenger rows. See [schema](DATABASE_SCHEMA.md) for the database guardrails.

Booking endpoints currently accept unauthenticated requests and return passenger information. Keep the service local while ownership is missing. Controllers handle errors inconsistently, with cancellation forwarding to Express's default handler. A timestamp alone cannot release a held seat, and the read query checks booking status while the unique index checks assignment status alone.

Future architecture retains a modular monolith. Authentication scopes reservation access. A reservation module manages segment inventory and booking transitions in PostgreSQL. Redis supports cache and rate limits. A tracking module publishes simulated positions by journey to Socket.IO rooms. Each phase verifies its interfaces before the next adds a dependency.
