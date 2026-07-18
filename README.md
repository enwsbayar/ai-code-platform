# AI Code Platform

Enterprise capabilities layered on top of an open-source coding agent (Continue), so AI-assisted development follows a company's coding standards, architecture decisions, and security rules — and every query is auditable.

## Why this exists

Standard AI coding assistants have no awareness of internal standards, ADRs, or security policy, and nothing about their usage is logged or governed. This project wraps an existing open-source agent with:

- **RAG service** — indexes internal docs (coding standards, ADRs, security rules) in Qdrant and retrieves relevant context per query
- **Auth** — JWT-based, two roles (`admin`, `developer`)
- **Audit log** — every query, the context returned, and the user is recorded
- **Admin panel** — minimal React UI: upload/manage docs, view audit log

## Architecture

We do **not** fork or rebuild the IDE extension. [Continue](https://github.com/continuedev/continue) already supports MCP (Model Context Protocol) and configurable rules/context providers, so the enterprise layer is exposed as a single MCP server that Continue is pointed at.

```
VS Code (Continue extension, unmodified)
        │  MCP protocol
        ▼
MCP Server (backend/mcp_server)
   ├─ search_context tool → retrieves relevant docs from Qdrant
   ├─ JWT auth (2 roles)
   └─ logs every call to the audit table
        │
        ▼
Postgres (audit log)  +  Qdrant (vector DB)
        ▲
React admin panel (frontend/) — doc upload, audit log viewer
```

See [docs/architecture.md](docs/architecture.md) for details, [docs/agent-comparison.md](docs/agent-comparison.md) for why Continue was chosen over Cline/Kilo Code/OpenHands, and [docs/plan.md](docs/plan.md) for the 5-week build plan.

## Status

Week 1 — scaffolding + architecture decision. Not yet runnable end-to-end.

## Stack (assumed — change if you disagree)

- Backend / MCP server: Python, FastAPI, `mcp` SDK, `qdrant-client`
- Vector DB: Qdrant
- Audit DB: Postgres
- Frontend: React
- Local infra: Docker Compose
