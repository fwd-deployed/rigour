# Rigour v1 release checklist

## Data and access

- [ ] Apply the checked-in Drizzle migrations to a clean PostgreSQL 16 database with pgvector and to a disposable copy of the previous release's data. Verify the `vector` extension is enabled, confirm a healthy response, and validate any changed records.
- [ ] Complete first-user signup over HTTPS on a private instance. Verify signed-out redirects, that signup closes, and that sign-in and sign-out work.
- [ ] Confirm that the [MIT license](../LICENSE) is included and review production dependency advisories.

## Core workflows

- [ ] Command Center: view all four queues, switch between All and My Accounts, complete a follow-up and resolve a blocker, and confirm both stay cleared after reload.
- [ ] Delivery: add an account and contact, create a use case, then log a blocker ask and a follow-up. Confirm both appear on the linked account and use case.
- [ ] Infrastructure: create and filter deployments, edit networking notes and connectors, and verify a linked use case from the deployment and Account Deployments tab.
- [ ] Cmd+K / Ctrl+K: search for a record, navigate to it, submit a quick-add form, and confirm the record persists.
- [ ] Product Feedback and exports: filter feedback, preview and export its Markdown digest, and check both Account and Use Case status Markdown for the right scope and a working download.

## Build and operations

- [ ] Require green GitHub Actions and Devin Review. Run the Playwright suite against a fresh migrated/seeded PostgreSQL database and the production Next.js build.
- [ ] Run `docker build --no-cache -t rigour:v1-check .`. Boot the resulting image with an isolated PostgreSQL database and expect `"status":"ok"` from `/api/health`. With migrations applied and the worker running, expect HTTP 200 from `/api/ready`.
- [ ] Follow the [self-hosting guide](self-hosting.md). Verify restricted network access, HTTPS and secure session cookies, a unique session secret, and the correct Open Graph origin. Confirm no credentials or demo data ship in the production image/database.
- [ ] Verify automated backups, a staging restore, and a rollback plan. Record the release commit, tag, image, and check results.
- [ ] Redeploy the pinned preview from the merged release commit with the correct `APP_URL`, and smoke-check it through the authenticated preview.
