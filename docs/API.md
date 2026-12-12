# API and Postman walkthrough

The [OpenAPI file](../api/openapi.json) documents the registered JSON endpoints. Swagger UI is available at `/docs/` and serves the spec from `/docs/openapi.json`. The app enables documentation in development and test by default. Set `API_DOCS_ENABLED=false` to disable it. Production defaults to disabled. For Compose use `RAILWAYX_API_DOCS_ENABLED=true` to enable the reference explicitly. The UI uses same-origin assets, keeps tokens in memory and disables the remote validator. Its inline style allowance is scoped to the docs page.

## Authentication and status

Public routes cover registration, login, station/train/coach/seat catalogs, scheduled search, availability, health, readiness and tracking. Send `Authorization: Bearer <JWT>` for `/api/auth/me` and all booking operations. Accounts see only their own bookings and passenger records, including when using a PNR. Metrics, when configured, use an independent bearer token. Tracking uses a separate [Socket.IO event contract](TRACKING.md#socketio-protocol).

JSON errors include `success: false`, `message`, `code` and `requestId`. Common cases include `INVALID_REQUEST` (400), `UNAUTHENTICATED` (401), `NOT_FOUND` (404), `SEAT_CONFLICT` (409), `INVALID_SEAT_HOLD` (409), and `RATE_LIMIT_EXCEEDED` (429). A 429 includes a `Retry-After` header. Metrics and readiness have their own payloads in the spec.

## Reproduce the workflow

1. Run the [native or Docker setup](SETUP.md) with a fresh synthetic seed. Import both [collection](../postman/RailwayX.postman_collection.json) and [environment](../postman/RailwayX.local.postman_environment.json).
2. Select the imported environment. Enter the seed's `from`, `to` and first `dates` value. Change `baseUrl` if using another port. Run **Core reservation** in order using Postman's Collection Runner.
3. Registration generates a unique synthetic login for that run. Login sets the JWT. Search and availability capture the journey, train, coach and free berth. Booking captures its ID and PNR. The runner confirms the hold, expects an overlapping reservation to fail with 409, cancels the booking and checks that the berth is free again.
4. Optionally run **Queue promotion** on the same fresh seed. The fixture contains one 3A berth and the journey defaults to two RAC slots. The example fills the berth and the slots, creates a waiting-list entry, then verifies the first RAC passenger gets a berth and the waiting passenger moves to RAC. The folder cancels its example bookings when finished.
5. Send requests from **Additional API examples** individually for profile, catalogs, PNR and history, tracking and health. Metrics requires a private `METRICS_TOKEN`. Keep tokens in your local environment and export the clean template only.

Search uses the dated run's origin date. Availability and booking accept optional station pairs with both values supplied. If omitted, the whole route is used. Availability identifies the selected berth with `seat_id`, while the booking request uses `seatId`. Booking confirmation and cancellation take the booking ID and no JSON body.
