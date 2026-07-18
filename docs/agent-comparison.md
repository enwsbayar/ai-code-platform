# Open-Source Agent Comparison

Evaluated against: customizability, license, VS Code/IntelliJ integration, agent capabilities, ease of enterprise integration.

| | Cline | Continue | Kilo Code | OpenHands |
|---|---|---|---|---|
| License | Apache 2.0 | Apache 2.0 | Apache 2.0 (Cline/Roo fork) | MIT |
| VS Code integration | Mature, large user base | Mature, designed for enterprise config | Cline fork, smaller community | Extension exists, but strength is headless/Docker sandbox use |
| MCP support | Native | Native | Inherited from Cline | Yes, but different usage model |
| Rule / context injection | `.clinerules` file | `config.yaml` with "rules" + "context providers" — maps directly to our use case | `.kilocode`, close to Cline | Via system prompt, less structured |
| Setup weight | Light | Light | Light | Heavy (requires Docker sandbox) |
| Fit for this project | Good | **Best fit** | Good, no advantage over Continue | Too much infrastructure for a 1-month MVP |

## Decision: Continue

Continue's `config.yaml` already has first-class concepts for "rules" and "context providers" — exactly what's needed to inject coding standards, ADRs, and security rules. Both Cline and Continue support MCP, so the architectural win (not modifying the extension, only configuring it) applies either way; Continue's config model removes the need to build anything extra to plug in our MCP server's output.

Cline remains a reasonable fallback if Continue's MCP config proves limiting during Week 1 integration testing.
