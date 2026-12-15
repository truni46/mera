<p align="center">
  <img src="public/logo.svg" alt="Mera logo" width="160" />
</p>

<h1 align="center">Mera</h1>

<p align="center">
  An open-source agent platform for building your own personal team of AI agents.
</p>

## Overview

Mera gives people a personal team of AI agents they can shape around their work. Today you can configure agents, ground them in your own documents, keep useful memory across conversations, and chat with them using the model of your choice. Agents work over your context instead of a generic chat window.

The longer-term direction is to connect agents to the systems where business data already lives — data warehouses and lakes, operational databases, and internal tools. That turns Mera from a personal workspace into a platform for specialized agents that answer real questions in the flow of work.

The repository is a TypeScript monorepo built as a modular monolith. A single Hono server exposes type-safe internal APIs, streaming and file endpoints, public REST routes, and authentication, while the React SPA provides the agent workspace.

## Key Features

- **A personal team of agents** — create and configure agents for different jobs, switch between them in chat, and keep conversation history in one workspace.
- **Knowledge base with RAG** — upload PDF, DOCX, XLSX, PPTX, and text documents, organize them into folders, process them through a parse → chunk → embed pipeline, and attach documents to a chat for grounded answers with source references.
- **Semantic search** — search document chunks with pgvector; relevant context is injected into prompts and sources are returned to the UI.
- **Personal memory** — let agents remember preferences and facts, review or resolve memory operations, and control what each agent can recall.
- **Model flexibility** — a provider-agnostic model catalog and runtime for OpenAI-compatible and Anthropic-compatible APIs, including streaming, structured output, and per-provider request quirks.
- **Operational visibility** — opt-in, metadata-only OpenTelemetry traces, metrics, and logs, with a self-hosted collector stack for Tempo, Prometheus, Loki, Grafana, and Langfuse.

## Where Mera is heading

The next major step is data connections: letting agents plug into a data warehouse or lake so they can reason over business data, not only uploaded documents. We are still exploring the exact shape, but the kinds of agents we want to enable include:

- **Warehouse and product advisors** that help warehouse staff choose and recommend products from live inventory, sales, and catalog data.
- **Sales assistants** that suggest customer replies using product knowledge, history, and current information.
- **Vendor discovery agents** that help users find, compare, and evaluate vendors.

These are directions rather than shipped features.

## Architecture

- `apps/web` — Vite + React + TypeScript SPA with Tailwind CSS v4 and shadcn/ui.
- `apps/server` — Hono host serving `/trpc`, `/webapi` (SSE chat and file endpoints), `/api/v1` (OpenAPI), and `/api/auth/*` (Better Auth).
- `packages/*` — shared workspace packages for database access (Drizzle + PostgreSQL/pgvector), auth, tRPC, model runtime and catalog, context building, document parsing, RAG, prompts, OpenAPI, and observability.

Mera is in early development (0.x). APIs, data schemas, and features may change before 1.0.

## Quick Start

```bash
pnpm install
pnpm dev:all
```

## Documentation

- [Architecture](docs/architecture.md) — system design and roadmap.
- [Conventions](docs/conventions.md) — layout, naming, module and API conventions.
- [Data model](docs/data-model.md) — database schema.
- [API](docs/api.md) — HTTP surfaces and endpoints.
- [Observability](docs/observability.md) — OTel traces/metrics/logs + self-hosted Langfuse (metadata-only).
- [Release process](docs/release.md) — versioning, changelog, and releases.
- [Repository rules](REPO-RULES.md) — rules with supporting evidence.

## License

Released under the [Apache License 2.0](LICENSE).
