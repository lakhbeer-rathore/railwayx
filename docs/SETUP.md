# Local PostgreSQL setup

Install Node.js 24 and PostgreSQL 18, then run `npm ci`. For a fresh configuration, copy .env.example to .env and enter local PostgreSQL credentials. Keep an existing .env intact. Use a dedicated empty database ending in _dev for synthetic development data. Use a different database ending in _test for integration tests.

Generate a 32-byte random JWT signing key encoded as 64 hex characters and set JWT_SECRET in the ignored .env. For a one-session PowerShell key, run `$env:JWT_SECRET = node -p "require('node:crypto').randomBytes(32).toString('hex')"`. JWT_ACCESS_TTL_SECONDS defaults to 900 and accepts 60–3600. The application fails at startup if the key or lifetime is invalid. The integration suite uses a randomly generated key in its own process.

- `node db/setup.js dev` creates the development database if needed, migrates it and prints a new synthetic fixture with journey, seat and user IDs. Run `node server.js` to use that database when DB_NAME points to it.
- `node db/setup.js test` prepares TEST_DB_NAME, defaulting to railwayx_test. Run it again after adding migrations. Use a role with CREATEDB for provisioning, or have a local administrator create the target database and grant your role ownership first.
- `npm test` runs the HTTP/PostgreSQL integration suite. It verifies the test database identity and migration ledger before writing synthetic fixtures. Each run creates a distinct fixture set so repeated runs require no truncation or deletion. Synthetic rows accumulate only in the test database.

The migration runner uses transactional DDL, a database-local advisory lock and a checksum ledger. An existing untracked RailwayX schema causes migration to fail and roll back. The original database needs no migration for Phase 2.

For manual smoke testing, use the journey and seat fixtures printed by development setup. Search with `GET /api/trains/search?from=<from>&to=<to>&date=2030-03-01` and inspect seats with `GET /api/journeys/<journeyId>/seats?coachId=<coachId>` or `?coachClass=SL`.

1. Register with `POST /api/auth/register` and JSON fields name, email and password. Passwords must be 12–256 UTF-8 bytes. The development fixture account has login disabled. Register a new account for manual use.
2. Log in with `POST /api/auth/login` using email and password. Pass the returned accessToken as `Authorization: Bearer <token>` to `GET /api/auth/me` and all booking endpoints.
3. Create a pending booking with `POST /api/bookings` and JSON fields journeyId and passengers. Each passenger needs name, age and seatId. Use its ID with `PATCH /api/bookings/<id>/confirm` or `/cancel`.
4. List your bookings with `GET /api/bookings?limit=20`. Pass the returned nextBeforeId as beforeId for the next page.
