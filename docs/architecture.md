# Architecture

## Components

### MCP Server (`backend/mcp_server`)
Single Python service exposing MCP tools to the Continue extension.

- `search_context(query, project?)` — embeds the query, searches Qdrant, returns top-k doc chunks
- Auth middleware validates a JWT on every call, resolves role (`admin` / `developer`)
- Every call is written to the `audit_log` table (user, query, returned doc ids, timestamp)

### RAG (`backend/mcp_server/rag.py`)
- Docs (coding standards, ADRs, security rules) are chunked and embedded, stored in Qdrant
- No custom retrieval logic beyond top-k similarity for the MVP — reranking/filtering is a Phase 2 item

### Auth (`backend/mcp_server/auth.py`)
- JWT issuance via a login endpoint
- Two fixed roles: `admin` (manage docs), `developer` (query only)
- No per-project/per-document ACL in the MVP — that's Phase 2

### Audit (`backend/mcp_server/audit.py`)
- Postgres table: `id, user_id, role, query, retrieved_doc_ids, timestamp`
- Written synchronously on every `search_context` call

### Admin panel (`frontend/`)
Two screens only:
1. Document upload/list (triggers embedding + Qdrant insert)
2. Audit log viewer (read-only table, filter by user/date)

No user/role management CRUD UI in the MVP — roles are seeded directly in the DB.

## Explicitly out of scope for the MVP

- Full RBAC (per-project/per-document ACL, role hierarchy)
- Standalone Prompt Builder / Context Engine service (its logic lives inside `search_context` instead)
- IntelliJ extension
- Building a custom VS Code extension (Continue is used unmodified, configured via MCP)

These are noted as Phase 2 candidates once the MVP proves the retrieval + audit loop works end to end.
