"""Week 1 goal: prove Cline can connect to a server we wrote and call a tool on it.
No real logic yet — just a tool that says hello back.
"""

from mcp.server.fastmcp import FastMCP

mcp = FastMCP("ai-code-platform")


@mcp.tool()
def hello(name: str) -> str:
    """Say hello. Used only to confirm Cline <-> MCP server connection works."""
    return f"Hello, {name}! The MCP server is connected."


if __name__ == "__main__":
    mcp.run()
