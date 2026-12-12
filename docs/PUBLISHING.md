# Publishing RailwayX

The local release consolidates all ten phases onto `main` by fast-forward. Phase 10 checkpoint `521feac` remains in that history. No GitHub repository or remote was created during the release review.

## Review what the first push shares

- Only the tracked files and reachable Git history of `main` are included. Keep `.env`, `.env.docker`, connection secrets, database dumps, Postman working credentials and `Screenshots/` local.
- The release review found no lookalike credentials, private passenger rows or sensitive-file paths in its targeted history scan. An older project-context revision contains a workstation path, and commit metadata contains a Gmail address. Review both before choosing public visibility. A private repository limits the audience without changing history. Use `git log main --format="%h %ae %ce"` to review the exact metadata privately.
- Local integration and API contract verification passed. The live Docker stack, hosted CI and visual browser checks still need to be exercised.

## Publish the reviewed branch

Create an empty GitHub repository under your chosen owner and visibility. Leave README, license and .gitignore initialization unchecked so the remote starts without its own history. Authenticate through Git Credential Manager or SSH. [GitHub publishing instructions](https://docs.github.com/en/migrations/importing-source-code/using-the-command-line-to-import-source-code/adding-locally-hosted-code-to-github)

Run these commands from the RailwayX root. Replace OWNER with the intended GitHub owner (and change RailwayX if you chose another repository name).

```powershell
git switch main
git status --short --branch
git log -3 --oneline
git remote -v
git remote add origin https://github.com/OWNER/RailwayX.git
git remote get-url origin
git ls-remote --heads --tags origin
git push --dry-run origin main
git push -u origin main
git rev-parse HEAD
```

The status should show only the pre-existing untracked `Screenshots/` directory if it is still present. Check the URL before either push. If `origin` already exists, inspect it and omit `git remote add` only if its URL matches. If the remote already has any refs or the dry run fails, pause and inspect. Avoid force pushes and branch or tag wildcards.

## Check the first hosted CI run

1. In the repository's **Actions** tab, select **RailwayX CI** and open the push run on `main` for the SHA printed by `git rev-parse HEAD`. If no run appears, check the repository's Actions settings and use **Run workflow** on `main`. On a private repo, confirm included runner minutes are available before dispatching to avoid paid usage. [GitHub workflow run history](https://docs.github.com/en/actions/how-tos/monitor-workflows/view-workflow-run-history)
2. Open **Integration and coverage**. Confirm the PostgreSQL and Redis services started, both migration invocations passed and the test summary shows 71 passed, 0 failed and 0 skipped. Open the run summary for coverage and check the `npm audit` output.
3. Open **Compose smoke test**. Confirm the image built and the job passed fresh-volume startup, health and readiness, OpenAPI serving, Socket.IO handshake, opt-in seeding, Redis loss and recovery, PostgreSQL persistence and graceful shutdown. The standard Ubuntu hosted runner can supply Docker and service containers. It does not need your local credentials or your laptop's Docker installation. [GitHub service containers](https://docs.github.com/en/actions/tutorials/use-containerized-services/use-docker-service-containers) · [Ubuntu runner tooling](https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md)
4. Record the run URL, SHA and each job's conclusion in [TEST_RESULTS.md](TEST_RESULTS.md). For a failed job, open the first failing step and inspect its log before retrying. Only mark Docker smoke and hosted CI verified after the relevant job passes. The smoke test does not exercise the browser.

## Verify Swagger UI and tracking manually

These steps use Node.js and your existing local PostgreSQL. No Docker or WSL is needed. Use your configured ignored `.env` for local database credentials, creating it from `.env.example` only if absent. The setup role needs permission to create the isolated demo database or ownership of an already provisioned database. In one PowerShell session:

```powershell
$env:DB_NAME = 'railwayx_release_demo_dev'
$env:NODE_ENV = 'development'
$env:API_DOCS_ENABLED = 'true'
$env:TRACKING_DEMO_ENABLED = 'true'
$env:TRACKING_MODE = 'demo'
$env:TRACKING_TIME_SCALE = '60'
$env:TRACKING_DEMO_LEAD_SECONDS = '30'
$env:PORT = '3000'
$env:JWT_SECRET = node -p "require('node:crypto').randomBytes(32).toString('hex')"
node db/setup.js dev
node server.js
```

1. Save a scheduled journey ID from the seed output's `journeys` array. Open `http://127.0.0.1:3000/docs/`. Confirm the operations render. Expand **GET /api/health**, select **Try it out** and **Execute**, and check the HTTP 200 response has `status: "alive"`. Open `http://127.0.0.1:3000/docs/openapi.json` to check the raw spec.
2. In Swagger UI, register and log in with a fresh synthetic account. Use **Authorize** with the login token alone, then execute **GET /api/auth/me**. Check the returned synthetic profile and keep the token out of screenshots and exports.
3. Open `http://127.0.0.1:3000/tracking/?journey=JOURNEY_ID` using the seeded ID. Confirm the page reports **Connected** and click **Subscribe**. After the demo lead time, watch the progress, coordinates and ETA change. Click **Unsubscribe** and confirm updates stop. Use the browser console to check for CSP or Socket.IO errors. If the journey already completed, restart the server to reset the demo clock.
4. Record the results, then stop the local server with Ctrl+C. The demo database remains intact. See [the tracking protocol](TRACKING.md) and [Docker QA setup](SETUP.md) for further checks.
