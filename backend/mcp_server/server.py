from mcp.server.fastmcp import FastMCP

from . import audit, rag
from .auth import require_role

mcp = FastMCP("ai-code-platform")


@mcp.tool()
def search_context(query: str, token: str, top_k: int = 5) -> list[dict]:
    """Search internal coding standards / ADRs / security rules relevant to `query`.

    `token` is the caller's JWT, required on every call for auth + audit.
    """
    claims = require_role(token, allowed=("admin", "developer"))
    results = rag.search_context(query, top_k=top_k)
    audit.log_query(
        user_id=claims["sub"],
        role=claims["role"],
        query=query,
        retrieved_doc_ids=[r["id"] for r in results],
    )
    return results


if __name__ == "__main__":
    mcp.run()
