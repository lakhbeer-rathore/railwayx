# Decisions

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

- Phase 4 should evaluate half-open ranges [boarding sequence, alighting sequence) and a PostgreSQL exclusion constraint for active same-seat overlaps. Assess btree_gist availability, backfill old records conservatively as whole journeys and verify migration safety before replacing the old unique index.
- Automatic expiry should use PostgreSQL state changes and consistent locking with confirmation. Decide the expiry batch policy and legacy handling before adding a worker.
- Tracking uses simulated location updates unless an authorized live source becomes available.
