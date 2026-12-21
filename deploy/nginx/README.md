# nginx for Lexikon

Site config for the nginx that fronts Lexikon on the VPS. nginx itself is deployed from another repository; it takes these files from here.

| File | Purpose |
| --- | --- |
| `lexikon-locations.conf` | Routing shared by every site below: `/api/` to the backend, `/macos/` as static files (macOS app downloads and Sparkle appcast), everything else to the web image. Needs `$lexikon_api` and `$lexikon_web` set in the `server` block. |
| `lexikon.conf.template` | VPS site: HTTP→HTTPS redirect, ACME webroot, TLS from certbot, HSTS. |
| `local.conf`, `local-dev.conf` | Plain-HTTP sites used by the root `compose.yml` (`prod` and `dev` profiles) on `localhost:8080`. |

The SPA and the API must share one origin: the backend rejects cookie-authenticated writes whose `Origin` differs from `Host`. That is why the proxy forwards `Host` with its port (`$http_host`). All `proxy_set_header` lines live at server level: a `proxy_set_header` inside a location would replace them, and the backend would get `Host: lexikon-api:8000` and answer `Invalid host header`. Only `/api/` reaches the backend, so its `/metrics` stays private.

## VPS setup

1. Create the shared network once (or let the nginx repository create it): `docker network create proxy`.
2. Start Lexikon on it, so nginx reaches `lexikon-api:8000` and `lexikon-web:8080`:

   ```bash
   cd backend && docker compose -f compose.yml -f compose.proxy.yml up -d
   cd web && docker compose -f compose.yml -f compose.proxy.yml up -d
   ```

   Set `PROXY_NETWORK` if the network has another name. In `backend/.env`, set `APP_ALLOWED_HOSTS=["<domain>"]`. `APP_SESSION_COOKIE_SECURE` defaults to `true` in production. The backend image needs the extras `--extra postgres-orm --extra deepl --extra wiktionary --extra lexicon` (repository variable `UV_SYNC_EXTRAS`, see `backend/docs/deployment.md`).
3. In the nginx container (official `nginx` image), joined to the `proxy` network:
   - mount `lexikon.conf.template` into `/etc/nginx/templates/`, and `lexikon-locations.conf` as `/etc/nginx/snippets/lexikon-locations.conf`;
   - set `LEXIKON_DOMAIN=<domain>`; the image's entrypoint substitutes only defined variables, so nginx's own `$host` and similar stay intact;
   - mount `/etc/letsencrypt` and the webroot `/var/www/certbot`, shared with certbot.
4. The first certificate. The TLS server cannot start without it, so issue it while only the port-80 server is active, or with `certbot certonly --standalone` before starting nginx:

   ```bash
   certbot certonly --webroot -w /var/www/certbot -d <domain>
   ```

   Then reload nginx after every renewal (`nginx -s reload`).

## macOS app downloads

`/macos/` serves `/srv/lexikon/macos/` read-only: `appcast.xml` (Sparkle's update feed, cached 5 minutes), `Lexikon-<version>.zip` archives and optional `Lexikon-<version>.html` release notes (cached a year, they never change). Only the directory has to exist on the VPS and be mounted into the nginx container (`/srv/lexikon/macos:/srv/lexikon/macos:ro`); the config itself stays unchanged. Without the mount, such as in the local compose, `/macos/` answers 404.

Publish a release built by `make release` (see `macos/README.md`) from the repository root, archives first and the appcast last, so the feed never points at a file that is not there yet:

```bash
rsync -av --exclude appcast.xml macos/dist/ <vps>:/srv/lexikon/macos/
rsync -av macos/dist/appcast.xml <vps>:/srv/lexikon/macos/
```

The URL of the feed, `https://<domain>/macos/appcast.xml`, goes into `macos/sparkle-feed-url.txt`.

Check a change with `nginx -t` in the nginx container. The root `compose.yml` runs the same `lexikon-locations.conf` locally: `docker compose --profile prod up --build` serves the production images on `http://localhost:8080`.
