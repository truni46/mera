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

## Mera áp dụng

Mera dùng **semantic-release + commitlint** chạy trên GitHub Actions, giữ quy trình tách CI khỏi release, gọn hơn LobeHub vì chỉ có một artifact là cặp Docker image `web`/`server`.

| File                            | Việc                                                                                                                                                                                 |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `commitlint.config.mjs`         | Kế thừa `@commitlint/config-conventional`; commit phải theo Conventional Commits.                                                                                                    |
| `.releaserc.cjs`                | Cấu hình semantic-release: nhánh `main` (stable), `next` (prerelease), `tagFormat: v${version}`, plugins `commit-analyzer`, `release-notes-generator`, `changelog`, `git`, `github`. |
| `CHANGELOG.md`                  | Changelog sinh tự động, không sửa tay.                                                                                                                                               |
| `package.json`                  | Script `release: semantic-release`; field `version` là version của dự án.                                                                                                            |
| `.github/workflows/ci.yml`      | PR + push `main`/`next`: commitlint (PR) → typecheck → build → test.                                                                                                                 |
| `.github/workflows/release.yml` | Push `main`/`next`: typecheck + test → `pnpm release` → build & push image GHCR theo tag vừa tạo.                                                                                    |

Quy ước commit: **Conventional Commits** (`<type>(<scope>): <subject>`), ví dụ `feat(chat): ...`, `fix(api): ...`, `docs: ...`. `feat` tăng minor, `fix`/`perf` tăng patch, các type còn lại không tự bump version.

Dự án đang ở giai đoạn **0.x (chưa stable)**. Trong `.releaserc.cjs`, `releaseRules` map `breaking` thành `minor`, nên `!`/`BREAKING CHANGE` chỉ tăng minor (`0.y.z` → `0.(y+1).0`) thay vì nhảy lên `1.0.0`. Khi sẵn sàng stable, xoá rule đó khỏi `.releaserc.cjs` rồi merge một commit breaking để lên `1.0.0`.

Version được bump ở **root `package.json`** (version của app Mera), hiện bắt đầu từ `0.0.0`. Các package nội bộ trong workspace vẫn là package private, chưa publish npm nên không được bump theo.

### semantic-release làm gì

Trên mỗi lần push vào nhánh được cấu hình:

1. Phân tích commit từ tag gần nhất để tính version kế tiếp.
2. Cập nhật `CHANGELOG.md` và `package.json`.
3. Commit `chore(release): <version> [skip ci]` và push cùng tag `v<version>` lên nhánh hiện tại.
4. Tạo GitHub Release (prerelease nếu là nhánh `next`).

Workflow không dùng `push tags` làm trigger phụ vì tag do `GITHUB_TOKEN` tạo không kích hoạt workflow khác. Vì vậy job `images` chạy nối tiếp trong cùng workflow, checkout đúng tag `v<version>` vừa tạo rồi build/push ảnh:

- `ghcr.io/<owner>/mera/web:v<version>`
- `ghcr.io/<owner>/mera/server:v<version>`

### Cắt release

Không chỉnh `package.json`, không tạo tag thủ công.

- **Stable:** merge commit Conventional vào `main`. semantic-release tạo bản stable `vX.Y.Z`.
- **Prerelease:** tạo nhánh `next` một lần (`git checkout -b next main && git push -u origin next`), sau đó push/merge commit vào `next`. semantic-release tạo `vX.Y.Z-next.N` và GitHub prerelease. Khi sẵn sàng, merge `next` vào `main` để phát hành stable.
- Lần đầu chưa có tag nào, workflow tự tạo tag nền `v0.0.0` tại root commit trước khi chạy semantic-release; các commit `feat`/breaking trong lịch sử cho ra release đầu tiên là `v0.1.0` (hoặc `v0.1.0-next.1` nếu chạy trên `next`).

Nếu bật branch protection cho `main`/`next`, cần cho phép GitHub Actions (`github-actions[bot]`) push hoặc chuyển sang GitHub App token; mặc định workflow dùng `secrets.GITHUB_TOKEN`.

### Kiểm tra local

```bash
# Kiểm tra commit vừa tạo
pnpm exec commitlint --from HEAD~1 --to HEAD --verbose

# Xem semantic-release sẽ làm gì (không push/commit thật)
pnpm exec semantic-release --dry-run --no-ci
```
