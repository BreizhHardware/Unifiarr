#!/bin/sh
# Creates a random API key for the disposable test instances, once.
set -eu
env_file="$(dirname "$0")/.env"
[ -f "$env_file" ] || echo "SEED_API_KEY=$(openssl rand -hex 16)" >"$env_file"
