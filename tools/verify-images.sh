#!/usr/bin/env bash
# Lists published image tags that have no matching release or no valid attestation.
# Needs GH_TOKEN with packages:read, and a docker login to ghcr.io for attestations.
set -euo pipefail

repo=${GITHUB_REPOSITORY:-BreizhHardware/Unifiarr}
owner=${repo%/*}
image=ghcr.io/$(echo "$repo" | tr '[:upper:]' '[:lower:]')
package=${image##*/}

# One line per published version: "<digest> <tag> <tag>..."
if ! versions=$(gh api --paginate "/users/$owner/packages/container/$package/versions" \
  -q '.[] | select(.metadata.container.tags | length > 0) | "\(.name) \(.metadata.container.tags | join(" "))"' 2>&1); then
  if grep -q 'HTTP 404' <<<"$versions"; then
    echo "No published image yet." >&2
    exit 0
  fi
  echo "$versions" >&2
  exit 2
fi

status=0
while read -r digest tags; do
  [[ -z "$digest" ]] && continue
  # Signature and attestation artifacts are tagged after the digest they describe.
  [[ "$tags" == sha256-* ]] && continue
  # Development builds are unsigned: only the release job may sign and attest.
  [[ "$tags" == develop ]] && continue
  release=''
  for tag in $tags; do
    if [[ "$tag" == v* ]]; then
      release=$tag
      gh release view "$tag" --repo "$repo" >/dev/null 2>&1 || { echo "- \`$tag\`: no matching release"; status=1; }
    elif [[ "$tag" != latest ]]; then
      echo "- \`$tag\` ($digest): unexpected tag"
      status=1
    fi
  done
  [[ -z "$release" && " $tags " == *' latest '* ]] && { echo "- \`latest\` ($digest): not a released version"; status=1; }
  if ! gh attestation verify "oci://$image@$digest" --repo "$repo" \
    --signer-workflow "$repo/.github/workflows/release.yml" >/dev/null 2>&1; then
    echo "- $digest ($tags): no valid attestation"
    status=1
  fi
done <<<"$versions"
exit $status
