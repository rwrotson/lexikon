# Deployment

## Container image

The `Dockerfile` has these stages:

- `deps`: installs packages with pnpm.
- `development`: runs the Vite dev server, for `compose.dev.yml`.
- `build`: bundles the app with `vite build`. Source maps are off; set `build.sourcemap: 'hidden'` in `vite.config.ts` when an error tracker uploads them in CI. The image build deletes any `.map` files.
- `production`: unprivileged nginx (UID 101, port 8080).

The production image:

- Serves the SPA with a fallback to `index.html` for client-side routes (a missing file with a static extension such as `.js`, `.css`, or `.png` is a `404`; other paths, including ones with dots, are routes), `/healthz` for health checks, and immutable caching for hashed `/assets/*`.
- Writes `/config.js` from the `APP_*` settings declared in the config schema at startup (`docker/entrypoint.d/16-runtime-config.envsh`). One image therefore works in every environment. See [Configuration](./configuration.md).
- Refuses to start when `APP_API_BASE_URL` is not empty or an `http(s)` origin with a port in 1–65535 and no path, query, or fragment. The browser applies the same rule and shows the error instead of starting.
- Sends a strict Content Security Policy and other security headers (`docker/nginx/templates/snippets/security-headers.conf.template`). `connect-src` includes `APP_API_BASE_URL` when it is set. HSTS belongs on the TLS-terminating proxy.
- Renders nginx templates into `/tmp`, so it runs with a read-only root filesystem, `cap_drop: ALL`, and `no-new-privileges`.

```bash
docker build -t lexikon-web .
docker run --rm -p 8080:8080 -e APP_ENABLE_MOCKS=true lexikon-web                      # demo with MSW
docker run --rm -p 8080:8080 -e APP_API_BASE_URL=https://api.example.com lexikon-web   # real API
```

## API

The image serves no API, and mocks are disabled by default. Users log in through [uye-gate](https://github.com/uye-ltd/uye-gate), which answers `/auth/` and forwards `/api/` to the backend. Both accept writes only from the site's own origin. Serve everything from one origin: keep `APP_API_BASE_URL` empty and put a reverse proxy in front that routes `/auth/` and `/api/` to the gateway, `/api/` requests with `Authorization: Bearer lx_…` to the backend (`../backend`) directly, and everything else to this image. Without the gateway this image cannot log anybody in: release it together with that route. Browsers that still have a `lexikon_session` cookie from a password log-in keep working. The repository's `deploy/nginx/` holds a config without the gateway, used by the root `compose.yml`. `compose.proxy.yml` attaches this service to the proxy's network as `lexikon-web`: `docker compose -f compose.yml -f compose.proxy.yml up -d`. A separate API origin through CORS does not work with the session cookie.

Set `APP_SESSION_COOKIE_SECURE=true` (the production default) on the backend behind HTTPS, and add the public hostname to its `APP_ALLOWED_HOSTS`.

Requests that reach nginx under `/api/` get a `404` problem response instead of the SPA fallback, so a missing route shows an error rather than an HTML page.

## Compose

`compose.yml` runs the image from `IMAGE_REF` on `127.0.0.1:${WEB_PORT:-8080}`, with a read-only filesystem and log rotation. Put a reverse proxy in front for TLS.

```bash
IMAGE_REF=ghcr.io/rwrotson/lexikon-web:<commit-sha> docker compose up -d
```

`compose.dev.yml` runs the dev server in a container with `src/` mounted, on the MSW mocks. For the whole stack (PostgreSQL, migrations, the backend, this app, and nginx), use the repository root's `compose.yml`:

```bash
docker compose -f compose.yml -f compose.dev.yml up --build   # here: dev server on mocks
docker compose --profile dev up --build                       # repository root: everything, http://localhost:8080
```

## Releases

Pushing to `main` runs the repository's `deploy.yml` workflow. It runs both CI suites, including the web image smoke test and Trivy scan, then publishes `ghcr.io/rwrotson/lexikon-web` and `ghcr.io/rwrotson/lexikon-backend` for `linux/amd64` with the same full commit SHA tag. The workflow signs both digests with Cosign and verifies both signatures before promotion to `latest`.
