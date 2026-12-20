# Database schema and migrations

- Migration 009 adds one `passenger_cancellations` ledger row per passenger. The composite foreign key ensures the passenger belongs to the booking. A check balances original share, fee and refund in integer paise. The same migration adds `booking_mail_outbox` with a unique event key, lease, due time, attempts and state.
- Migration 008 adds `users.email_verified_at`, expands the mobile field, and creates separate tables for OTP challenges, single-use reset grants and revocable refresh sessions. Existing user rows and hashes are preserved. Verification timestamps start null.
- Migration 007 adds `catalog_visible` to trains and stations. It enables a curated catalog without deleting routes, inventory or booking history.

Migration 006 adds `trains.reference_number` for the exact source train-number string, cumulative `train_stations.distance_km`, a station-to-route lookup index and an import ledger. Historical rows coexist with the old null reference/distance fields. The historical catalog uses existing coaches, seats and journeys for the bounded simulation, so the booking tables and overlap constraint remain compatible.

Migration 005 adds per-journey rac_capacity, passenger preference fields and rac_slot. A partial unique index guards active RAC slots. Checks forbid a RAC or waitlisted passenger from holding a seat or hold deadline, and triggers enforce slot capacity. The GiST constraint continues to protect full berth allocations for HELD and CONFIRMED passengers.

Migration 004 adds the EXPIRED booking status and a partial index over HELD deadlines. The worker retains the deadline on released, expired passenger rows for historical inspection.

Migration 003 stores int4range travel_segment on bookings and passengers. The composite foreign key keeps both copies identical. Legacy rows cover the route from its first to last stop, with an unbounded fallback for missing route metadata. The GiST exclusion constraint rejects intersecting HELD or CONFIRMED allocations for one journey and seat. The original unique index is removed only after the constraint is validated in the same transaction.

Phase 3 migration 002 adds users.role (USER or ADMIN), users.login_enabled (defaults to false), a format check for enabled credentials, unique lower(trim(email)) and an index on bookings(user_id, id DESC). Existing user rows and credential values are preserved. Existing accounts begin as disabled USER accounts.

If legacy emails collide under normalization, migration 002 aborts as one transaction. Resolve identity conflicts through an explicitly reviewed account-recovery process. Disabled accounts still reserve their email, and no shared default passwords are created.

Phase 2 captured these definitions in db/migrations/001_baseline.sql. The local setup runner adds public.railwayx_schema_migrations with version, checksum and applied_at. No application table definitions changed from the captured baseline.

Read-only catalog queries against PostgreSQL 18.6, schema public, verified these tables and constraints. This is a reference for the Phase 2 migration baseline.

| Table | Observed fields and integrity |
| --- | --- |
| users | id PK, name, email UNIQUE, password_hash, nullable phone UNIQUE, created_at timestamp. No role field. |
| stations | id PK, code UNIQUE, name, city, state. |
| trains | id PK, train_number UNIQUE, name, type, nullable positive speed, running_days array defaulting to 1 through 7. |
| train_stations | train_id and station_id FKs and composite PK, sequence unique per train, nullable arrival/departure times and nonnegative day offsets defaulting to zero. |
| coaches | id PK, train_id FK, coach_number unique per train, coach_class, coach_type, positive capacity. |
| seats | id PK, coach_id FK, seat_number unique per coach, nullable berth_type, seat_type. |
| train_journeys | id PK, train_id FK, journey_date DATE, unique train/date, status SCHEDULED, RUNNING, COMPLETED or CANCELLED. |
| bookings | id PK, user_id and journey_id FKs, unique id/journey pair, unique PNR, status PENDING, CONFIRMED, CANCELLED or FAILED, nonnegative numeric total_amount, booked_at timestamptz. |
| booking_passengers | id PK, composite booking_id/journey_id FK to bookings, nullable seat_id FK, passenger_name, age 0–120, nullable gender, assignment status HELD, CONFIRMED or RELEASED, nullable hold_expires_at timestamptz. |

`uq_active_journey_seat` is a unique B-tree on (journey_id, seat_id) for nonnull seats with HELD or CONFIRMED assignments. It applies across all stops on a journey. `bookings_pnr_key` enforces persisted PNR uniqueness. `trg_validate_passenger_seat_train` calls `validate_passenger_seat_train()` before each insert or update of seat_id or journey_id, allowing null seats and rejecting a seat from a different train. The composite foreign key separately enforces that the passenger and booking refer to the same journey.

There is no segment range, RAC/wait-list schema or expiry index in the observed schema. The active-seat predicate has no deadline condition. No repository migrations or fixtures existed at audit start and no database changes were applied in Phase 1.

For Phase 2, extract schema-only DDL including identities, lengths, defaults, constraints, indexes and trigger functions. Review it for environment-specific ownership, grants and sensitive values. Test from empty in a dedicated test database. Baseline an existing database only after comparing its actual schema against the reviewed migration. Use synthetic seed data and keep existing rows intact.
