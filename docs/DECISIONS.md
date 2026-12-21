# Engineering decisions

## Data ownership and reservation integrity

- Use a JavaScript modular monolith and PostgreSQL for the reservation write model. Transactions share one pooled connection and lock the journey before changing bookings or processing queue transitions.
- Store half-open station ranges. A GiST exclusion constraint independently rejects overlapping active assignments for one berth and journey. It protects inventory even when a writer bypasses the application lock.
- Keep manual berth selection alongside deterministic group ranking. Availability reads are advisory. The write transaction rechecks eligibility, preferences and overlaps. Queue participation requires consent. See [reservation policy](BERTH_ALLOCATION.md).
- Retain passenger-level cancellation entries and account for fees and refunds in integer paise. Queue promotion and outbox writes commit alongside the corresponding reservation change.

## Identity and delivery

- Store salted scrypt hashes and share the new-password policy between the browser and API. PostgreSQL enforces normalized email uniqueness and persists OTP quotas, reset grants and revocable refresh sessions. Access JWTs remain short-lived. Booking ownership applies to both roles. See [authentication](AUTHENTICATION.md).
- Keep booking notification intent in a PostgreSQL transactional outbox. Dispatch SMTP outside the reservation transaction. Worker leases and bounded retries handle failure. OTP delivery has a separate path and does not write plaintext codes to the booking outbox. See [email delivery](EMAIL_DELIVERY.md).

## Operational dependencies

- Cache public scheduled origin-date searches in Redis with a versioned key and TTL. Boarding-date and historical-reference searches query PostgreSQL directly. Keep segment availability, confirmation and all reservation writes in PostgreSQL.
- Use Redis for shared fixed-window request limits where available. Authentication retains a process-local fallback and persistent OTP quotas. Optional Redis failure can degrade readiness without making the database unavailable.
- Log request IDs, route templates, status and elapsed time. Allow explicitly configured browser origins, trust forwarding headers only from configured proxies, and protect optional metrics with a separate bearer token.

## Data, packaging and verification

- Use synthetic fixtures as the public default. Optional CSV import stages and validates the historical input, records its fingerprint and provisions bounded simulated inventory for a local selection. Keep raw input and derived catalog data private while redistribution permission is unresolved.
- Record migration versions and checksums under a PostgreSQL advisory lock. Use isolated loopback databases and separate Redis instances for tests. Concurrency tests observe PostgreSQL blockers and assert committed invariants.
- Build the API with locked production dependencies and an unprivileged container user. The migration job gates startup, and the demo seed is opt-in. Hosted CI separates frontend checks, database integration and packaged Compose verification.
- Serve the checked-in OpenAPI contract through local Swagger assets. Browser authorization remains transient. Production documentation exposure is opt-in. See the [API reference](API.md).
