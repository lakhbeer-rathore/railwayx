# Database schema

PostgreSQL 18 holds reservation, authentication, cancellation, and delivery state. Migrations [001–009](../db/migrations) define the schema. The setup runner records each migration’s version, checksum and application time in `railwayx_schema_migrations`.

| Area | Tables and relationships |
| --- | --- |
| Accounts | `users` owns bookings. `auth_sessions` and `auth_reset_grants` reference the user. `auth_challenges` stores purpose-bound OTP state and supports signup before the user row exists. |
| Catalog | `stations` and `trains` use unique public identifiers. `train_stations` relates stations to each train with a unique stop sequence, day offsets, scheduled times and optional cumulative distance. |
| Inventory | `coaches` belongs to a train and `seats` belongs to a coach. A unique train/date pair identifies a `train_journeys` row, which also stores journey-wide RAC capacity. |
| Reservations | `bookings` stores the owner, journey, unique PNR, travel segment, total and status. `booking_passengers` stores each passenger, hold or allocation, preferences, and queue state. A composite foreign key ties the assignment to its booking, journey and range. |
| Cancellation and delivery | `passenger_cancellations` records one refund per passenger. `booking_mail_outbox` stores unique notification events with delivery state, attempts and lease fields. |
| Import and setup | `railwayx_reference_import` tracks historical batch fingerprints. The optional local reservation copy also records its initialization in `railwayx_reservation_copy`. |

## Integrity constraints and indexes

- `btree_gist` supplies scalar equality support for the GiST exclusion constraint on journey, seat and overlapping `int4range` segments. Only held and confirmed assignments participate. A trigger checks that the assigned seat belongs to the journey’s train.
- A partial unique index guards active RAC slots. Triggers validate journey capacity. RAC and waiting-list passengers cannot occupy a full berth or hold it until a deadline.
- A unique index on normalized email prevents duplicate accounts. Legacy identities and password hashes are preserved; accounts without enabled, valid credentials cannot sign in.
- The cancellation ledger uses a composite booking/passenger foreign key and a balance check in integer paise. The outbox indexes due events and lease deadlines. Booking history uses an owner-and-ID index.

## Migration sequence

| Version | Change |
| --- | --- |
| 001 | Baseline catalog, inventory, users, bookings and seat validation |
| 002 | Account roles, credential policy, normalized email and booking history index |
| 003 | Half-open segments and GiST exclusion, superseding whole-journey seat uniqueness |
| 004 | Expired booking status and held-deadline index |
| 005 | RAC capacity, queue preferences, indexes and guards |
| 006 | Historical train identifiers, cumulative route distances and import ledger |
| 007 | Visibility flags for a curated public catalog |
| 008 | Email verification, OTP challenges, reset grants and revocable sessions |
| 009 | Per-passenger cancellation ledger and booking email outbox |

See [allocation and concurrency](BERTH_ALLOCATION.md), [authentication](AUTHENTICATION.md), and [outbox delivery](EMAIL_DELIVERY.md) for the write paths that use these tables.
