export const GEN_UI_TOOL_NAME = 'render_ui'

// Agent sessions reach the tool through the in-process builtin tools MCP server. That server was
// renamed from `cherry-tools`, and Pi sanitizes the dash, so every spelling is recognized: live
// sessions mount `tianshu-tools`, while history and stored policies still carry the old ids.
const BUILTIN_TOOLS_SERVERS = ['tianshu-tools', 'tianshu_tools', 'cherry-tools', 'cherry_tools']

/**
 * Recognizes a `render_ui` call by its wire name: bare in Assistant topics, MCP-prefixed in Agent sessions.
 * With `server`, `name` is the unprefixed tool name of that MCP server.
 */
export function isGenUiToolName(name: string, server?: string): boolean {
  if (server !== undefined) return name === GEN_UI_TOOL_NAME && BUILTIN_TOOLS_SERVERS.includes(server)
  return (
    name === GEN_UI_TOOL_NAME || BUILTIN_TOOLS_SERVERS.some((prefix) => name === `mcp__${prefix}__${GEN_UI_TOOL_NAME}`)
  )
}
