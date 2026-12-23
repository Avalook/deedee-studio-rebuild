# One image for the three Node services (admin app, static server, forms). The admin app builds the site
# itself when someone presses "Đăng website", so the whole workspace and its build tools stay in the image.
FROM node:24.22.3-bookworm-slim
ENV PNPM_HOME=/pnpm NEXT_TELEMETRY_DISABLED=1 ASTRO_TELEMETRY_DISABLED=1 COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile \
  && PAYLOAD_SECRET=build-only DATABASE_URL=postgres://x:x@127.0.0.1:1/x pnpm --filter @dd/cms build \
  && mkdir -p /app/var
