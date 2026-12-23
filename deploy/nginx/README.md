# nginx for Lexikon

Site config for the nginx that fronts Lexikon on the VPS. nginx itself is deployed from another repository; it takes these files from here.

| File | Purpose |
| --- | --- |
| `lexikon-locations.conf` | Routing shared by every site below: `/api/` to the backend, everything else to the web image. Needs `$lexikon_api` and `$lexikon_web` set in the `server` block. |
| `lexikon.conf.template` | VPS site: HTTP→HTTPS redirect, ACME webroot, TLS from certbot, HSTS. |
| `local.conf`, `local-dev.conf` | Plain-HTTP sites used by the root `compose.yml` (`prod` and `dev` profiles) on `localhost:8080`. |

The SPA and the API must share one origin: the login gateway accepts writes only when `Origin` matches `Host`. That is why the proxy forwards `Host` with its port (`$http_host`). All `proxy_set_header` lines live at server level: a `proxy_set_header` inside a location would replace them, and the backend would get `Host: lexikon-api:8000` and answer `Invalid host header`. Only `/api/` reaches the backend, so its `/metrics` stays private.

## VPS setup

1. Create the shared network once (or let the nginx repository create it): `docker network create proxy`.
2. Start Lexikon on it, so nginx reaches `lexikon-api:8000` and `lexikon-web:8080`:

   ```bash
   cd backend && docker compose -f compose.yml -f compose.proxy.yml up -d
   cd web && docker compose -f compose.yml -f compose.proxy.yml up -d
   ```

   Set `PROXY_NETWORK` if the network has another name. In `backend/.env`, set `APP_ALLOWED_HOSTS=["<domain>"]`. The backend image needs the extras `--extra postgres-orm --extra deepl --extra wiktionary --extra lexicon` (repository variable `UV_SYNC_EXTRAS`, see `backend/docs/deployment.md`).
3. In the nginx container (official `nginx` image), joined to the `proxy` network:
   - mount `lexikon.conf.template` into `/etc/nginx/templates/`, and `lexikon-locations.conf` as `/etc/nginx/snippets/lexikon-locations.conf`;
   - set `LEXIKON_DOMAIN=<domain>`; the image's entrypoint substitutes only defined variables, so nginx's own `$host` and similar stay intact;
   - mount `/etc/letsencrypt` and the webroot `/var/www/certbot`, shared with certbot.
4. The first certificate. The TLS server cannot start without it, so issue it while only the port-80 server is active, or with `certbot certonly --standalone` before starting nginx:

   ```bash
   certbot certonly --webroot -w /var/www/certbot -d <domain>
   ```

   Then reload nginx after every renewal (`nginx -s reload`).

These files route `/api/` straight to the backend and have no login gateway. The web interface logs in through [uye-gate](https://github.com/uye-ltd/uye-gate): a public site must route `/auth/` and the browser's `/api/` to it, as its README describes under "Edge", and only `Authorization: Bearer lx_…` to the backend. Locally, `web/dev/token-login.html` stands in for it: it takes an API token from `lexikon-admin create-token` and keeps it in a cookie, which `local.conf` and `local-dev.conf` turn into the bearer header.

Check a change with `nginx -t` in the nginx container. The root `compose.yml` runs the same `lexikon-locations.conf` locally: `docker compose --profile prod up --build` serves the production images on `http://localhost:8080`.
