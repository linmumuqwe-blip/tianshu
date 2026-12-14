import * as fs from 'node:fs/promises'

import { describe, expect, it } from 'vitest'

import { RETIRED_BUNDLED_SKILL_FOLDERS } from '../builtinSkillRenames'
import { RUNTIME_ONLY_BUILTIN_SKILLS, isSkillExternallyExportable } from '../skillExportPolicy'

describe('skill export policy', () => {
  it.each(RUNTIME_ONLY_BUILTIN_SKILLS)('withholds only the builtin %s, regardless of casing', (folderName) => {
    const capitalized = folderName.charAt(0).toUpperCase() + folderName.slice(1)
    for (const name of [folderName, folderName.toUpperCase(), capitalized]) {
      expect(isSkillExternallyExportable({ source: 'builtin', folderName: name })).toBe(false)
      expect(isSkillExternallyExportable({ source: 'local', folderName: name })).toBe(true)
    }
  })

  it.each(['cherry-custom', 'find-skills', 'office-transform', 'skill-creator', 'cherry-browser-extra'])(
    'allows the builtin %s',
    (folderName) => {
      expect(isSkillExternallyExportable({ source: 'builtin', folderName })).toBe(true)
    }
  )

  it.each(RETIRED_BUNDLED_SKILL_FOLDERS)('still withholds the retired builtin %s until it is removed', (folderName) => {
    expect(isSkillExternallyExportable({ source: 'builtin', folderName })).toBe(false)
    expect(isSkillExternallyExportable({ source: 'local', folderName })).toBe(true)
  })

  it('does not treat a renamed builtin as an exact prefix match', () => {
    expect(isSkillExternallyExportable({ source: 'builtin', folderName: 'tianshu-browser-extra' })).toBe(true)
  })

  it('explicitly classifies every bundled skill exactly once', async () => {
    const exportable = [
      'docx',
      'find-skills',
      'office-transform',
      'pdf',
      'pptx',
      'skill-creator',
      'webapp-testing',
      'xlsx'
    ]
    const resources = new URL('../../../../../resources/skills/', import.meta.url)
    const folders: string[] = []
    for (const entry of await fs.readdir(resources, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      await fs.readFile(new URL(`${entry.name}/SKILL.md`, resources), 'utf8')
      folders.push(entry.name)
    }
    expect(exportable.filter((name) => (RUNTIME_ONLY_BUILTIN_SKILLS as readonly string[]).includes(name))).toEqual([])
    expect(folders.sort()).toEqual([...exportable, ...RUNTIME_ONLY_BUILTIN_SKILLS].sort())
  })
})
