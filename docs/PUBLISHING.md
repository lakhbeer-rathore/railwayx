# Release verification

Review the proposed changes and run the [local test commands](SETUP.md#qa-commands) before publishing. Keep credentials, database dumps, local mail, raw CSV files and derived historical data outside the published repository.

## Hosted CI

Check the workflow at the candidate SHA. RailwayX CI has three jobs:

- Frontend unit tests and production build.
- Backend PostgreSQL and Redis integration tests, coverage and dependency audit.
- Docker Compose smoke test for the packaged API and its migration, health, persistence and Redis behavior.

The [v1.0.0 run](https://github.com/lakhbeer-rathore/railwayx/actions/runs/50789801368) passed all three jobs. See [verification results](TEST_RESULTS.md) for the native evidence.

## Manual smoke check

Start the API and web app from the [setup guide](SETUP.md). Open [local Swagger](http://127.0.0.1:3000/docs/) and run `GET /api/health`. Use a synthetic verified account to check authenticated operations. Keep tokens in the local client.

In the browser, reserve and confirm a group, download the PDF, cancel one passenger, and verify that the other assignments and PNR are unchanged. Download the updated PDF. Use the local development mailbox for booking notifications.
