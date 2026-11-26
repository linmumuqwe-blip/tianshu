import fs from 'node:fs'
import path from 'node:path'

import { app } from 'electron'

import { loggerService } from '@logger'
import {
  PARKED_DATA_DIRNAME,
  installDataDir,
  legacyInstallProfileDir,
  parkedInstallDataDir
} from '@main/core/preboot/installDataLayout'
import { DEV_PROFILE_ROOT, resolveDevUserDataPath } from '@main/core/paths/constants'
import { isLinux, isPortable, isWin } from '@main/core/platform'
import { bootConfigService } from '@main/data/bootConfig'

const logger = loggerService.withContext('Preboot')

/**
 * "userData" in this module means Electron's complete OS-level userData
 * directory, including user content, Chromium state, and — on Windows and
 * Linux — application logs. macOS normally keeps logs in ~/Library/Logs;
 * dev profile-root mode keeps them under the configured root on every OS.
 */

export function getNormalizedExecutablePath(): string {
  if (isLinux && process.env.APPIMAGE) {
    return path.join(path.dirname(process.env.APPIMAGE), 'cherry-studio.appimage')
  }
  if (isWin && isPortable) {
    return path.join(process.env.PORTABLE_EXECUTABLE_DIR || '', 'cherry-studio-portable.exe')
  }
  return app.getPath('exe')
}

/** Electron's default userData folder name, i.e. what an earlier version used. */
const LEGACY_USER_DATA_DIRNAME = 'tianshu'

/**
 * Files that mean "this folder is somebody's profile", not an empty shell.
 *
 * Electron creates its default userData directory very early — before this module runs —
 * so `existsSync(legacy)` is always true and cannot tell a real installation from a
 * freshly created empty one. The database and Chromium's Preferences file can.
 */
const LEGACY_PROFILE_MARKERS = [path.join('Data', 'tianshu.sqlite'), 'Preferences'] as const

/** Name of the note written into a parked folder once its profile has been copied out. */
const ADOPTED_MARKER = '.adopted-into.json'

/** The first marker file found in `dir`, or null when the folder holds no profile. */
function profileMarkerOf(dir: string): string | null {
  for (const marker of LEGACY_PROFILE_MARKERS) {
    const candidate = path.join(dir, marker)
    if (fs.existsSync(candidate)) return candidate
  }
  return null
}

function hasProfile(dir: string): boolean {
  return profileMarkerOf(dir) !== null
}

export function canonicalizeUserDataPath(userDataPath: string): string {
  if (!path.isAbsolute(userDataPath)) {
    throw new Error(`userData path must be absolute: ${userDataPath}`)
  }
  return path.normalize(userDataPath)
}

/**
 * Resolve Electron's userData directory before the path registry is frozen.
 * Pending relocation is deliberately not executed here: after the source path
 * is resolved and its single-instance lock is acquired, the
 * `services/userDataRelocation` domain owns validation, copy/switch, commit,
 * progress UI, and relaunch (`runUserDataRelocation()` called from main.ts).
 * The `app.user_data_path` mapping read below is written by that domain's
 * commit step.
 *
 * Electron derives sessionData lazily from userData when no explicit
 * sessionData path was set. Keeping this setPath call before app.whenReady()
 * therefore carries Cookies, Local Storage, IndexedDB, and other Chromium
 * storage to the selected directory as well.
 */
export function resolveUserDataLocation(): void {
  if (!app.isPackaged) {
    const devPath = resolveDevUserDataPath()
    if (DEV_PROFILE_ROOT) fs.mkdirSync(devPath, { recursive: true })
    app.setPath('userData', devPath)
    logger.info(DEV_PROFILE_ROOT ? 'userData set from dev profile root' : 'userData set with dev suffix', { devPath })
    return
  }

  const exe = getNormalizedExecutablePath()
  const resolved = bootConfigService.get('app.user_data_path')?.[exe]
  if (resolved && isUsableDataDir(resolved)) {
    app.setPath('userData', resolved)
    logger.info('userData set from BootConfig', { exe, resolved })
    return
  }

  if (isPortable) {
    const portableDir = process.env.PORTABLE_EXECUTABLE_DIR
    const portablePath = path.join(portableDir || app.getPath('exe'), 'data')
    app.setPath('userData', portablePath)
    logger.info('userData set for portable build', { portablePath })
    return
  }

  // An installation that already has a profile in the legacy per-user directory is
  // deliberately left alone — re-pointing it would look like "all my conversations
  // disappeared", and moving it is the relocation UI's job.
  const legacyDir = path.join(app.getPath('appData'), LEGACY_USER_DATA_DIRNAME)
  if (hasProfile(legacyDir)) return

  const dataDir = installDataDir(exe)
  if (!dataDir) return

  // An update parks the folder beside the installation (the NSIS uninstaller deletes
  // $INSTDIR wholesale). If the move back never ran — an install that was cancelled
  // after the old version was removed — this is what puts the profile back in place.
  recoverParkedDataDir(exe, dataDir)

  // A profile already living inside the installation is the intended final shape: keep it.
  if (isUsableDataDir(dataDir)) {
    adoptInstallDataDir(dataDir, 'existing')
    return
  }

  // Upgrades from the interim layout, which kept the profile at `<drive>:\TianshuData`.
  // Keep reading that folder rather than switching to an empty one; re-homing it is the
  // relocation UI's job, and it cannot be the workspace root while it holds the database.
  const interimDir = legacyInstallProfileDir(exe)
  if (interimDir && hasProfile(interimDir)) {
    app.setPath('userData', interimDir)
    logger.warn('legacy install-drive profile kept; relocate it to finish the migration', {
      interimDir
    })
    return
  }

  // Fresh installation: the data folder belongs inside the app folder. Creating it here
  // means the first launch already has a writable home.
  try {
    fs.mkdirSync(dataDir, { recursive: true })
    // An earlier installation on another drive may have parked its profile beside itself
    // before it was removed. Adopting it is what stops a reinstall elsewhere from starting
    // on an empty profile, which reads as 'all my providers and chats disappeared'.
    if (adoptOrphanParkedProfile(exe, dataDir)) {
      adoptInstallDataDir(dataDir, 'adopted')
      return
    }
    adoptInstallDataDir(dataDir, 'created')
  } catch (error) {
    // A per-user install on a protected drive cannot create the folder; the default
    // Electron location is still perfectly usable, so this is a warning, not a failure.
    logger.warn('install-directory data folder unusable, falling back to the default', {
      dataDir,
      error
    })
    // The default per-user directory is the profile home now, so an orphaned parked
    // profile belongs there just as well as inside the installation.
    if (adoptOrphanParkedProfile(exe, legacyDir)) {
      app.setPath('userData', legacyDir)
      logger.info('userData adopted into the default location', { legacyDir })
    }
  }
}

