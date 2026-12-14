import type { InstalledSkill } from '@shared/data/api/schemas/skills'

import { RETIRED_BUNDLED_SKILL_FOLDERS } from './builtinSkillRenames'
import { normalizeFolderKey } from './skillPaths'

/** Bundled skills whose tools only exist inside Tianshu; never project them to ~/.agents/skills. */
export const RUNTIME_ONLY_BUILTIN_SKILLS = ['tianshu-browser', 'tianshu-computer', 'tianshu-tool-guide'] as const

/** Includes the pre-rename names so a stale row is withheld too, until startup removes it. */
const RUNTIME_ONLY = new Set<string>(
  [...RUNTIME_ONLY_BUILTIN_SKILLS, ...RETIRED_BUNDLED_SKILL_FOLDERS].map(normalizeFolderKey)
)

/** Only trusted builtins with an exact case-insensitive folder name are withheld from external export. */
export function isSkillExternallyExportable(skill: Pick<InstalledSkill, 'source' | 'folderName'>): boolean {
  if (skill.source !== 'builtin') return true
  return !RUNTIME_ONLY.has(normalizeFolderKey(skill.folderName))
}
