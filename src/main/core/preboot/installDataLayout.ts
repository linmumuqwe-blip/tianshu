import path from 'node:path'

/**
 * Where an installation keeps its own data, relative to the app folder.
 *
 * Kept in this dependency-free module because two very different callers need the rule:
 * the preboot resolver (which sets Electron's userData before anything else runs) and the
 * workspace-root picker (which must recognise "this profile lives inside the installation"
 * without dragging the preboot module's boot-config read into its import graph).
 */

/**
 * Directory name, inside the installation, that holds the app's own data: the database,
 * Chromium state and (on Windows) logs. It sits in the app folder rather than on the drive
 * root so the only folder the user sees beside the installation is the workspace.
 */
export const INSTALL_DATA_DIRNAME = 'data'

/**
 * Where the installer parks that folder while it replaces the application files.
 *
 * The electron-builder NSIS uninstaller removes `$INSTDIR` recursively on every update, so
 * the data folder cannot simply stay in place. Parking it beside the installation (same
 * volume, therefore a rename) is what the installer does before the old version is removed;
 * this module recovers it if a run was interrupted before the folder could be moved back.
 */
export const PARKED_DATA_DIRNAME = 'Tianshu-DataKeep'

/**
 * Interim builds kept the profile at `<drive>:\TianshuData`. An upgrade must keep reading
 * it — switching to a fresh folder would hide every stored session — while new installs
 * never create it as a data directory: that folder is the workspace root now.
 */
export const LEGACY_INSTALL_PROFILE_DIRNAME = 'TianshuData'

function windowsDriveRoot(target: string): string | null {
  if (!path.isAbsolute(target)) return null
  const root = path.parse(target).root
  // Windows' parser also calls a POSIX-style path absolute and reports "/" as its root;
  // only a drive root ("D:\") is an installation drive this rule can place a folder on.
  return /^[A-Za-z]:[\\/]$/.test(root) ? root : null
}

/**
 * `<install dir>\data` for an executable on a Windows drive, or null when the path has no
 * usable drive root (POSIX, a UNC share, a bare filename).
 *
 * Windows-only by construction: on Linux the executable lives in a read-only system prefix
 * and the Electron default stays the right answer.
 */
export function installDataDir(exePath: string): string | null {
  if (!windowsDriveRoot(exePath)) return null
  return path.join(path.dirname(exePath), INSTALL_DATA_DIRNAME)
}

/** `<install dir>\..\Tianshu-DataKeep`, the folder the installer parks data in. */
export function parkedInstallDataDir(exePath: string): string | null {
  if (!windowsDriveRoot(exePath)) return null
  return path.join(path.dirname(path.dirname(exePath)), PARKED_DATA_DIRNAME)
}

/** `<drive>:\TianshuData`, where the interim build kept the profile. */
export function legacyInstallProfileDir(exePath: string): string | null {
  const root = windowsDriveRoot(exePath)
  return root ? path.join(root, LEGACY_INSTALL_PROFILE_DIRNAME) : null
}
