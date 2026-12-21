# Test results

## Phase 14B publication checks

- Fresh isolated PostgreSQL setup and isolated Redis passed 71 backend tests, with zero failures or skips. Four frontend unit tests, one frontend integration test and one isolated reference import test passed. The frontend production build passed. Both npm audits reported zero known vulnerabilities.
- OpenAPI matched all 32 registered REST operations. Verified 78 local documentation links and anchors.
- The release history scan covered 938 reachable objects before this documentation checkpoint. No tested credential pattern, known local secret, former personal email, private path, excluded filename or curated train identifier in Markdown was found. Existing databases and live SMTP were untouched.

## Phase 14A release verification

- `npm.cmd test` passed 71 backend tests with zero failures and zero skips on isolated PostgreSQL and Redis. Applying isolated test setup twice succeeded. The reference import/provisioning test passed in a separate isolated database.
- Four frontend unit tests and one Vite-to-Express integration test passed. The frontend production build passed. Offline `npm ci --dry-run --ignore-scripts` passed for both package manifests and lockfiles. Both registry audits reported zero known vulnerabilities.
- A new synthetic development database passed readiness and train search with no historical train rows and no live mail. OpenAPI validated and matched 32 Express operations. Verified 75 relative documentation links and anchors.
- Scanned 667 reachable text objects after the rewrite. Found no matches for the former personal email, private workstation paths, tested credential patterns or eligible known local credential values. No excluded private filenames were found. The private backup remains outside the repository.
- Existing databases and SMTP configuration were untouched. Docker runtime, hosted CI and cloud deployment remain unverified.

## Final repository verification

- `npm.cmd run test:coverage` passed 71 backend cases with zero failures and zero skips using isolated PostgreSQL and Redis. Coverage reported 93.54% lines, 87.56% branches and 92.11% functions.
- `npm.cmd --prefix frontend test` passed four unit tests. The Vite-to-API integration passed one test against isolated services, and the production build passed. The isolated reference import test passed. The PostgreSQL setup command passed twice on the fresh regression target.
- Both npm registry audits returned zero reported vulnerabilities. Prior browser and database restart evidence is recorded below. The project owner reports that Gmail SMTP was successfully tested on the completed application. This cleanup does not send live mail.
- An isolated API startup reached readiness and preserved the existing synthetic account and booking fingerprints. The actual local environment was unchanged and its SMTP settings remain populated.
- Checked 247 relative imports and 78 Markdown links, matched the OpenAPI contract to 32 Express operations, and validated OpenAPI and Postman against their schemas.
- Live Docker Engine, hosted GitHub Actions and cloud deployment were outside the verification.

## Phase 13 password policy cleanup

- `npm.cmd test` passed 71 tests on an isolated PostgreSQL database and a dedicated Redis listener, with zero failures and zero skips. Registration, password reset, and signed-in change reject seven characters, missing letters, digits or special characters, oversized values, and mismatched confirmation. Lowercase-only eight-character examples succeeded. The tests also cover trailing-space preservation at signup and sign-in with an existing fixture hash.
- The first backend run passed all 60 non-Redis cases and hit 11 connection failures because the configured test Redis listener was down. The rerun with the dedicated listener passed all 71.
- `npm.cmd --prefix frontend test` passed four tests. `npm.cmd --prefix frontend run test:integration` passed one test. `npm.cmd --prefix frontend run build` passed.
- Headless Chromium on local Vite verified checklist updates and show/hide controls on registration, reset and profile with mocked auth responses. OpenAPI and the Postman collection validated. The documented new-password examples satisfy the shared policy.

## Phase 13 release candidate

- Baseline was 78 backend tests, three frontend unit tests and one frontend integration test. The release removes 13 tracking-only backend cases and one tracking-only frontend unit case. The 65 relevant backend cases were retained and six cases were added for OTP, session rotation, recovery, profile/password changes, selective cancellation and delivery failure. The updated Vite integration retains reservation and queue coverage and checks scheduled stops.
- `npm.cmd run test:coverage` passed 71 backend tests, with zero failures and zero skips, on isolated PostgreSQL with live isolated Redis. Coverage was 94.35% lines, 86.21% branches and 91.82% functions. An earlier run exposed obsolete test tokens and legacy mixed-passenger confirmation behavior. Test users now have persisted sessions, and only passengers with cancellation ledger entries are exempt from hold confirmation. A subsequent coverage run hit the invalid-config spawn timeout. Configuration validation and PDF/SMTP loading were separated and the rerun passed.
- The frontend passed two unit tests and one Vite-to-PostgreSQL/Redis integration test. Vite production build passed. The separate reference import and concurrent provisioning case passed on a fresh empty `railwayx_reference_<id>_test` database.
- Chromium against the dedicated reservation database passed OTP signup, an incorrect code, session restore on refresh, sign-in after API restart, duplicate signup rejection, password reset, station autocomplete, class counts, ordered route, single- and four-passenger booking, PDF downloads, partial and full cancellation, local confirmation/cancellation email files, booking retrieval after a second API restart and sign-out. A 390-pixel mobile viewport had no horizontal overflow. No unexpected console or page errors occurred. A previous browser assertion raced the post-confirmation refresh and was corrected to wait for the passenger rows.
- API tests verified unauthorized ticket denial, generated PDF text, five-attempt OTP limits, expiry and replay, refresh rotation, CSRF protection, session revocation, concurrent duplicate confirm/cancel, refund rollback on outbox failure, queue promotion, bounded SMTP failure backoff and lease recovery. Redis loss and PostgreSQL connection failure/recovery were covered through isolated dependency tests.
- Both online npm audits reported zero known vulnerabilities. OpenAPI matched 32 Express operations and the Postman collection validated with blank secret fields. Syntax checks passed for 85 tracked JavaScript files. A targeted scan found no matches for eligible current local credential values in tracked text. Compose rendering and workflow lint passed locally. Actual Docker runtime, hosted GitHub Actions and real SMTP inbox delivery were unexecuted. Chromium used a local file mailbox.
- A disposable PostgreSQL 18.6 cluster on a separate loopback port passed a full stop and restart. Verified registration and confirmation before the restart, then verified password sign-in, case-normalized duplicate rejection and retrieval of the same PNR, confirmed status and assigned berth afterward. The original PostgreSQL service was outside this test. The configured development Redis listener returned PONG.
- Source data remained in its original databases. The final copy measured 42 MB and 1,245 visible stops. The verified origin-date window ran from December 21, 2026 through January 19, 2027 in IST, with 1,500 journeys and all 50 selected trains bookable in all three classes.

## Phase 13 persistence and catalog

- `npm.cmd run reservation:setup` created the dedicated PostgreSQL snapshot and applied migration 007. The second run recognized the existing snapshot. SQL verified six accounts, four preserved bookings, 50 visible trains, 338 visible stations, three classes for every selected train and 1,500 dated journeys in the current IST window.
- `npm.cmd run reservation:demo` added 1,152 missing journeys, then zero on repeat. No pre-existing database was a write target.
