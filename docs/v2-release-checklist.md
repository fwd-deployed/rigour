# Rigour v2 release checklist

Complete the [v1 release checklist](v1-release-checklist.md) first, tagging the image for v2. Then check the following.

## Upgrade and AI

- [ ] Back up, then apply migrations to a copy of the previous release's data.
- [ ] With the Compose Ollama service, confirm `llama3.2` and `nomic-embed-text` are downloaded, run **Index all accounts**, and get a cited answer from the context agent (Cmd+J / Ctrl+J).
- [ ] If a hosted provider is allowed, confirm the team accepts that customer content is sent to it.

## Integrations

For each one you enable, follow [going live](self-hosting.md#going-live) and verify with a real test record. Only mocks have been exercised.

- [ ] Slack: a channel message is ingested, a reaction creates an Ask, and `@rigour` answers.
- [ ] Linear and GitHub: completing a linked issue or merging a linked pull request marks the Ask Done.
- [ ] Google Calendar: a synced event matches the right account. Plan how the access token is renewed.
- [ ] Docs and repos: index a real repository and find its content.
- [ ] Briefs: with `BRIEF_SCHEDULE_ENABLED=true`, a pre-call brief arrives.

## Rigour Live

Follow the [desktop guide](desktop.md) on a real Mac. CI builds the app but never launches it.

- [ ] Sign in, grant microphone and system audio permissions, and see both sides transcribed.
- [ ] Get a context card and a quick-question answer during a test call, using Cmd+Shift+Space from another app.
- [ ] End the call and approve its drafts under **Call Closeouts**.
- [ ] Share your screen in Zoom and Meet and check whether the other side can see the window.
- [ ] Sign and notarise the build if you distribute it; this is not set up.

## MCP and patterns

- [ ] Create a token, [connect each coding agent](mcp.md) your team uses, read an account, and log a test Milestone.
- [ ] Revoke the test token and confirm the client is refused.
- [ ] Open `/patterns`, select **Find patterns**, and check a theme's accounts and ARR against the records.
