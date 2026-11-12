import fs from 'node:fs'
import path from 'node:path'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { application } from '@application'
import { BUILTIN_AGENT_ROLE } from '@shared/ai/builtinAgent'

import {
  getBuiltinAgentPluginTemplateDirectory,
  getBuiltinAgentTemplateDirectory,
  loadBuiltinAgentDefaults
} from '../builtinAgentDefinition'

/**
 * Drift guard between the roles the code knows and the bundles the app ships.
 *
 * The 2.1.12 fork snapshot dropped the assistant entry from the role→bundle
 * tables while still shipping `resources/builtin-agents/cherry-assistant`; every
 * `assistant_session.create` (and the skill launcher, which reuses the assistant
 * input) then threw at runtime. These assertions fail on that class of mistake
 * instead of leaving it to a manual chat attempt.
 */
const BUNDLE_ROOT = path.resolve(process.cwd(), 'resources', 'builtin-agents')
const ROLES = Object.values(BUILTIN_AGENT_ROLE)

describe('builtin agent bundles', () => {
  beforeEach(() => {
    vi.spyOn(application, 'getPath').mockReturnValue(BUNDLE_ROOT)
  })

  const bundleDirectories = () =>
    fs
      .readdirSync(BUNDLE_ROOT, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()

  it('maps every shipped bundle to a role', () => {
    const mapped = new Set(
      ROLES.map((role) => path.basename(getBuiltinAgentTemplateDirectory(role) ?? '')).filter(Boolean)
    )
    expect(bundleDirectories().filter((name) => !mapped.has(name))).toEqual([])
  })

  it.each([BUILTIN_AGENT_ROLE.ASSISTANT, BUILTIN_AGENT_ROLE.SUPPORT, BUILTIN_AGENT_ROLE.DOCTOR])(
    'resolves %s to a bundle that ships an agent.json and a plugin manifest',
    (role) => {
      const templateDir = getBuiltinAgentTemplateDirectory(role)
      expect(templateDir).toBeDefined()
      expect(fs.existsSync(path.join(templateDir!, 'agent.json'))).toBe(true)
      expect(() => loadBuiltinAgentDefaults(role)).not.toThrow()

      const pluginDir = getBuiltinAgentPluginTemplateDirectory(role)
      expect(pluginDir).toBeDefined()
      expect(fs.existsSync(path.join(pluginDir!, '.claude', '.claude-plugin', 'plugin.json'))).toBe(true)
    }
  )

  it('gives support its own identity but the assistant plugin', () => {
    // The feedback chat must not inherit the assistant persona, while still loading
    // the four support skills that only the assistant bundle ships.
    expect(path.basename(getBuiltinAgentTemplateDirectory(BUILTIN_AGENT_ROLE.SUPPORT)!)).toBe('cherry-support')
    expect(path.basename(getBuiltinAgentPluginTemplateDirectory(BUILTIN_AGENT_ROLE.SUPPORT)!)).toBe('cherry-assistant')
    expect(loadBuiltinAgentDefaults(BUILTIN_AGENT_ROLE.SUPPORT).configuration.builtin_role).toBe('support')
  })
})
