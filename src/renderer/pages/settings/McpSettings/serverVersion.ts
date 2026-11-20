/**
 * Servers report `serverInfo.version` at handshake, and some put their installation id there
 * (GitHub reports `github-mcp-server/remote-<hash>`). Only a short, version-looking string is worth
 * showing; anything else is treated as absent so it cannot crowd the card header or the detail title.
 */
const MAX_DISPLAY_LENGTH = 20

export function formatServerVersion(version: string | null | undefined): string | null {
  const trimmed = version?.trim()
  if (!trimmed) return null
  if (trimmed.length > MAX_DISPLAY_LENGTH || trimmed.includes('/')) return null
  return trimmed
}
