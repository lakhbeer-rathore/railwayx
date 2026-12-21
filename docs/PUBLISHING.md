# Publishing RailwayX

The Phase 13 release candidate is on `phase-13/core-reservation`. Obtain final approval before consolidating into `main` or pushing. Keep the raw CSV, import reports, database dumps, mail files, credentials and machine-local configuration out of Git. The earlier history review noted a personal commit email and an older workstation path. Review both locally before choosing visibility. Keep original database volumes intact.

## Review and publish after approval

Confirm a clean release diff. Inspect existing remotes and changes without staging any local configuration.

```powershell
git status --short --branch
git log --oneline --decorate -8
git log main..phase-13/core-reservation --oneline
git diff --stat main...phase-13/core-reservation
git merge-base --is-ancestor main phase-13/core-reservation
```

After acceptance and explicit approval, fast-forward locally. If the ancestry check fails, review the branch structure before proceeding.

```powershell
git switch main
git merge --ff-only phase-13/core-reservation
git remote -v
```

Create an empty GitHub repository only after approval. Confirm the intended owner and visibility. If `origin` already exists, inspect it and add a new remote only as needed. Verify the destination and require a successful dry run.

```powershell
git remote add origin https://github.com/OWNER/RailwayX.git
git remote get-url origin
git ls-remote --heads --tags origin
git push --dry-run origin main
git push -u origin main
git rev-parse HEAD
```

## Check the first hosted CI run

Open **Actions → RailwayX CI** at the pushed SHA. Check the frontend unit and build job, native PostgreSQL/Redis tests and coverage, and Docker Compose build and smoke job. Confirm service startup, repeated migration, readiness, Swagger, optional seed, Redis fallback/reconnect, PostgreSQL persistence and graceful shutdown. The job runs against disposable runner services. Record the run link, SHA and job results under [TEST_RESULTS.md](TEST_RESULTS.md).

## Verify Swagger and the demonstration manually

Start the API and web app from [SETUP.md](SETUP.md). Open [Swagger](http://127.0.0.1:3000/docs/), execute **GET /api/health**, check `status: alive` and load the raw OpenAPI JSON. Use browser signup/verification and sign in first. For authenticated Swagger calls obtain a test JWT through Swagger's login response, then enter the token in **Authorize**.

Use the [local setup](SETUP.md#dedicated-reservation-demonstration) to check account restart persistence, four-passenger confirmation, a partial cancellation and both PDF downloads. Review the project owner?s Gmail confirmation and the remaining verification boundaries in TEST_RESULTS.md.
