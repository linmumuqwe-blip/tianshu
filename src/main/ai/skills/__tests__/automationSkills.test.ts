import { describe, expect, it } from 'vitest'

import { isAutomationSkillAvailable } from '../automationSkills'

describe('automation skill capability routing', () => {
  it('exposes only the enabled surface without removing unrelated or user-owned skills', () => {
    const skills = [
      { source: 'builtin', folderName: 'tianshu-browser' },
      { source: 'builtin', folderName: 'tianshu-computer' },
      { source: 'builtin', folderName: 'tianshu-tool-guide' },
      { source: 'local', folderName: 'tianshu-computer' }
    ] as const
    const available = skills.filter((skill) => isAutomationSkillAvailable(skill, { browser: true, computer: false }))
    expect(available).toEqual([skills[0], skills[2], skills[3]])
    expect(skills.filter((skill) => isAutomationSkillAvailable(skill, { browser: false, computer: false }))).toEqual([
      skills[2],
      skills[3]
    ])
  })

  it('keeps gating a builtin row that still carries its pre-rename folder name', () => {
    const legacy = [
      { source: 'builtin', folderName: 'cherry-browser' },
      { source: 'builtin', folderName: 'cherry-computer' }
    ] as const
    expect(legacy.filter((skill) => isAutomationSkillAvailable(skill, { browser: true, computer: false }))).toEqual([
      legacy[0]
    ])
    expect(legacy.filter((skill) => isAutomationSkillAvailable(skill, { browser: false, computer: false }))).toEqual([])
  })

  it('matches the folder name case-insensitively, like the rest of the library', () => {
    const skill = { source: 'builtin', folderName: 'Tianshu-Browser' } as const
    expect(isAutomationSkillAvailable(skill, { browser: false, computer: true })).toBe(false)
  })
})
