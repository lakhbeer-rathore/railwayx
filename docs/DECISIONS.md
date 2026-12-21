# Decisions

## Phase 14A release privacy

- Preserve the earlier history in a verified private bundle outside Git. Publishable branches carry the noreply identity and relative project paths.
- Use the existing synthetic fixture path as the public default. Keep historical input, derived records and train selections local while resource-specific redistribution permission is unresolved.

## Phase 13

- Share password rules between Express and React. Enforce the eight-character, letter, digit, and symbol requirements when setting a password. Verify existing credentials against their current scrypt hashes.

- Copy the verified historical PostgreSQL database to a new dedicated target. Preserve compatible account hashes and report conflicts by count. Reserve migration and seeding for explicit commands.
- Retain full imported routes on disk and expose the curated catalog through visibility flags.
- Use persistent per-email OTP limits, revocable refresh sessions and no persistent browser JWT storage.
- Serialize cancellations with existing journey locks. Keep the original fare and record exact paise in a separate cancellation ledger.
- Use a PostgreSQL transactional outbox for reservation mail. Password and signup codes are delivered separately without adding plaintext codes to the outbox.
- Retire movement simulation and keep ordered historical stop times in a public route endpoint.

## Phase 12 reference and automatic reservation

- Keep historical CSV data out of Git. Stage and audit the import under a fingerprinted transaction, and provision simulated inventory only for an allowlist.
- Keep the existing manual path and transaction boundaries. Automatic allocation ranks a bounded candidate set under the journey lock and falls back to the existing shared queue only with consent.
- Keep the original origin-date search request and cache behavior. The expanded historical and boarding-date query reads PostgreSQL directly.

## Portfolio demonstration data

- Use a hardcoded loopback development target and reuse the versioned setup runner. Keep the recognizable portfolio catalog separate from synthetic QA fixtures.
- Insert by existing unique keys under a seed-specific advisory transaction lock. Preserve earlier journeys and all booking history as the 30-day IST window advances.

## Phase 11 frontend

- Keep the React package independent of Express. Use a Vite HTTP proxy locally and exact backend browser-origin allowlists. Keep the backend Docker image and CI checks, with a separate frontend build job.
- Keep authorization and seat integrity on the API. Session storage contains the expiring browser bearer token. Registration, booking, confirmation and cancellation use existing request shapes and transitions.

## Release consolidation

- Preserve history and phase checkpoints. Advance local `main` with a fast-forward only. Publish only the reviewed default branch after authorization. Keep historical metadata visibility, native verification and hosted results explicit in the release checklist.

## Phase 10 API packaging

- Keep the OpenAPI contract as a checked-in artifact. Swagger UI serves local assets and the spec on the same origin. The browser uses no external validator and does not persist its authorization token. Allow Swagger's inline styles on its HTML page only. Documentation defaults to off in native production and requires an explicit Compose toggle.

## Phase 9 containers and CI

- Use an official Node 24 Debian slim build and runtime, install locked production dependencies and run as the image's unprivileged `node` user. Compose supplies environment variables at runtime and the build context excludes environment files.
- Keep a dedicated hardcoded Compose migration target. Use the existing migration ledger and advisory lock for all modes. Synthetic data requires the demo profile and development mode.
- PostgreSQL gates startup and owns persistent storage. Redis remains optional and does not keep durable data. The app stack and QA stack use different volumes and network identities.
- Run the native Node suite on Linux with disposable PostgreSQL and Redis service containers. Keep a separate Compose smoke job for the packaged application. Workflow permissions are read-only and reusable actions are pinned to release commits.

## Phase 8 QA decisions

- Run integration files sequentially against the same dedicated database. Each file creates synthetic fixtures, and the expiry worker can sweep other journeys in that database. Reservation cases still issue concurrent requests within their file.
- Observe PostgreSQL blocking before releasing the test row lock. Verify committed booking IDs, passenger assignments, segment ranges and queue states after the requests finish.
- Keep the native Node test runner and use its coverage report for loaded server and src JavaScript. The local benchmark uses a separate database and Redis namespace, and records expected seat conflicts separately from unexpected errors.

## Phase 7 security and tracing

- Generate a server UUID for every Express request. Log only method, route template, status, duration and correlation ID, plus sanitized event metadata. Pino removes known sensitive fields as a second layer.
- Liveness has no dependency check. Readiness requires PostgreSQL and reports optional Redis failure as degraded HTTP 200. Bounded shared probes avoid unbounded queueing and discard stalled PostgreSQL connections.
- HTTP browser origins use exact allowlists plus same-origin. HTTP trusts no proxy by default. Explicit proxy addresses/CIDRs can supply client IP only when the configured proxy overwrites the forwarding headers. Public sockets are still read-only.
- Metrics have fixed process-level counters and a separately configured bearer secret. Ordinary user JWTs have no metrics privileges. Health remains public and deliberately shallow.
- Pages are bounded on large public catalogs. Booking history keeps keyset pagination. Existing indexes were appropriate for the isolated plans inspected, so this phase makes no database schema changes.

