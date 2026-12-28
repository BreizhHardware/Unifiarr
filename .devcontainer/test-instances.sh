#!/bin/sh
# Runs the integration and end-to-end tests against disposable instances.
# Usage: .devcontainer/test-instances.sh [stable|nightly]
# Without argument, the pinned versions are used. KEEP=1 leaves the containers up.
set -eu
directory=$(cd "$(dirname "$0")" && pwd)
cd "$directory/.."

files="-f $directory/compose.yml -f $directory/compose.ci.yml"
case "${1:-}" in
  '') ;;
  stable) files="$files -f $directory/compose.latest.yml" ;;
  nightly) files="$files -f $directory/compose.nightly.yml" ;;
  *) echo "usage: $0 [stable|nightly]" >&2 && exit 2 ;;
esac

"$directory/init-env.sh"
set -a
. "$directory/.env"
set +a

# A separate project, so that a running devcontainer is left alone.
compose() {
  # shellcheck disable=SC2086
  docker compose -p unifiarr-test $files "$@"
}
cleanup() {
  status=$?
  [ "$status" -eq 0 ] || compose logs --tail 50
  [ "${KEEP:-}" = 1 ] || compose down -v
  exit "$status"
}
trap cleanup EXIT

# The image registry rate limits shared CI runners.
attempt=1
until compose pull --quiet; do
  [ "$attempt" -lt 4 ] || exit 1
  sleep $((attempt * 30))
  attempt=$((attempt + 1))
done

compose run --rm seed
# Seeding twice changes nothing.
compose run --rm seed
compose up -d dex
pnpm exec nx run server:integration --output-style=static
pnpm exec nx run web-e2e:live --output-style=static
