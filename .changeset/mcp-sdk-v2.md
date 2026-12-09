---
"@aikitstudio/agul-mcp": minor
---

Why: the MCP TypeScript SDK v2 is now the maintained line, and MCP Apps (`@modelcontextprotocol/ext-apps`) 2.x only works with it. Staying on SDK v1 meant AGUL could not be added to a server built on SDK v2, and it carried an old, heavy dependency tree. The critical `cross-spawn` advisory came in through the SDK v1 tree; the v2 client still uses `cross-spawn`, but only the patched version.

- Moved to `@modelcontextprotocol/server` 2.5, `@modelcontextprotocol/node` 2.1 (Streamable HTTP) and `@modelcontextprotocol/ext-apps` 2.1. The SDK v1 package `@modelcontextprotocol/sdk` is gone, which removes 67 packages from a fresh install.
- The MCP Apps wire protocol is unchanged, so Claude, ChatGPT, VS Code and other hosts show the AGUL view as before.
- Breaking for code that imports the server: `createAGULMcpServer()` now returns an SDK v2 `McpServer`. The package also needs Node.js 20 or later.
- Behaviour change from SDK v2: calling an unknown tool now returns a JSON-RPC error (`-32602`), not a result with `isError: true`.
- The bundled MCP Apps view is about 20% larger (262 KB to 318 KB), because ext-apps 2.x bundles its own dependencies.
