# Publishing RailwayX

The current repository has local checkpoints. Publishing requires a reviewed destination and explicit authorization.

1. Review `git status --short --branch`, `git log --all --oneline` and `git remote -v`. Confirm `.env`, `.env.docker`, database dumps, credentials and local screenshots are absent from tracked paths and shared history. Keep exported Postman tokens and generated passwords private.
2. Keep the phase branches as local checkpoints. Inspect the final branch against the intended default branch. If the default branch is an ancestor, consolidate with `git switch <default-branch>` followed by `git merge --ff-only phase-10/final-packaging`. If the default branch does not exist, create it from the reviewed final checkpoint. If branches have diverged, review their changes before merging.
3. After authorizing publication, create an empty repository at the agreed GitHub owner, name and visibility. Set the reviewed HTTPS or SSH URL using `git remote add origin <reviewed-url>`, then verify it with `git remote -v`.
4. Push only the reviewed default branch with `git push -u origin <default-branch>`. Review the **RailwayX CI** integration and Compose smoke jobs under **Actions**. The same workflow also supports manual dispatch. Record the run and outcomes in TEST_RESULTS. Add a passing badge only after a successful hosted run.
5. On a Docker-capable host, follow [SETUP.md](SETUP.md) to run the container QA stack and verify the full demo. Open the Swagger and tracking pages in a browser and record the outcome. Keep Docker volumes and the original database intact.

The workflow uses ephemeral database settings and Docker secrets generated during its smoke job. No deployment or paid service is configured.
