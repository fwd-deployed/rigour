# Contributing to Rigour

Thanks for helping build Rigour. Bug reports, documentation improvements, and code contributions are welcome.

## Workflow

1. For a bug, [open an issue](https://github.com/fwd-deployed/rigour/issues) with steps to reproduce it, what you expected, and what happened. For a substantial feature or design change, use an issue to discuss the scope before starting.
2. Fork the repository if you don't have write access, then create a focused branch from `main`. Follow the [local setup guide](docs/local-setup.md) to install and run Rigour.
3. Make a focused change, add or update relevant tests, and keep the [setup](docs/local-setup.md) and [architecture](docs/architecture.md) docs in sync when commands, behavior, or schema change.
4. Run the checks below, then open a pull request against `main` (from your fork if applicable). Explain what changed and why, list what you tested, and link related issues. For database changes, call out the migration and any effect on existing data. For UI changes, include a screenshot if it helps reviewers.

Use synthetic examples in issues, tests, and docs. Do not commit credentials, your `.env` file, customer data, or exports containing customer data. If your change affects sign-in or workspace access, verify it with a local account created at `/signup`; seeded users cannot sign in.

For workflow changes, run `npm run db:seed` after migrating and follow the [demo walkthrough](docs/local-setup.md#try-the-workspace-with-demo-data) for the affected screens. For example, after editing an ask or completing a follow-up, check both the detail tab and its Command Center queue. For export changes, check that preview, copy, and download reflect the selected account, use case, or feedback filters.

For 01 Loop brand changes, check [app assets](public/brand/), [README banners](docs/brand/readme-banners/), and the [app metadata](src/app/layout.tsx) for any corresponding updates. Preview README banner changes in both light and dark modes and keep each theme's SVG and PNG in sync.

For app UI changes, check **Mist Parchment** (Light) and **Night Stone** (Dark) at desktop and mobile widths. Keep shared theme tokens and tooltip styles in [`globals.css`](src/app/globals.css) and preserve accessible names on icon-only actions. For workspace shell or theme changes, check the account menu's theme switch and verify that the theme survives a reload. See the [theme Playwright workflow](e2e/theme.spec.ts) and the [local test command](docs/local-setup.md#checks-and-tests).

## Checks before opening a PR

[`CI`](.github/workflows/ci.yml) runs these commands on Node.js 24:

```sh
npm ci
npm run lint
npm run format:check
npm run typecheck
npm test
npm run build
npx playwright install --with-deps chromium
npm run test:e2e
```

If the format check fails, run `npm run format` and review the diff. CI provisions PostgreSQL 16 with pgvector for the integration and end-to-end tests. See the [local Playwright instructions](README.md#end-to-end-tests) to run the workflows before opening a PR. If your change affects the schema, migrations, seed, or integration context, run the [local database integration suite](docs/local-setup.md#checks-and-tests) with a local role that can create databases and enable the `vector` extension:

```sh
node --env-file=.env node_modules/vitest/vitest.mjs run
```

For deployment or release changes, use the [self-hosting guide](docs/self-hosting.md) and [v1 release checklist](docs/v1-release-checklist.md).

## Database changes

1. Make the schema change in [`src/db/schema.ts`](src/db/schema.ts).
2. Generate the next migration with `npm run db:generate -- --name describe-change`, replacing `describe-change` with a short name for your change.
3. Review the generated SQL. Commit the schema change and all generated changes in [`drizzle/`](drizzle/), including the snapshot and journal in [`drizzle/meta/`](drizzle/meta/). Add a new migration rather than rewriting one that has already been applied.
4. Run `npm run db:migrate` against your local database, then run the database integration suite. Update the demo seed and [data model docs](docs/architecture.md#data-model) when they are affected.

## License

Contributions are licensed under the project's [MIT License](LICENSE).
