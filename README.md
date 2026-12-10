# AI Code Platform

A governance layer around the [Cline](https://github.com/cline/cline) AI coding agent, built during my internship at HAVELSAN (summer 2026).

The goal: when a developer writes code with an AI agent inside VS Code, the agent should

1. **respect file permissions**: only touch files the developer's role is allowed to change, and
2. **follow a reference project**: write code that matches the conventions and implementation of an existing project the manager links to it.

Everything runs locally: Postgres, Qdrant and Ollama. No code leaves the machine.

> **Status: prototype.** It was built and tested on single developer machines. See [Known limitations](#known-limitations) before using any part of it for real.

## How it works

```
             ┌─────────────────────────┐
 Manager ──▶ │  Web panel (React)      │  users, roles, projects, file access,
             │  :5173                  │  reference links (drag & drop canvas)
             └───────────┬─────────────┘
                         │ REST + JWT
             ┌───────────▼─────────────┐        ┌──────────────────────┐
             │  Backend (FastAPI)      │ ◀────▶ │  Postgres            │
             │  :8000                  │        │  RBAC, audit log     │
             └───────────┬─────────────┘        └──────────────────────┘
                         │ /internal/*  (permission checks, ACL, audit)
             ┌───────────▼─────────────┐        ┌──────────────────────┐
 Developer ▶ │  VS Code + Cline fork   │ ──────▶│  RAG platform        │
             │  + hook scripts         │ prompt │  :8100, MCP server   │
             └─────────────────────────┘ context│  Qdrant + Ollama     │
                                                └──────────────────────┘
```

- **Manager panel**: create projects (or import an existing codebase), define roles, give users file access by glob pattern, approve permission requests, and link projects to each other on a drag-and-drop canvas.
- **Cline fork**: adds an "Enterprise login" screen that signs in against the backend. Each provisioned project gets hook scripts in `.clinerules/hooks/`.
- **Hooks**: `PreToolUse` / `PostToolUse` check every file write against the backend's permission rules and write it to the audit log. `UserPromptSubmit` injects RAG context from the reference project into every prompt.
- **RAG platform**: indexes code and documents into Qdrant. Code is split by tree-sitter into functions and classes. Text uses semantic chunking. It serves retrieval over an HTTP API and as an MCP server (`search_codebase`, ...).

### The reference-project flow

1. Import a project that contains real code and click **Analyze**. It gets indexed into the RAG.
2. Create a second, empty project. On the canvas, drag a link from it to the first project.
3. Open the second project in VS Code and ask Cline to build something. Code chunks from the reference project are injected into each prompt, so the model follows its conventions.

The reference project is never writable from the second project. The link only exists in the database.

### What I learned on the way

- **Asking the model to search is not enough.** Even with an MCP tool and a reminder in the system prompt, Cline almost never called `search_codebase` by itself. Injecting context in the `UserPromptSubmit` hook on every prompt was the only reliable method.
- **The embedding model matters most for non-English queries.** With `all-minilm` / `nomic-embed-text`, Turkish questions could not find the right file in the reference project. Switching both code and documents to the multilingual `bge-m3` fixed it. The experiments behind this decision are in the companion repo, [rag](https://github.com/enwsbayar/rag).
- **Hooks can warn, but they cannot block one tool call.** Cline 4.0.12 can only cancel the whole task. Real enforcement must come from the OS (NTFS ACLs, see `hook-scripts/apply_acl.ps1`).

## Tech stack

| Part | Stack |
|---|---|
| Backend | Python, FastAPI, PostgreSQL 16, JWT (python-jose), Docker |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4 |
| RAG | Qdrant, Ollama (`bge-m3`, `qwen2.5-coder`), tree-sitter, pdfplumber, python-docx, MCP (FastMCP) |
| Agent | Cline (vendored fork, TypeScript), PowerShell / Bash hooks |

## Repository layout

```
backend/         FastAPI app: auth, users, roles, projects, permissions, audit, provisioning
frontend/        React manager and developer panels
rag-platform/    ingestion, chunking, embeddings, retrieval, API server, MCP server
hook-scripts/    Cline hooks copied into each provisioned project
database/        init.sql (schema) and seed.sql (default roles)
scripts/         dev start script, user provisioning, reindex, permission expiry
cline/           vendored Cline fork (Apache-2.0)
```

## Running it locally

Requirements: Docker Desktop, Python 3.11+, Node 20+, and [Ollama](https://ollama.com) with the models pulled:

```bash
ollama pull bge-m3
ollama pull qwen2.5-coder:3b
```

1. **Backend and database.** Create `backend/.env`:

   ```env
   SECRET_KEY=change-me
   ALGORITHM=HS256
   ACCESS_TOKEN_EXPIRE_MINUTES=480
   HOST_WORKSPACE_ROOT=C:\path\to\ai-code-platform\workspace
   HOST_REPO_ROOT=C:\path\to\ai-code-platform
   # optional, for password emails
   SMTP_USER=
   SMTP_PASSWORD=
   ```

   Then run:

   ```bash
   docker compose up -d --build
   ```

   Postgres is published on port **5433**, not 5432, to avoid a clash with a native Windows Postgres.

2. **RAG platform.**

   ```bash
   cd rag-platform
   python -m venv .venv
   .venv\Scripts\activate
   pip install -r requirements.txt
   copy .env.example .env      # set OLLAMA_LLM_HOST=http://localhost:11434 if you run one Ollama
   python api_server.py
   ```

3. **Frontend.**

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

   Open http://localhost:5173.

`scripts/start-dev.ps1` starts steps 2 and 3 in separate windows once Docker is up. To build the Cline fork as a VS Code extension, see `cline/apps/vscode/scripts/reinstall-local.ps1`.

## Known limitations

This is a prototype. These gaps are known and were not fixed:

- **Shell commands bypass RBAC.** The hooks check file-write tools only. Cline's `run_commands` is not checked.
- **The RAG API on :8100 has no authentication** and allows all CORS origins.
- **Hooks only warn.** Blocking needs the OS-level ACL scripts, which were not installed on the development machines.
- **No database migrations.** `database/init.sql` runs only on an empty volume. Schema changes must be applied by hand.
- Paths and defaults assume a single Windows development machine.

## Credits

- Built together with [Zeynep Akçay](https://github.com/zeynepakcayy), who wrote the first version of the RAG platform.
- `cline/` is a fork of [Cline](https://github.com/cline/cline), licensed under Apache-2.0 (see `cline/LICENSE`).
