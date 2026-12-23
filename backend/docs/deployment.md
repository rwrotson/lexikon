# Docker and VPS deployment

## Local development

```bash
cp .env.example .env
docker compose -f compose.yml -f compose.dev.yml up --build
```

The development stage installs all extras and the dev group, mounts `src/`, and reloads on code changes. It binds to host localhost. Add `--profile postgres`, `--profile redis`, `--profile mongodb`, or `--profile clickhouse` to start local backing services.

## Release and VPS

On pushes to `main`, the repository's `deploy.yml` runs the backend and web checks, including Trivy scans, and publishes two `linux/amd64` images to GHCR. The backend image is `ghcr.io/rwrotson/lexikon-backend` and includes the PostgreSQL ORM, DeepL, and Wiktionary extras. The workflow tags both images with the full commit SHA, signs each digest with Cosign, then verifies both signatures before promotion to `latest`. Authenticate Docker before pulling private images.

For manual Compose deployments, place `compose.yml` and a private `.env` file in one directory. Set `IMAGE_REF` to the image tagged with the desired commit SHA, `APP_ENVIRONMENT=production`, `APP_ALLOWED_HOSTS` to your public hostname, and any required service settings. Then:

```bash
docker compose pull
docker compose up -d
docker compose ps
curl http://127.0.0.1:8000/ready
```

The service listens on `127.0.0.1:${APP_PORT:-8000}` of the VPS. Terminate TLS in an external Caddy, Nginx, or Traefik reverse proxy, pass requests to that address, and block `/metrics` publicly. Set HSTS and any request rate limits at the reverse proxy. Allow your Prometheus scraper to reach the internal address. Uvicorn runs with `--proxy-headers`, and Compose sets `FORWARDED_ALLOW_IPS=*` so access logs show the real client address; this is safe only because the port is bound to the host's localhost. Set `FORWARDED_ALLOW_IPS` to your proxy addresses if the port is reachable otherwise. For example, a Caddyfile can deny public metrics while routing API requests:

```caddyfile
api.example.com {
    @metrics path /metrics
    respond @metrics 404
    header Strict-Transport-Security "max-age=31536000"
    reverse_proxy 127.0.0.1:8000
}
```

Set `APP_ALLOWED_HOSTS=["api.example.com"]` for this example. Scrape Prometheus directly from localhost on the VPS. To enable startup migrations, set `APP_POSTGRES_ORM__MIGRATION_DSN` to a SQLAlchemy URL for the migration role. Alembic uses a database advisory lock to serialize concurrent migrations, and the app serves traffic after migration succeeds. Set `APP_POSTGRES_ORM__DSN` to the runtime role's URL. For manual migrations, run `docker compose run --rm migrate` with the new image before routing traffic to it.

The container runs as a non-root user with a read-only root filesystem and a `/tmp` tmpfs. It writes logs to stdout, and Compose rotates them at 3 × 10 MB. Docker stops the app with a 30-second grace period, and Uvicorn finishes in-flight requests for up to 20 seconds.

`/live` is the container healthcheck and returns `{"status", "version", "git_sha"}` from `APP_VERSION` and `APP_GIT_SHA`; use `/ready` for traffic admission. No automatic SSH deployment occurs. To roll back, set `IMAGE_REF` to an earlier tag and repeat the pull/up commands.

An image refuses to start with `APP_POSTGRES_ORM__MIGRATION_DSN` against a database that a newer image has migrated (`Can't locate revision`). Before rolling back across a migration, run `alembic downgrade <revision>` with the newer image and the migration DSN; `0006_review_snapshots` undoes the Keycloak links, which the next login restores by email.

## Login through Keycloak

The login is off until `APP_KEYCLOAK__ISSUER` and `APP_KEYCLOAK__INTERNAL_URL` are set. [uye-gate](https://github.com/uye-ltd/uye-gate) signs users in, keeps their tokens and forwards `/api/` with `Authorization: Bearer <access token>`. The backend takes every decision itself:

- A bearer token that starts with `lx_` is an API token and never involves Keycloak. Any other one must be an RS256 access token of the realm with `aud` `lexikon-api` and `azp` `lexikon`; otherwise the answer is `401`.
- The realm's keys are fetched from `<internal URL>/protocol/openid-connect/certs`, cached for 10 minutes and fetched again for an unknown key ID. While Keycloak is down, known keys keep working; a token with an unknown key gets `503`.
- The claim `roles` must contain `access`. `403` answers tell the reasons apart by `type`:

| Status | `type` | Meaning |
| --- | --- | --- |
| 403 | `urn:lexikon:access-not-granted` | Signed in, but without the role `access` |
| 403 | `urn:lexikon:email-not-verified` | First login without a verified email |
| 403 | `urn:lexikon:email-taken` | The email belongs to a user who is linked to another Keycloak account |
| 503 | `urn:lexikon:identity-unavailable` | The signing keys cannot be fetched; try again |

Users are found by `sub`, stored in `users.oidc_subject`. The first login links the user with the same verified email, ignoring case, or creates one with the native language `ru`. Afterwards the email only follows Keycloak: a changed verified address is copied unless another user has it. A person whose Keycloak account was deleted and created again has a new `sub` and gets `email-taken`; after checking who it is, unlink the user with `UPDATE users SET oidc_subject = NULL WHERE email = '...'`.

API tokens stay an administrator's task: `lexikon-admin create-token EMAIL` needs no web session. No web session can create, list or revoke tokens. Removing the role or disabling the Keycloak account does not revoke API tokens; delete them from `api_tokens`.

Earlier releases also had a login with a password and the `lexikon_session` cookie, which did not check the role. The column `users.password_hash` and the table `web_sessions` stay until a later release drops them, so an image from before the removal still starts on this database, and it accepts the old passwords and cookies again. Before such a rollback on a public site, empty both:

```sql
UPDATE users SET password_hash = NULL;
DELETE FROM web_sessions;
```
