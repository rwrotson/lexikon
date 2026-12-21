# syntax=docker/dockerfile:1
# Dependabot updates the pinned digests.
ARG NODE_IMAGE=node:24-alpine@sha256:ebfe2f90462722a7a4de65e91990e97fe0d401c70e0e762c5b53302f905ec1c1
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:mainline-alpine@sha256:b5047b9b76845eac124358373c6852377c52e4b05834a47647e955dd91cb8f1e

FROM ${NODE_IMAGE} AS deps
WORKDIR /app
# Skip Git hook installation; pnpm comes from `packageManager` via corepack.
ENV CI=true LEFTHOOK=0 npm_config_store_dir=/pnpm/store
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm install --frozen-lockfile

FROM deps AS development
COPY . .
EXPOSE 5173
CMD ["pnpm", "exec", "vite", "--host", "0.0.0.0"]

FROM deps AS build
COPY . .
# Type checking and tests run in CI; the image only bundles. Source maps, if enabled, stay out of the image.
RUN pnpm exec vite build && find dist -name '*.map' -delete

FROM ${NGINX_IMAGE} AS production
LABEL org.opencontainers.image.description="Lexikon web interface" \
      org.opencontainers.image.licenses="MIT"
# Apply Alpine security updates released since the base image was built.
USER 0
RUN apk upgrade --no-cache
USER 101
ARG APP_VERSION=dev
ARG APP_GIT_SHA=unknown
ENV NGINX_ENVSUBST_OUTPUT_DIR=/tmp/nginx APP_VERSION=$APP_VERSION APP_GIT_SHA=$APP_GIT_SHA
COPY docker/nginx/templates /etc/nginx/templates
COPY docker/nginx/conf.d/default.conf /etc/nginx/conf.d/default.conf
COPY --chmod=0755 docker/entrypoint.d/16-runtime-config.envsh /docker-entrypoint.d/
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/healthz"]
