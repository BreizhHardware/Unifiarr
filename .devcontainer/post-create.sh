#!/bin/sh
set -eu
npm install --global --ignore-scripts pnpm@12.30.1
go install github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.16.0
go install github.com/zricethezav/gitleaks/v8@v8.30.1
pnpm install --frozen-lockfile
pnpm --filter @unifiarr/web-e2e exec playwright install --with-deps chromium
