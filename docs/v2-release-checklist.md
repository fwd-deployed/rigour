# Rigour v2 release checklist

For current releases, use the [v3 release checklist](v3-release-checklist.md).

Run the [repository checks](../CONTRIBUTING.md#checks-before-opening-a-pr) and use an isolated instance for release smoke tests.

## Data, access, and operations

- [ ] Apply the checked-in Drizzle migrations to a clean PostgreSQL 16 database with pgvector and to a disposable copy of the previous release's data. Confirm `vector` is enabled.
- [ ] If the source predates the split, verify that old delivery records and their linked asks and activities appear under **Use Cases**, and that **Deployments** holds infrastructure records only.
- [ ] Build and start the app and worker against a migrated database using the [production Compose setup](self-hosting.md#production-docker-compose); expect HTTP 200 from both `/api/health` and `/api/ready`.
- [ ] Verify private first-user signup over HTTPS, signup closure, secure session cookies, signed-out redirects, sign-in, and sign-out. Check the configured Open Graph origin and confirm that no credentials or demo data ship.
- [ ] Confirm the [MIT license](../LICENSE) is included, review production dependency advisories, and test a staging restore and rollback plan. Record the release commit, tag, image, and check results.
- [ ] Redeploy the pinned preview from the merged release commit with the correct `APP_URL` and smoke-test it through the authenticated preview.

## Workspace and AI

- [ ] Command Center: view the four triage queues, use the **My Accounts** and **All** scope controls, complete a follow-up and resolve a blocker, and confirm both stay cleared after reload.
- [ ] Delivery: add an account and contact, create a use case, and confirm a blocker and follow-up appear under both the account and use case.
- [ ] Infrastructure: create and filter deployments, edit networking and connectors, and verify a hosted use case from the deployment and the account's **Deployments** tab.
- [ ] Use the sidebar **Search** to find a deployment and quick-add a record; verify the saved record. Filter Product Feedback and verify its Markdown digest and both account and use case status exports.
- [ ] Switch between **Mist Parchment** and **Night Stone** from the account menu and confirm the theme persists on reload. Check the mobile follow-up dialog.
- [ ] With the Compose Ollama service, confirm `llama3.2` and `nomic-embed-text` are downloaded, run **Index all accounts**, and get a cited answer from the context agent (Cmd+J / Ctrl+J).
- [ ] Ask the context agent to draft a record. Confirm dismissing leaves no record and approving a fresh draft writes it.
- [ ] If a hosted provider is allowed, confirm the team accepts that customer content is sent to it.

## Integrations

For each one you enable, follow [going live](self-hosting.md#going-live) and verify with a real test record. Only mocks have been exercised.

- [ ] Slack: a mapped channel message is ingested, the two capture reactions create an Ask and a Follow-up, and `@rigour` answers a user whose email matches a Rigour login.
- [ ] Linear and GitHub: completing a linked issue or merging a linked pull request marks the Ask Done.
- [ ] Google Calendar: a synced event matches the right account. Plan how the access token is renewed.
- [ ] Docs and repos: index a real repository and find its content.
- [ ] Briefs: send a brief to your Slack DM on demand. With `BRIEF_SCHEDULE_ENABLED=true` on one app instance, confirm a scheduled pre-call brief arrives.

## Rigour Live

Follow the [desktop guide](desktop.md) on a real Mac. CI builds the app but never launches it.

- [ ] Sign in, grant microphone and system audio permissions, and see both sides transcribed.
- [ ] Get a context card and a quick-question answer during a test call, using Cmd+Shift+Space from another app.
- [ ] End the call and approve its drafts under **Call Closeouts**.
- [ ] Share your screen in Zoom and Meet and check whether the other side can see the window.
- [ ] Sign and notarise the build if you distribute it; this is not set up.

## MCP and patterns

- [ ] Create a token, [connect each coding agent](mcp.md) your team uses, read an account, and log a test Milestone.
- [ ] Revoke the test token and confirm the endpoint returns HTTP 401 for that token.
- [ ] Open `/patterns`, select **Find patterns**, and check a theme's accounts and ARR against the records.
