# ─────────────────────────────────────────────────────────────────────────────
# Stage 1 — build the static site
# ─────────────────────────────────────────────────────────────────────────────
# Base images are pinned by digest, not just by tag. A tag is mutable, so
# "node:26-alpine" can silently become a different image between the build that
# was tested and the build that ships. Renovate keeps these digests current.
FROM node:26-alpine@sha256:86e5f875d14818ce8131f24a3e8936c20694140045b8f03b645e60534852424e AS build

WORKDIR /app

# Manifests first, so the dependency layer is reused whenever only the site or
# its data changed, which is the common case.
COPY package.json package-lock.json ./

# `npm ci` installs exactly what the lockfile pins and fails if the lockfile is
# out of date with package.json. package.json's `allowScripts` denies esbuild's
# and @parcel/watcher's install scripts (neither is needed: esbuild ships a
# prebuilt binary through its platform package, and @parcel/watcher only serves
# `sass --watch`), so no package install script runs in this image.
RUN npm ci

COPY astro.config.mjs tsconfig.json ./
COPY src/ ./src/
COPY public/ ./public/

# freminal's published data, committed by the data sync workflow. The build
# reads it from the build context: there is no network access to freminal or
# GitHub at image build time, so the image is exactly what the commit holds.
COPY freminal-data/ ./freminal-data/

# `npm run build` is `astro check && astro build`, so a type error, or data
# that violates the site's schemas, fails the image build rather than
# deploying a broken page.
RUN npm run build

# ─────────────────────────────────────────────────────────────────────────────
# Stage 2 — serve
# ─────────────────────────────────────────────────────────────────────────────
# nginx-unprivileged runs as UID 101 and listens on 8080, keeping its pid and
# temp files under /tmp. Run it as:
#
#   docker run --read-only --tmpfs /tmp --cap-drop ALL -p 8080:8080 <image>
FROM nginx/nginx-unprivileged:1-alpine@sha256:49e1d0154e09907c0042c8ac6c48b760c3f1a36d0859bbe29be7738134d794b8 AS serve

# Only the built output crosses the stage boundary. Node, npm, node_modules and
# the source stay behind, so the shipped image holds static files and nginx.
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

# The base image already runs as this user; stating it keeps the image
# unprivileged even if the base ever changes its default.
USER 101

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD ["/bin/sh", "-c", "wget --quiet --tries=1 --spider http://localhost:8080/healthz || exit 1"]

CMD ["nginx", "-g", "daemon off;"]
