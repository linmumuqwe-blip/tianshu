/**
 * MCP server identities that outlive a rename.
 *
 * The built-in tool server used to be called `cherry-tools`. Agent configs, message
 * metadata and tool approvals written by older builds still carry that id, so every
 * reader accepts both spellings while new sessions mount `tianshu-tools`.
 */
export const BUILTIN_TOOLS_SERVER_ID = 'tianshu-tools'

/** `cherry_tools` is the Pi-sanitized spelling of the same legacy id. */
const LEGACY_BUILTIN_TOOLS_SERVER_IDS: readonly string[] = ['cherry-tools', 'cherry_tools']

export function isBuiltinToolsServerId(value: unknown): boolean {
  if (typeof value !== 'string' || !value) return false
  return value === BUILTIN_TOOLS_SERVER_ID || LEGACY_BUILTIN_TOOLS_SERVER_IDS.includes(value)
}

/** Every server id the builtin tool server has ever been mounted under, newest first. */
const BUILTIN_TOOLS_SERVER_IDS: readonly string[] = [BUILTIN_TOOLS_SERVER_ID, ...LEGACY_BUILTIN_TOOLS_SERVER_IDS]

/** Server ids of the builtin tool server, newest first; for rules written as `mcp__<server>__<tool>`. */
export function builtinToolsServerIds(): readonly string[] {
  return BUILTIN_TOOLS_SERVER_IDS
}

/** Current wire name of one builtin tool, e.g. `mcp__tianshu-tools__web_search`. */
export function builtinToolWireName(toolName: string): string {
  return `mcp__${BUILTIN_TOOLS_SERVER_ID}__${toolName}`
}

/**
 * Wire names a builtin tool may still appear under, current spelling first.
 *
 * Renderers and policy checks see names from live sessions (current id) and from
 * history written before the rename (legacy ids), so they must accept both.
 */
export function builtinToolWireNames(toolName: string): string[] {
  // Pi composes its MCP tool names from the server id with non-word characters replaced, so the
  // same server also shows up as `mcp__tianshu_tools__…` in its sessions.
  const names = BUILTIN_TOOLS_SERVER_IDS.flatMap((serverId) => [
    `mcp__${serverId}__${toolName}`,
    `mcp__${serverId.replace(/-/g, '_')}__${toolName}`
  ])
  return [...new Set(names)]
}

/** True when `name` is this builtin tool under the current or any legacy server id. */
export function isBuiltinToolWireName(name: string | null | undefined, toolName: string): boolean {
  if (!name) return false
  return builtinToolWireNames(toolName).includes(name)
}

/** Rewrites a legacy builtin-tool wire name to the current id; other names pass through untouched. */
export function normalizeBuiltinToolName(name: string): string {
  if (!name.startsWith('mcp__')) return name
  const rest = name.slice('mcp__'.length)
  const separator = rest.indexOf('__')
  if (separator <= 0) return name
  const serverId = rest.slice(0, separator)
  if (!isBuiltinToolsServerId(serverId) || serverId === BUILTIN_TOOLS_SERVER_ID) return name
  return builtinToolWireName(rest.slice(separator + 2))
}
