import { describe, expect, it } from 'vitest'

import { BUILTIN_MCP_DISPLAY, resolveBuiltinMcpDisplay } from '../builtinMcpDisplay'

describe('builtinMcpDisplay', () => {
  it('maps every seeded built-in server to a readable label and description', () => {
    for (const name of ['fetch', 'sequential-thinking', 'filesystem', 'git', 'memory']) {
      const display = resolveBuiltinMcpDisplay(name)
      expect(display, name).toBeDefined()
      expect(display?.label.length, name).toBeGreaterThan(0)
      expect(display?.description.length, name).toBeGreaterThan(0)
    }
  })

  it('keeps the raw name for servers without a display entry', () => {
    expect(resolveBuiltinMcpDisplay('first-server')).toBeUndefined()
    expect(BUILTIN_MCP_DISPLAY['nope']).toBeUndefined()
  })
})
