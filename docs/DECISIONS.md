# Decisions

## Established

- Local setup targets dedicated _dev and _test databases. The migration runner records version and checksum in PostgreSQL and never silently adopts an existing schema.

- Keep JavaScript CommonJS and the Express modular monolith.
- PostgreSQL is authoritative for booking, assignment and transitions. Redis can serve derived reads or operational limits. Reservation writes recheck PostgreSQL.
- Preserve existing records and use versioned migrations. Test database writes in isolated PostgreSQL with synthetic fixtures.
- Treat read-only runtime results, SQL catalog findings, source inspection and untested behavior as separate evidence. Phase 1 adds documentation and Git hygiene only.

## Proposed for later phases

- Phase 2 should define date semantics explicitly. The current query interprets date as journey_date. If the product uses boarding date, account for departure_day at the source and cover overnight departures.
- Phase 2 should require seated passengers for the current reservation flow once compatibility with existing records is assessed. Phase 4 should add explicit RAC and wait-list statuses and rules.
- Phase 4 should evaluate half-open ranges [boarding sequence, alighting sequence) and a PostgreSQL exclusion constraint for active same-seat overlaps. Assess btree_gist availability, backfill old records conservatively as whole journeys and verify migration safety before replacing the old unique index.
- Expiry should use PostgreSQL state changes and consistent locking with confirmation. Decide the expiry batch policy, clock and legacy handling before adopting a worker. Decide whether to reject elapsed holds in Phase 2 as an immediate correctness fix and implement automatic release in Phase 4.
- Tracking uses simulated location updates unless an authorized live source becomes available.
