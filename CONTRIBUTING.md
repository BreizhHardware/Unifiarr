# Contributing to Unifiarr

Everything is written in English: code, comments, commits, issues, pull requests and documentation.

## Setup

Install Go 1.27, Node 24, pnpm, [golangci-lint](https://golangci-lint.run/) and [gitleaks](https://github.com/gitleaks/gitleaks), then:

```bash
pnpm install
```

This also installs the git hooks (Lefthook). A devcontainer is provided in `.devcontainer/`.

## Git flow

| Branch               | Role                                                             |
| -------------------- | ---------------------------------------------------------------- |
| `main`               | Releases only                                                    |
| `develop`            | Integration, default target of pull requests                     |
| `feature/*`, `fix/*` | Work branches, from `develop`                                    |
| `release/*`          | Release preparation, merged into `main` with a merge commit      |
| `hotfix/*`           | Merged into `main` with a merge commit, then back into `develop` |

Pull requests into `develop` are squash merged.

## Commits

[Conventional Commits](https://www.conventionalcommits.org/). The pull request title follows the same rule, because it becomes the squashed commit. Versions follow Semantic Versioning.

## Tests

```bash
pnpm exec nx run-many -t format-check lint typecheck test build e2e
```

- A change comes with its tests and its documentation.
- Unit and integration coverage, and end-to-end coverage alone, must each stay at or above 80 % and must not drop.
- Never run write tests against real instances.
- Translations are managed in Crowdin: only edit English source files.

## Review

`main` and `develop` require a pull request, green CI and a code owner review. Resolve every conversation before merging.

## Changing GitHub Actions

`.github/workflows/actions.lock` pins every action, including transitive ones, to a commit. After adding or updating an action (Renovate pull requests included, since Renovate does not update the lockfile), run:

```bash
gh actions-lock
```

The command needs the `github/gh-actions-lock` extension. CI fails when the lockfile is out of date.

## AI policy

- The project is developed with AI assistance, notably Claude Code.
- AI-assisted contributions are welcome. **Disclose** AI use and its extent in the pull request.
- The human author is responsible for the contribution: they have read it, understand it, have tested it and can explain it in review.
- No unreviewed autonomous pull requests or issues.
- Make sure generated code is compatible with GPL-3.0.
- Never give an AI tool secrets, API keys or private user data.
