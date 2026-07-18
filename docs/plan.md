# 5-Week Plan (2 people, Jul 18 – Aug 24)

## Week 1 (Jul 18–25) — Decision + scaffolding
- Person A: hands-on trial of Cline/Continue/Kilo Code/OpenHands, finalize comparison, MCP integration PoC
- Person B: backend scaffold (auth schema, docker-compose for Postgres + Qdrant)
- Deliverable: agent-comparison.md finalized, decision presented

## Week 2 (Jul 25–Aug 1) — RAG MVP
- Index sample docs (1-2 coding standards, 1 ADR, 1 security rule) into Qdrant
- Implement `search_context` MCP tool, test manually from Continue
- Deliverable: querying from the IDE returns the right doc chunk

## Week 3 (Aug 1–8) — Auth + Audit
- JWT login endpoint, 2 fixed roles
- Every MCP call written to `audit_log`
- Deliverable: unauthorized calls rejected, all calls logged

## Week 4 (Aug 8–15) — Integration + mini admin panel
- Wire MCP server + auth end to end
- React: doc upload screen, audit log viewer screen
- Deliverable: developer asks a question in Continue → gets an enterprise-context-aware answer → query shows up in the audit panel

## Week 5 (Aug 15–24) — Polish + presentation
- Bug fixes, demo script, README pass
- Write up Phase 2 proposals (full RBAC, multi-project, IntelliJ) as a follow-up doc
- Deliverable: live demo + final presentation + "next steps" report
