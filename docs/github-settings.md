# GitHub settings

For maintainers. Review `tools/github-hardening.sh`, then run it with an account that administers the repository:

```bash
./tools/github-hardening.sh
```

Run it once the foundation pull requests are merged, so that the required checks exist on `develop` and `main`.

## Manual steps

- Turn on two-factor authentication on every maintainer account.
- In **Settings → Actions → General**, require workflow lockfiles.
- Install the [Renovate app](https://github.com/apps/renovate) on the repository.
- Add the secrets `SONAR_TOKEN`, `CROWDIN_PROJECT_ID` and `CROWDIN_PERSONAL_TOKEN`.
- In SonarQube Cloud, keep **Automatic Analysis** off.
- After the first release, make the `unifiarr` package public.

## AI agents

Agents never get admin rights, release approval or package write access. Give them a fine-grained token limited to this repository, with **Contents** and **Pull requests** read and write, and nothing else. Do not run them with a maintainer's `gh` login.

## Deliberate differences

- The `v*` tag ruleset does not require signatures: the release workflow creates lightweight tags.
- `packages: write` is held by the release publishing job and by the `develop` image job. The latter runs without approval, only after a merge into `develop`, and cannot sign or attest.
- `id-token: write` is held by the release publishing job and by the GitHub Pages deployment, which needs it.
