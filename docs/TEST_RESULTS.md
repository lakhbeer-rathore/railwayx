# Test results

## Published v1.0.0

The [hosted workflow for commit 38be5ea](https://github.com/lakhbeer-rathore/railwayx/actions/runs/50789801368) passed all three jobs: frontend tests and build, PostgreSQL/Redis integration and coverage, and the Docker Compose smoke test. The Compose run exercised the packaged API, migrations, readiness, optional Redis fallback and recovery, and persisted data on the hosted runner. Cloud deployment was outside its scope.

The native release run passed 71 backend tests, four frontend unit tests, one Vite-to-API integration test and one isolated historical import test. The frontend production build passed. Both npm audits reported zero known vulnerabilities at the time. OpenAPI matched 32 registered REST operations.

A separate native coverage run reported **93.54% lines, 87.56% branches and 92.11% functions**. Tests coordinate competing requests under a PostgreSQL lock and verify committed overlap, cancellation and promotion outcomes. Additional cases cover hold expiry, OTP replay and rate limits, refresh rotation, owner-only download, outbox lease recovery, email retry and isolated dependency failures.

Local browser verification exercised signup, password recovery, search, booking, partial and full cancellation, PDF downloads and the local mailbox. An isolated PostgreSQL restart preserved a verified account, a confirmed PNR and its assigned berth. The project owner separately verified Gmail SMTP delivery.

See [QA commands](SETUP.md#qa-commands) for isolated setup.

## Documentation cleanup verification

- Passed 71 backend tests against a disposable PostgreSQL cluster and isolated Redis. Four frontend unit tests, one Vite-to-API integration test and the production build also passed.
- The isolated reference import test passed after rerunning with the suite's required database naming pattern. Both npm audits reported zero known vulnerabilities.
- OpenAPI matched all 32 Express operations. All 55 checked relative documentation links and anchors resolved. A targeted scan found no matches for known local credential values, common credential signatures or excluded private files in the candidate tree.
