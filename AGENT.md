# AGENT.md

Rules for AI agents working in this repository.

## Secrets and sensitive data

- **Never read, open, print, log, diff, or copy project secrets.** This includes `.env`, `.env.*` (e.g. `.env.local`, `.env.production`), credential files, private keys, keystores, and any file containing tokens or secrets.
- **Never read or output sensitive values** of any kind: database/R2/LLM/OCR credentials, access keys, API keys, OAuth client secrets, JWTs, session cookies, passwords, private keys, or encryption keys.
- When debugging environment configuration, inspect **only variable names and whether they are set** (for example `KEY: set=true/false`); never print or return the value.
- Do not use commands that could dump the environment or file contents containing secrets. Filter output so only key names are shown.
- Never put secrets in code, comments, commit messages, issues, logs, chat responses, or documentation. Use redacted placeholders such as `<redacted>` or `${VAR}` when an example is needed.
- Never commit `.env` or any secret-bearing file. If a secret is found in the working tree or git history, stop and alert the user instead of exposing or rewriting it.
- If a tool or command unexpectedly returns a secret value, do not repeat it; notify the user and proceed without echoing it.
