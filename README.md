# AI Code Platform

An enterprise-capable layer on top of Cline (open-source VS Code coding agent), so it can search internal documents (coding standards, security rules), only work for logged-in users, and log every query.

## Status

Cline is connected to a custom MCP server (`backend/mcp_server/server.py`) and a local embedding model is working (`rag.py`). Qdrant/Postgres via Docker have not been started yet. See [PLAN.md](PLAN.md) for the full task list (Weeks 1-3) and [ENES-SETUP-LOG.md](ENES-SETUP-LOG.md) for a step-by-step record of what's actually been done.

## Docs

- [PLAN.md](PLAN.md) — task checklist, organized by week, each item explained as What/Why/How
- [ENES-SETUP-LOG.md](ENES-SETUP-LOG.md) — real, hands-on record of setup steps taken
