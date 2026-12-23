#!/usr/bin/env bash
# The same steps as .github/workflows/ci.yml, on this machine, for when GitHub Actions cannot run.
# Needs no database. With a Docker stack up (deploy/mac.sh start), also run: node bench/staging-check.mjs
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/Library/pnpm/nodejs/24.22.3/bin:$PATH"
export NEXT_TELEMETRY_DISABLED=1 ASTRO_TELEMETRY_DISABLED=1
export PAYLOAD_SECRET=ci-only-not-a-secret DATABASE_URL=postgres://ci:ci@127.0.0.1:1/ci
pnpm install --frozen-lockfile
pnpm --filter @dd/cms exec tsc --noEmit -p tsconfig.json
pnpm --filter @dd/cms exec tsx --test tests/design.test.ts
pnpm --filter @dd/cms build
pnpm --filter @dd/web build
echo "CI trên máy: đạt."
