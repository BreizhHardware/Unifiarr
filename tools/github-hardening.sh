#!/usr/bin/env bash
# Applies the repository settings. For the maintainer to review and run, with admin rights.
# Safe to run again. See docs/github-settings.md for the manual steps.
set -euo pipefail

repo=${1:-BreizhHardware/Unifiarr}
maintainer=${repo%/*}

api() { gh api --silent -H 'X-GitHub-Api-Version: 2022-11-28' "$@"; }

echo '==> Merge settings'
api -X PATCH "repos/$repo" \
  -f default_branch=develop \
  -F allow_squash_merge=true -F allow_merge_commit=true -F allow_rebase_merge=false \
  -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=PR_BODY \
  -F delete_branch_on_merge=true

echo '==> Security features'
api -X PUT "repos/$repo/vulnerability-alerts"
api -X PUT "repos/$repo/private-vulnerability-reporting"
api -X PUT "repos/$repo/immutable-releases"
api -X PATCH "repos/$repo" --input - <<'JSON'
{ "security_and_analysis": {
  "secret_scanning": { "status": "enabled" },
  "secret_scanning_push_protection": { "status": "enabled" } } }
JSON

echo '==> Actions policy'
api -X PUT "repos/$repo/actions/permissions" \
  -F enabled=true -f allowed_actions=selected -F sha_pinning_required=true
# Includes the actions used by composite actions (see actions.lock).
api -X PUT "repos/$repo/actions/permissions/selected-actions" --input - <<'JSON'
{ "github_owned_allowed": true, "verified_allowed": false, "patterns_allowed": [
  "amannn/action-semantic-pull-request@*", "anchore/sbom-action@*",
  "aquasecurity/setup-trivy@*", "aquasecurity/trivy-action@*", "crowdin/github-action@*",
  "docker/build-push-action@*", "docker/login-action@*", "docker/setup-buildx-action@*",
  "docker/setup-qemu-action@*", "golangci/golangci-lint-action@*", "ossf/scorecard-action@*",
  "pnpm/action-setup@*", "sigstore/cosign-installer@*", "SonarSource/sonarqube-scan-action@*",
  "zizmorcore/zizmor-action@*" ] }
JSON
# Read-only token by default. Creating pull requests is needed by the Crowdin workflow.
api -X PUT "repos/$repo/actions/permissions/workflow" \
  -f default_workflow_permissions=read -F can_approve_pull_request_reviews=true
api -X PUT "repos/$repo/actions/permissions/fork-pr-contributor-approval" \
  -f approval_policy=all_external_contributors

echo '==> Environments and Pages'
reviewer=$(gh api "users/$maintainer" -q .id)
api -X PUT "repos/$repo/environments/release" --input - <<JSON
{ "reviewers": [{ "type": "User", "id": $reviewer }],
  "prevent_self_review": false, "can_admins_bypass": false,
  "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true } }
JSON
branches=$(gh api "repos/$repo/environments/release/deployment-branch-policies" -q '.branch_policies[].name')
if ! grep -qx main <<<"$branches"; then
  api -X POST "repos/$repo/environments/release/deployment-branch-policies" -f name=main -f type=branch
fi
gh api "repos/$repo/pages" >/dev/null 2>&1 || api -X POST "repos/$repo/pages" -f build_type=workflow

echo '==> Version baseline'
# Without it, semantic-release would call the first release 1.0.0.
if ! gh api "repos/$repo/git/ref/tags/v0.0.0" >/dev/null 2>&1; then
  first=$(gh api "repos/$repo/commits?sha=main&per_page=100" -q '.[-1].sha')
  api -X POST "repos/$repo/git/refs" -f ref=refs/tags/v0.0.0 -f sha="$first"
fi

echo '==> Rulesets'
checks=(
  'Lint, types and build' 'Tests and coverage gates' 'Image build and scan' 'SonarQube Cloud'
  'Secret scan' 'govulncheck' 'Dependency review' 'Workflow lint' 'Workflow lockfile'
  'CodeQL (go)' 'CodeQL (javascript-typescript)' 'CodeQL (actions)' 'Conventional title'
)
required=$(printf '%s\n' "${checks[@]}" | jq -R '{context: .}' | jq -sc .)

# Creates the ruleset, or updates the one with the same name.
ruleset() {
  local name=$1 body=$2 id
  id=$(gh api "repos/$repo/rulesets" -q ".[] | select(.name == \"$name\") | .id")
  if [[ -n "$id" ]]; then
    api -X PUT "repos/$repo/rulesets/$id" --input - <<<"$body"
  else
    api -X POST "repos/$repo/rulesets" --input - <<<"$body"
  fi
}

# The admin bypass applies to pull requests only: a single maintainer cannot approve
# their own. Remove it once there is a second maintainer.
branch_ruleset() {
  jq -n --arg name "$1" --arg ref "refs/heads/$1" --argjson methods "$2" --argjson checks "$required" '{
    name: $name, target: "branch", enforcement: "active",
    bypass_actors: [{ actor_type: "RepositoryRole", actor_id: 5, bypass_mode: "pull_request" }],
    conditions: { ref_name: { include: [$ref], exclude: [] } },
    rules: [
      { type: "deletion" }, { type: "non_fast_forward" }, { type: "required_signatures" },
      { type: "pull_request", parameters: {
        required_approving_review_count: 1, require_code_owner_review: true,
        dismiss_stale_reviews_on_push: true, require_last_push_approval: false,
        required_review_thread_resolution: true, allowed_merge_methods: $methods } },
      { type: "required_status_checks", parameters: {
        strict_required_status_checks_policy: false, required_status_checks: $checks } }
    ] }'
}

ruleset main "$(branch_ruleset main '["merge"]')"
# "merge" stays allowed on develop to bring hotfixes back.
ruleset develop "$(branch_ruleset develop '["squash","merge"]')"
ruleset release-tags '{
  "name": "release-tags", "target": "tag", "enforcement": "active",
  "conditions": { "ref_name": { "include": ["refs/tags/v*"], "exclude": [] } },
  "rules": [{ "type": "deletion" }, { "type": "non_fast_forward" }, { "type": "update" }] }'

echo 'Done. Finish with the manual steps in docs/github-settings.md.'
