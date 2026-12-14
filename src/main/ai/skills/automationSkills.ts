import type { InstalledSkill } from '@shared/data/api/schemas/skills'

import { normalizeFolderKey } from './skillPaths'

/**
 * Capability each bundled automation skill needs. The `cherry-*` entries are the pre-rename folder
 * names (see `builtinSkillRenames`): rows on older installs keep gating until startup retires them.
 */
const CAPABILITY_BY_FOLDER = new Map<string, 'browser' | 'computer'>([
  ['tianshu-browser', 'browser'],
  ['tianshu-computer', 'computer'],
  ['cherry-browser', 'browser'],
  ['cherry-computer', 'computer']
])

export function isAutomationSkillAvailable(
  skill: Pick<InstalledSkill, 'source' | 'folderName'>,
  access: { browser: boolean; computer: boolean }
): boolean {
  if (skill.source !== 'builtin') return true
  const capability = CAPABILITY_BY_FOLDER.get(normalizeFolderKey(skill.folderName))
  if (!capability) return true
  return access[capability]
}
