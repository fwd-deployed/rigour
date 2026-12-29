# Rigour v3 release checklist

This checklist covers the open-source app and the self-hosted and hosted modes implemented in this repository. Run the [repository checks](../CONTRIBUTING.md#checks-before-opening-a-pr) and smoke-test a pinned release on isolated infrastructure with synthetic data. Record the commit, image, and results.

## Upgrade and operations

- [ ] Apply all migrations to clean PostgreSQL 16 with pgvector and to a disposable copy of v2 data. Check that existing CRM records, connections, AI settings, and API tokens are in the **Default** workspace; verify owner/member roles and record links. Old browser sessions require a fresh sign-in. See [backup and upgrade](self-hosting.md#back-up-restore-and-upgrade).
- [ ] Start the [production stack](self-hosting.md#production-docker-compose) with runtime secrets, web, and worker. Verify liveness and readiness independently. In staging, stop the worker long enough for its heartbeat to expire: liveness should stay at HTTP 200 and readiness should return HTTP 503 until the worker resumes polling.
- [ ] Rehearse backup and restore, including restoring the matching credential keys. Follow the [key rotation procedure](self-hosting.md#security--key-rotation) and verify a test integration still works. Confirm workspace admins can view recent audit events and non-admins cannot.

## Workspace access and data

- [ ] In self-hosted mode, create the initial owner on a private HTTPS route, verify public signup closes, and invite a teammate from **Settings → Team**.
- [ ] In hosted mode, sign up for two workspaces and verify email before password sign-in. Exercise [Google Sign-In](self-hosting.md#google-sign-in) separately from Google Calendar OAuth. Test invitation acceptance, password reset, logout, and session revocation after removing a member.
- [ ] Exercise viewer, member, admin, and owner permissions against the [role table](architecture.md#roles--permissions). With two workspaces, verify that direct record access and hybrid context search never return the other workspace's data.
- [ ] Confirm core delivery workflows: create linked records, resolve a blocker and a follow-up in Command Center, search from the command palette, and preview and download the status and feedback exports.
- [ ] Verify workspace-specific AI settings: the default local Ollama setup for self-hosting and approved BYOK endpoints for hosted mode. Change the embedding model in one workspace and confirm its context search still works after re-embedding, without changing the other workspace's settings. Exercise a cited answer and approve a draft from the context agent.

## Integrations and background jobs

Follow [integration setup](integrations.md) and [going live](self-hosting.md#going-live). Verify each enabled connector against a real test record; mock coverage does not verify provider configuration.

- [ ] Connect Slack with OAuth. Check mapped-channel ingestion, reaction capture, duplicate webhook handling, token refresh, and **Sync** status. Verify a failed sync is visible and can be retried.
- [ ] Connect Google Calendar, sync an event into the right account, and verify token refresh. Enable the worker's brief schedule, then check both a scheduled pre-call brief and an on-demand Slack DM.
- [ ] Connect Linear and install the GitHub App on selected repositories. Verify completion updates affect only the connected workspace. If live outbound updates are enabled, confirm a Rigour status change reaches the issue or pull request. Re-index and verify that a repository outside the GitHub App installation is not indexed.
- [ ] Run **Index all accounts** from Integrations and confirm its queued job finishes. Run **Find patterns** and check a theme's accounts and ARR against the source records.

## Closeouts, desktop, and MCP

- [ ] [Web Call Closeouts](web-call-closeouts.md): paste or upload a transcript and verify drafts do not write to the timeline until approved. Confirm approved summaries are timeline activities with indexing off, and that newly approved summaries are searchable as meeting context after opting in.
- [ ] [Rigour Live](desktop.md): on a Mac, sign in through the browser, transcribe both sides of a test call, get a context card and a quick answer, and approve a closeout. Test visibility in a real screen share. If distributing a signed release, verify the checksum and Gatekeeper behavior on a Mac.
- [ ] [MCP](mcp.md): test the HTTP connection and the stdio bridge. Read context with a read-only token and confirm it cannot write. Create a test record with a write token and confirm revoked tokens return HTTP 401.
