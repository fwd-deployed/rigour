# Self-host Rigour

Rigour is an internal, single-workspace CRM. Run it behind HTTPS and a team-only access layer (for example, a VPN or identity-aware proxy). Slack, Linear, and GitHub links do not require integration credentials.

## Production Docker Compose

Use Docker Engine with Docker Compose v2. Run from a checked-out release. The default `docker-compose.yml` is for local development; production uses the separate `compose.production.yml` file.

1. Create a private file named `.env.production` outside version control, with mode `0600`. Use separate values from two runs of `openssl rand -hex 32` for the PostgreSQL password and session secret.

   ```dotenv
   POSTGRES_PASSWORD=<generated database password>
   DATABASE_URL=postgresql://rigour:<same database password>@postgres:5432/rigour
   SESSION_SECRET=<separate generated session secret>
   APP_URL=https://crm.example.com
   INTEGRATION_ENCRYPTION_KEY=<another generated secret>
   ```

   `DATABASE_URL` is read by the app and migration tools. If you supply your own password containing URL punctuation, percent-encode it in the URL. `SESSION_SECRET` must be at least 32 bytes; keep it stable across restarts. `APP_URL` is the canonical public HTTPS origin used in Open Graph metadata. `INTEGRATION_ENCRYPTION_KEY` (64 hex characters) encrypts stored integration tokens; keep it stable and back it up separately, because tokens cannot be decrypted without it. The optional `RIGOUR_PORT` sets the host loopback port (default: 3000).

2. Start PostgreSQL, apply the versioned migrations with the one-off tools service, then start the app:

   ```sh
   docker compose --env-file .env.production -f compose.production.yml up -d --wait postgres
   docker compose --env-file .env.production -f compose.production.yml run --rm --build tools
   docker compose --env-file .env.production -f compose.production.yml up -d --build --wait app
   curl --fail http://127.0.0.1:3000/api/health
   ```

   Health should report `"database":"connected"`. PostgreSQL is not published to the host. The app is published on loopback only so a host reverse proxy can reach it.

3. Configure a trusted reverse proxy to terminate TLS for `APP_URL` and forward to `http://127.0.0.1:3000` (or `RIGOUR_PORT`). Preserve the original Host and set `X-Forwarded-Proto: https` at the proxy rather than trusting a client-supplied value. Restrict access to the intended team. Do not expose the app port or PostgreSQL publicly. Open `/signup` over the private HTTPS route to create the first user; `/signup` then closes. Use `/login` thereafter.

### Optional demo data

Only seed a disposable demo instance, never a live CRM. After migrations:

```sh
docker compose --env-file .env.production -f compose.production.yml run --rm tools npm run db:seed
```

Seeded demo users cannot sign in. Use `/signup` to create the first usable account.

## Back up, restore, and upgrade

Take encrypted, access-controlled backups on a regular schedule and before every upgrade. Keep backups off-host and retain the deployment config and its credentials separately.

```sh
umask 077
docker compose --env-file .env.production -f compose.production.yml exec -T postgres \
  pg_dump -U rigour -d rigour -Fc > "rigour-$(date -u +%F).dump"
```

Test restoration into an **empty, isolated** staging database. With the staging app stopped and its PostgreSQL service running:

```sh
docker compose --env-file .env.production -f compose.production.yml exec -T postgres \
  pg_restore -U rigour -d rigour --exit-on-error < rigour-YYYY-MM-DD.dump
```

### Moving from `postgres:16-alpine` to pgvector

The Compose files now use a Debian-based pgvector image with the same PostgreSQL major version, so the data volume is reused. Its text sort order differs from Alpine's, so existing text indexes must be rebuilt. Stop the app, take a backup, then run:

```sh
docker compose --env-file .env.production -f compose.production.yml up -d --wait postgres
docker compose --env-file .env.production -f compose.production.yml exec -T postgres \
  psql -U rigour -d rigour -c 'REINDEX DATABASE rigour;'
```

Then run the migration and app startup commands above. A PostgreSQL server you manage yourself needs pgvector installed, and the migration role must be allowed to run `CREATE EXTENSION vector`.

For upgrades, stop writes, take a backup, check out the new release, and rerun the migration and app startup commands above. Confirm health, login, and a representative workflow before reopening access. Rollback after an incompatible migration requires restoring the matching database backup, not just restarting the old image. Do not use `down -v` unless you intend to delete the database volume.