function recoverParkedDataDir(exe: string, dataDir: string): void {
  if (isUsableDataDir(dataDir)) return
  const parked = parkedInstallDataDir(exe)
  if (!parked || !isUsableDataDir(parked)) return
  try {
    fs.renameSync(parked, dataDir)
    logger.warn('recovered the data folder parked by an interrupted installer run', { parked, dataDir })
  } catch (error) {
    logger.error('parked data folder could not be moved back; it is left untouched', error as Error)
  }
}


/**
 * Parked profiles left behind by the uninstaller of *any* earlier installation.
 *
 * The uninstaller renames the data folder to a sibling 'Tianshu-DataKeep' folder before
 * removing the app folder, which ties the folder to the old install location. Reinstalling
 * somewhere else (another drive, or a per-machine folder that cannot host data) would
 * otherwise never look at it.
 */
function orphanParkedDataDirs(exe: string): string[] {
  const found = new Set<string>()
  const sibling = parkedInstallDataDir(exe)
  if (sibling) found.add(sibling)
  for (let code = 'A'.charCodeAt(0); code <= 'Z'.charCodeAt(0); code++) {
    const drive = String.fromCharCode(code) + ':' + path.sep
    // A letter with no drive answers false immediately; this stays cheap on every launch.
    if (!fs.existsSync(drive)) continue
    found.add(path.join(drive, PARKED_DATA_DIRNAME))
  }
  return [...found]
}

/** Last write time of a parked profile's database, 0 when it has none. */
function parkedProfileAge(dir: string): number {
  try {
    return fs.statSync(path.join(dir, 'Data', 'tianshu.sqlite')).mtimeMs
  } catch {
    return 0
  }
}

/**
 * Copy the newest orphaned parked profile into the target when the target has no profile yet.
 *
 * Copy rather than rename: the source may sit on another volume, and a failed copy has to
 * leave the parked folder exactly as it was. A note is written into the source afterwards so
 * a later launch does not adopt the same folder twice.
 */
function adoptOrphanParkedProfile(exe: string, target: string): boolean {
  if (hasProfile(target)) return false
  const candidates = orphanParkedDataDirs(exe).filter(
    (dir) => hasProfile(dir) && !fs.existsSync(path.join(dir, ADOPTED_MARKER))
  )
  if (!candidates.length) return false
  candidates.sort((left, right) => parkedProfileAge(right) - parkedProfileAge(left))
  const source = candidates[0]
  try {
    fs.cpSync(source, target, { recursive: true, force: true, errorOnExist: false })
    if (!hasProfile(target)) throw new Error('adopted profile has no database')
  } catch (error) {
    logger.error('parked profile found but could not be adopted; it is left untouched', {
      source,
      target,
      error
    })
    return false
  }
  try {
    fs.writeFileSync(
      path.join(source, ADOPTED_MARKER),
      JSON.stringify({ target, adoptedAt: new Date().toISOString() }, null, 2) + '\n',
      'utf8'
    )
  } catch {
    // A read-only parked folder still gives us its data; only the note is lost.
  }
  logger.warn('adopted the profile an earlier installation parked before it was removed', {
    source,
    target
  })
  return true
}

/** Point Electron at the folder and record how it came to exist. */
function adoptInstallDataDir(dir: string, source: 'existing' | 'created' | 'adopted'): void {
  app.setPath('userData', dir)
  logger.info('userData set inside the installation', { dataDir: dir, source })
}

/**
 * A usable data directory must be readable, writable, and searchable. This is
 * shared with v1-to-v2 migration path selection so both startup paths enforce
 * the same filesystem bar.
 */
export function isUsableDataDir(value: string): boolean {
  try {
    if (!fs.statSync(value).isDirectory()) return false
    fs.accessSync(value, fs.constants.R_OK | fs.constants.W_OK | fs.constants.X_OK)
    return true
  } catch {
    return false
  }
}
