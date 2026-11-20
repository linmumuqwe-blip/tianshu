import { describe, expect, it } from 'vitest'

import { formatServerVersion } from '../serverVersion'

describe('formatServerVersion', () => {
  it('keeps short semantic versions', () => {
    expect(formatServerVersion('1.2.0')).toBe('1.2.0')
    expect(formatServerVersion(' 0.5.1 ')).toBe('0.5.1')
    expect(formatServerVersion('2026.11.20')).toBe('2026.11.20')
  })

  it('hides installation ids and other long values', () => {
    expect(formatServerVersion('github-mcp-server/remote-4add756f0ff9e2af80b085d7d1c306824d3d7301')).toBeNull()
    expect(formatServerVersion('1.2.3-beta+20261120.abcdef')).toBeNull()
  })

  it('treats missing or blank values as absent', () => {
    expect(formatServerVersion(null)).toBeNull()
    expect(formatServerVersion(undefined)).toBeNull()
    expect(formatServerVersion('   ')).toBeNull()
  })
})
