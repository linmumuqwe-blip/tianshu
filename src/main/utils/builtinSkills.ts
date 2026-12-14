import fs from 'node:fs/promises'
import path from 'node:path'

import { app } from 'electron'

import { application } from '@application'
import { loggerService } from '@logger'
import { RETIRED_BUNDLED_SKILL_FOLDERS } from '@main/ai/skills/builtinSkillRenames'
import { skillService } from '@main/ai/skills/SkillService'

import { toAsarUnpackedPath } from './asar'

const logger = loggerService.withContext('builtinSkills')

/**
 * Copy built-in skills from app resources to the global skills storage
 * directory and register them in the `skills` DB table.
 *
 * Storage:  {userData}/Data/Skills/{folderName}/
 *
 * Per-agent enablement needs no work here: `AgentGlobalSkillService.list()`
 * defaults a builtin skill to enabled for every agent until a user explicitly
 * disables it, so a synced `agent_global_skill` row is enabled everywhere
 * without any `agent_skill` rows.
 *
 * Each installed skill gets a `.version` file recording the app version.
 * Startup sync compares both that version and the full bundled content hash,
 * so changed builtins refresh even within the same development app version.
 */
// TODO: v2-backup
export async function installBuiltinSkills(): Promise<void> {
  const resourceSkillsPath = toAsarUnpackedPath(application.getPath('feature.agents.skills.builtin'))
  const appVersion = app.getVersion()

  try {
    await fs.access(resourceSkillsPath)
  } catch {
    return
  }

  const entries = await fs.readdir(resourceSkillsPath, { withFileTypes: true })
  const dirs = entries.filter((e) => {
    if (!e.isDirectory()) return false
    const sourcePath = path.join(resourceSkillsPath, e.name)
    return sourcePath.startsWith(resourceSkillsPath + path.sep)
  })

  let installed = 0
  // Process sequentially to avoid interleaved delete+insert on the skills
  // table when multiple builtins require a metadata refresh.
  for (const entry of dirs) {
    try {
      const filesUpdated = await skillService.syncBuiltinSkill(
        entry.name,
        path.join(resourceSkillsPath, entry.name),
        appVersion
      )
      if (filesUpdated) installed++
    } catch (error) {
      logger.warn('Failed to sync built-in skill to DB', {
        folderName: entry.name,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  if (installed > 0) {
    logger.info('Built-in skills installed', { installed, version: appVersion })
  }

  await retireRenamedBuiltinSkills()
}

/**
 * Remove builtin rows that a rename left behind.
 *
 * `syncBuiltinSkill` only inserts and refreshes, so a renamed bundle would otherwise leave the old
 * folder in the user's skill library (and in the model's skill list) forever. Removal is limited to
 * app-owned builtin rows under a retired name: a user-authored skill that happens to share the name
 * is left untouched.
 */
async function retireRenamedBuiltinSkills(): Promise<void> {
  for (const folderName of RETIRED_BUNDLED_SKILL_FOLDERS) {
    try {
      const removed = await skillService.uninstallBuiltinSkill(folderName, null)
      if (removed) logger.info('Retired renamed built-in skill', { folderName })
    } catch (error) {
      logger.warn('Failed to retire renamed built-in skill', {
        folderName,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }
}
