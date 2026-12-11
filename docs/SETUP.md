# Local PostgreSQL setup

Install Node.js 24 and PostgreSQL 18, then run `npm ci`. For a fresh configuration, copy .env.example to .env and enter local PostgreSQL credentials. Keep an existing .env intact. Use a dedicated empty database ending in _dev for synthetic development data. Use a different database ending in _test for integration tests.

- `node db/setup.js dev` creates the development database if needed, migrates it and prints a new synthetic fixture with journey, seat and user IDs. Run `node server.js` to use that database when DB_NAME points to it.
- `node db/setup.js test` prepares TEST_DB_NAME, defaulting to railwayx_test. Run it again after adding migrations. Use a role with CREATEDB for provisioning, or have a local administrator create the target database and grant your role ownership first.
- `npm test` runs the HTTP/PostgreSQL integration suite. It verifies the test database identity and migration ledger before writing synthetic fixtures. Each run creates a distinct fixture set so repeated runs require no truncation or deletion. Synthetic rows accumulate only in the test database.

The migration runner uses transactional DDL, a database-local advisory lock and a checksum ledger. An existing untracked RailwayX schema causes migration to fail and roll back. The original database needs no migration for Phase 2.

For manual smoke testing, take the IDs printed by development setup. Search with `GET /api/trains/search?from=<from>&to=<to>&date=2030-03-01`. Inspect seats with `GET /api/journeys/<journeyId>/seats?coachId=<coachId>` or `?coachClass=SL`. To create a pending booking, POST to `/api/bookings` with numeric `userId` and `journeyId` and a `passengers` array of objects with `name`, `age` and `seatId`. Use its booking ID with `PATCH /api/bookings/<id>/confirm` or `/cancel`.
