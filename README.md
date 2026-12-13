<p align="center">
  <img src="public/logo.svg" alt="Mera logo" width="160" />
</p>

<h1 align="center">Mera</h1>

<p align="center">
  AI Tutor — chat with an agent and manage knowledge (RAG) over your documents.
</p>

## Key Features

> 🚧 Coming soon.

## Quick Start

Cần Node 20+, pnpm (qua corepack) và PostgreSQL có extension `pgvector`.

```bash
corepack enable
pnpm install

# .env: DB_*, AUTH_SECRET, LLM_* (và BYOK_SECRET nếu muốn tách secret mã hoá key)
pnpm --filter @mera/db db:migrate
```

Chạy dev (web ở :5173, API ở :3001):

```bash
pnpm dev:all       # cả hai, song song
pnpm dev:server    # chỉ backend (tsx watch)
pnpm dev:web       # chỉ frontend (vite)
```

BYOK: sau khi đăng nhập, vào **Settings → Providers** để lưu API key của riêng bạn
(OpenAI / Anthropic / Google / OpenRouter / Ollama / vLLM). Key được mã hoá AES-256-GCM trước khi
ghi DB và là **nguồn credential duy nhất** — server không đọc API key provider từ `.env`. Menu
model trong composer chỉ liệt kê provider bạn đã lưu key.

## Documentation

- [Architecture](docs/architecture.md) — system design and roadmap.
- [Conventions](docs/conventions.md) — layout, naming, module and API conventions.
- [Data model](docs/data-model.md) — database schema.
- [API](docs/api.md) — HTTP surfaces and endpoints.
- [Release notes](docs/release.md) — what changed in each release.
- [Repository rules](REPO-RULES.md) — rules with supporting evidence.

## License

Released under the [Apache License 2.0](LICENSE).
