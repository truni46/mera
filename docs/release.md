# Release

> Học từ LobeHub: `lobehub/lobehub` @ `canary`. Ngày khảo sát 2026-12-08.

## LobeHub làm release thế nào

1. **Conventional Commits + commitlint.** `commitlint.config.mjs` trỏ `@lobehub/commitlint-config`; commit theo chuẩn (kèm gitmoji) là đầu vào cho versioning tự động.
2. **semantic-release** (`package.json`: `"release": "semantic-release"`, `.releaserc.cjs`):
   - Nhánh `main` = stable, nhánh `next` = prerelease.
   - Plugin thêm `@semantic-release/exec` chạy `npm run workflow:changelog` để sinh changelog riêng (`.changelogrc.cjs`).
   - Changelog viết bởi script `scripts/changelogWorkflow` (không dùng mặc định của semantic-release).
3. **Workflow tách theo mục tiêu** (không một file khổng lồ):
   - `test.yml` — CI (lint oxlint/stylelint, typecheck, test, coverage, sharding, DB test với Postgres service, một job `gate` làm check bắt buộc).
   - `release.yml` — trigger `push tags v*.*.*`; chạy lint + test rồi release (dùng GitHub App token để tạo release).
   - `release-docker.yml`, `release-sdk.yml`, `release-cli.yml`, `release-model-bank.yml`, `publish-canvas-runtime.yml` — publish từng artifact riêng (Docker / npm / desktop).
   - `auto-tag-release.yml`, `release-pr-version.yml` — tự bump version và mở PR version.
4. **Nhánh release + hotfix**: script `release:branch` (`scripts/releaseWorkflow`) cắt nhánh `release/weekly-*`; `hotfix:branch` cho `hotfix/*`. PR release lấy từ `canary` → `main`.

Tóm: **commit chuẩn → semantic-release bump version + tạo tag + changelog → workflow theo tag build/publish artifact**. Tách CI khỏi release, tách từng loại artifact thành workflow riêng.

## Mera áp dụng (template hiện tại)

Nhẹ hơn LobeHub (chưa cần nhiều artifact), nhưng giữ cùng hình:

| File | Việc |
|---|---|
| `.github/workflows/ci.yml` | PR + push `main`: `pnpm install --frozen-lockfile` → `typecheck` → `build` → `test`. |
| `.github/workflows/release.yml` | push tag `v*.*.*`: typecheck + test → build & push image `web`/`server` lên GHCR → tạo GitHub Release (`generate_release_notes`). |

Quy ước commit: **Conventional Commits** (`feat:`, `fix:`, `chore:`, `refactor:`, `docs:`…). Đây là đầu vào nếu sau này bật semantic-release.

### Cách cắt release

```bash
# bump version trong package.json (root) rồi:
git tag vX.Y.Z
git push origin vX.Y.Z
```

Tag kích hoạt `release.yml`. Ảnh GHCR: `ghcr.io/<owner>/mera/web:vX.Y.Z`, `ghcr.io/<owner>/mera/server:vX.Y.Z`.

### Bật semantic-release (khi cần tự động)

Hiện chưa cài (Simplicity First). Khi muốn:

```bash
pnpm add -Dw semantic-release @semantic-release/changelog @semantic-release/git @semantic-release/github
```

`.releaserc.cjs`:

```js
module.exports = {
  branches: ['main', { name: 'next', prerelease: true }],
  plugins: [
    '@semantic-release/commit-analyzer',
    '@semantic-release/release-notes-generator',
    '@semantic-release/changelog',
    ['@semantic-release/git', { assets: ['CHANGELOG.md', 'package.json'] }],
    '@semantic-release/github',
  ],
};
```

Rồi thêm job chạy `pnpm release` trên `main` (cần GitHub token + quyền ghi). Khi đó LobeHub-style: commit `/next` → prerelease, `main` → stable.