## Phase 5 cache and hold decisions

- Cache only public scheduled train search. Keys use `namespace:search:v<version>:<FROM>:<TO>:<YYYY-MM-DD>`. Results including empty searches expire after a short TTL. There is no catalog mutation API today. For out-of-band edits, TTL bounds normal staleness. For immediate invalidation remove exact affected keys after commit or rotate the search version across app instances after a bulk edit.
- Do not cache segment availability in this phase. Invalidation would have to cover all overlapping segments and queue-driven changes from multiple write paths. Booking, passenger data, holds, expiry and promotion use PostgreSQL exclusively. Redis loss cannot block those transactions.
- Rate limits use fixed windows beginning with the first request. Redis atomically increments the bucket and sets its expiry without extending the window. Login and registration also count locally, so an outage does not reset the local window. The local fallback caps active counters at 4,096 and rejects new identities when full until an entry expires. Search, availability and booking limits fail open during Redis errors.
- Trust the socket peer for IP buckets and the verified JWT subject for booking creation. Behind a reverse proxy, callers share its socket IP until a reviewed trusted-proxy policy is added. Outage auth limits are per process, so they do not coordinate across replicas.

## Established

- Phase 3 preserves all legacy user rows and starts legacy accounts with login disabled until credentials can be safely enrolled. Public registration cannot claim an existing normalized email. The unique index rejects collisions atomically without merging accounts.

- Local setup targets dedicated _dev and _test databases. The migration runner records version and checksum in PostgreSQL and never silently adopts an existing schema.

- Keep JavaScript CommonJS and the Express modular monolith.
- PostgreSQL is authoritative for booking, assignment and transitions. Redis can serve derived reads or operational limits. Reservation writes recheck PostgreSQL.
- Preserve existing records and use versioned migrations. Test database writes in isolated PostgreSQL with synthetic fixtures.
- Treat read-only runtime results, SQL catalog findings, source inspection and untested behavior as separate evidence. Phase 1 adds documentation and Git hygiene only.

## Phase 2 reservation decisions

- Search date remains the scheduled run's origin date for compatibility. Overnight stops expose departure_day so consumers can derive boarding dates.
- New bookings require one distinct seat per passenger. Legacy unseated rows remain readable and cancellable. Confirmation requires all passengers to have an unexpired hold.
- Availability follows the partial unique index. Conflicting legacy records are surfaced as unavailable until reviewed. Phase 2 never rewrites legacy data automatically.
- PNRs use 20 hexadecimal characters from 10 random bytes. The named unique constraint scopes collision retries to the PNR only. Five unsuccessful attempts return 503.

## Phase 3 authentication decisions

- Native asynchronous scrypt uses per-password salts and OWASP's N=2^17, r=8, p=1 work factor. Unknown and disabled accounts still take a dummy derivation and return the same invalid-credentials response. Only jsonwebtoken was added as a direct dependency. [OWASP Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- Access tokens use HS256 with a 256-bit key, issuer, audience, subject and required expiration. The middleware checks the current database role and login status on every protected request.
- Public registration always creates USER accounts. ADMIN is assigned only by a trusted database operator. Both roles remain owner-scoped on booking routes. No production admin-only action is introduced in Phase 3.
- Booking history uses a descending ID cursor and returns booking summaries. Passenger details are available only through owner-scoped detail endpoints.

## Proposed for later phases


## Phase 4 reservation policy

- Half-open ranges represent boarding through alighting, and older bookings retain whole-route coverage. Search still interprets date as the scheduled origin date.
- No current API edits route positions. Preserve the ordering for existing journeys if schedule editing is introduced. Incomplete legacy routes use an unbounded allocation to keep the original seat protection.
- Strict booking remains atomic across the group and requires manual confirmation before the hold deadline. If any passenger's hold expires, expiry releases the entire pending group.
- `allowWaitlist: true` accepts immediate or future confirmation at the demo fare. Passengers request a preferred seat and can receive another seat of the same class. Available full berths confirm immediately, and each remaining passenger enters RAC or the waiting list. A group with a mix of queued and confirmed passengers is PARTIAL. Whole booking cancellation releases all passengers.
- RAC is a journey-wide standby slot with no full berth. Default capacity is 2 per journey, configurable from 0 to 100. Only confirmed or held berths consume segment inventory. Wait-list positions are snapshot order among all WAITLISTED passengers on the journey.
- Promote eligible RAC passengers before waitlisted passengers, then by passenger ID. A passenger whose class or segment cannot use a berth keeps their place while an eligible passenger can advance. Fill freed RAC slots from the oldest remaining waitlisted passengers. Admission, cancellation and expiry promote within the transaction and under the same journey lock. This is RailwayX's policy.
