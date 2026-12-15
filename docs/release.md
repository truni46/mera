# Release

> Learned from LobeHub: `lobehub/lobehub` @ `canary`. Survey date: 2026-12-08.

## How LobeHub does releases

1. **Conventional Commits + commitlint.** `commitlint.config.mjs` points to `@lobehub/commitlint-config`; commits following the standard (with gitmoji) are the input for automated versioning.
2. **semantic-release** (`package.json`: `"release": "semantic-release"`, `.releaserc.cjs`):
   - `main` branch = stable, `next` branch = prerelease.
   - A plugin adds `@semantic-release/exec` running `npm run workflow:changelog` to generate a separate changelog (`.changelogrc.cjs`).
   - The changelog is written by the `scripts/changelogWorkflow` script (not semantic-release's default).
3. **Workflows split by goal** (not one giant file):
   - `test.yml` — CI (lint oxlint/stylelint, typecheck, test, coverage, sharding, DB tests with a Postgres service, a `gate` job as the required check).
   - `release.yml` — trigger `push tags v*.*.*`; runs lint + test then releases (uses a GitHub App token to create the release).
   - `release-docker.yml`, `release-sdk.yml`, `release-cli.yml`, `release-model-bank.yml`, `publish-canvas-runtime.yml` — publish each artifact separately (Docker / npm / desktop).
   - `auto-tag-release.yml`, `release-pr-version.yml` — auto-bump the version and open a version PR.
4. **Release + hotfix branches**: script `release:branch` (`scripts/releaseWorkflow`) cuts a `release/weekly-*` branch; `hotfix:branch` for `hotfix/*`. The release PR goes from `canary` → `main`.

Summary: **standard commits → semantic-release bumps version + creates tag + changelog → workflow per tag builds/publishes artifacts**. Separate CI from release, separate each artifact type into its own workflow.

## Mera applies this

Mera uses **semantic-release + commitlint** running on GitHub Actions, keeps the process of separating CI from release, and is simpler than LobeHub because there is only one artifact: the Docker image pair `web`/`server`.

| File                            | Purpose                                                                                                                                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `commitlint.config.mjs`         | Extends `@commitlint/config-conventional`; commits must follow Conventional Commits.                                                                                                                               |
| `.releaserc.cjs`                | semantic-release config: `main` (stable), `next` (prerelease) branches, `tagFormat: v${version}`, plugins `commit-analyzer`, `release-notes-generator`, `changelog`, `npm` (`npmPublish: false`), `git`, `github`. |
| `CHANGELOG.md`                  | Auto-generated changelog; do not edit manually.                                                                                                                                                                    |
| `package.json`                  | Script `release: semantic-release`; the `version` field is the project's version.                                                                                                                                  |
| `.github/workflows/ci.yml`      | PR + push `main`/`next`: commitlint (PR) → typecheck → build → test.                                                                                                                                               |
| `.github/workflows/release.yml` | Push `main`/`next`: typecheck + test → `pnpm release` → build & push GHCR images for the tag just created.                                                                                                         |

Commit convention: **Conventional Commits** (`<type>(<scope>): <subject>`), e.g. `feat(chat): ...`, `fix(api): ...`, `docs: ...`. `feat` bumps minor, `fix`/`perf` bump patch, other types don't bump the version automatically.

The project is in the **0.x (pre-stable)** stage. In `.releaserc.cjs`, `releaseRules` maps `breaking` to `minor`, so `!`/`BREAKING CHANGE` only bumps minor (`0.y.z` → `0.(y+1).0`) instead of jumping to `1.0.0`. When ready for stable, remove that rule from `.releaserc.cjs` then merge a breaking commit to reach `1.0.0`.

The version is bumped in **root `package.json`** (the Mera app version) by `@semantic-release/npm` with `npmPublish: false`. Internal workspace packages remain private packages and are not yet published to npm, so they are not bumped along.

### What semantic-release does

On each push to a configured branch:

1. Analyze commits since the last tag to calculate the next version.
2. Update `CHANGELOG.md` and `package.json`.
3. Commit `chore(release): <version> [skip ci]` and push with tag `v<version>` to the current branch.
4. Create a GitHub Release (prerelease if on the `next` branch).

The workflow doesn't use `push tags` as a secondary trigger because tags created by `GITHUB_TOKEN` don't trigger other workflows. So the `images` job runs sequentially in the same workflow, checks out the exact `v<version>` tag just created, then builds/pushes images:

- `ghcr.io/<owner>/mera/web:v<version>`
- `ghcr.io/<owner>/mera/server:v<version>`

### Cutting a release

Don't edit `package.json`, don't create tags manually.

- **Stable:** merge a Conventional commit into `main`. semantic-release creates stable `vX.Y.Z`.
- **Prerelease:** create the `next` branch once (`git checkout -b next main && git push -u origin next`), then push/merge commits into `next`. semantic-release creates `vX.Y.Z-next.N` and a GitHub prerelease. When ready, merge `next` into `main` to release stable.
- The first time there are no tags, the workflow creates the base tag `v0.0.0` at the root commit before running semantic-release; `feat`/breaking commits in history produce a first release of `v0.1.0` (or `v0.1.0-next.1` if running on `next`).

If branch protection is enabled for `main`/`next`, allow GitHub Actions (`github-actions[bot]`) to push or switch to a GitHub App token; by default the workflow uses `secrets.GITHUB_TOKEN`.

### Local checks

```bash
# Check the commit just created
pnpm exec commitlint --from HEAD~1 --to HEAD --verbose

# See what semantic-release would do (no actual push/commit)
pnpm exec semantic-release --dry-run --no-ci
```
