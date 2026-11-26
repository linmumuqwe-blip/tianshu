import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { app } from 'electron'

import { application } from '@application'

/**
 * Where agent system workspaces live.
 *
 * `feature.agents.system_workspaces` is resolved by the path registry long before
 * preferences load, so the user-chosen root is kept in a small file next to the
 * app data instead: readable synchronously at path-resolution time, and inert
 * (falls back to the registry) whenever it is absent.
 */
const WORKSPACE_ROOT_FILE = 'workspace-root.json'
const WORKSPACE_ROOT_TMP_FILE = 'workspace-root.json.tmp'

/**
 * Leaf directory created for the user on first launch — under the first free
 * candidate drive when there is one, else under Documents. Also appended when
 * someone hands us a bare drive root, so per-session directories never land in
 * the drive's own root.
 */
export const WORKSPACE_ROOT_DIR_NAME = '天枢工作目录'

/**
 * Folder the installer creates beside the installation for session files. It is the
 * workspace root of any install that keeps its data inside the app folder: the folder is
 * already on the install drive — the reason the picker exists — and the user should not
 * be asked a question the installation has answered.
 */
export const INSTALL_WORKSPACE_DIR_NAME = 'TianshuData'

/** Drive letters offered as the first-launch default, in preference order. */
export const CANDIDATE_WORKSPACE_DRIVES = ['D', 'E', 'F'] as const

export interface WorkspaceRootOverride {
  root: string
}

export function workspaceRootFilePath(): string {
  return path.join(app.getPath('userData'), WORKSPACE_ROOT_FILE)
}

/** The user-chosen workspace root, or null when unset or unreadable. */
export function readWorkspaceRootOverride(): string | null {
  try {
    const filePath = workspaceRootFilePath()
    if (!existsSync(filePath)) return null
    // Editors and Windows tooling happily prepend a UTF-8 BOM, and `JSON.parse`
    // rejects it. The override is meant to be hand-editable, so tolerate one.
    const text = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '')
    const parsed = JSON.parse(text) as Partial<WorkspaceRootOverride>
    const root = typeof parsed.root === 'string' ? parsed.root.trim() : ''
    if (!root || !path.isAbsolute(root)) return null
    return root
  } catch {
    // A malformed override must never take the app's workspaces down with it.
    return null
  }
}

/** System workspaces root: the user's choice when set, else the app default. */
export function getSystemWorkspacesRoot(): string {
  return readWorkspaceRootOverride() ?? application.getPath('feature.agents.system_workspaces')
}

/**
 * Persist the chosen root and create it.
 *
 * Written tmp-then-rename: a crash mid-write must not leave a half-written file
 * that later reads as "configured" and silently relocates a session tree. The
 * directory is created first, so a root the process cannot create is rejected
 * before it becomes the stored choice.
 */
export function writeWorkspaceRootOverride(root: string): void {
  const trimmed = root.trim()
  if (!trimmed || !path.isAbsolute(trimmed)) {
    throw new Error(`Workspace root must be an absolute path: ${JSON.stringify(root)}`)
  }
  const resolved = path.resolve(trimmed)
  mkdirSync(resolved, { recursive: true })
  const payload: WorkspaceRootOverride = { root: resolved }
  const target = workspaceRootFilePath()
  const temporary = path.join(path.dirname(target), WORKSPACE_ROOT_TMP_FILE)
  writeFileSync(temporary, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  renameSync(temporary, target)
}

/**
 * First candidate drive that exists, skipping the system drive.
 *
 * Windows-oriented (`D` → `E` → `F`), but decided purely by existence so the
 * ordering is testable anywhere: no candidate exists off Windows, and the
 * caller falls back to Documents. `exists` and `systemDrive` are injected.
 */
export function firstAvailableWorkspaceDrive(
  candidates: readonly string[] = CANDIDATE_WORKSPACE_DRIVES,
  exists: (target: string) => boolean = existsSync,
  systemDrive: string | undefined = process.env.SystemDrive
): string | undefined {
  const normalizedSystemDrive = systemDrive
    ?.trim()
    .replace(/[\\/]+$/, '')
    .toUpperCase()
  for (const letter of candidates) {
    const drive = `${letter}:`
    if (normalizedSystemDrive === drive.toUpperCase()) continue
    const root = `${drive}${path.sep}`
    if (exists(root)) return root
  }
  return undefined
}

/**
 * Directory the picker opens at: the candidate drive (or Documents) when it
 * already holds the app's folder, else that base directory itself. A
 * defaultPath that does not exist makes the dialog fall back to an arbitrary
 * location on some platforms.
 */
export function suggestedWorkspaceDirectory(
  driveRoot: string | undefined,
  documents: string,
  exists: (target: string) => boolean = existsSync
): string {
  const base = driveRoot ?? documents
  const named = path.join(base, WORKSPACE_ROOT_DIR_NAME)
  if (exists(named)) return named
  return exists(base) ? base : documents
}

/**
 * Tail every system workspace root must end with.
 *
 * A system workspace is stored at `<root>/<date>/<sessionId>` and the relocation code
 * recognises one by walking up the path to `Data/Agents/system` (see
 * `ai/agentSession/relocateSystemWorkspaces.ts#workspaceLayout`). A root that does not end
 * there makes every stored workspace look unrecognised, so the install-provided root spells
 * the whole chain out instead of pointing at the visible folder.
 */
const SYSTEM_WORKSPACES_SUBPATH = ['Data', 'Agents', 'system'] as const

/**
 * `<drive>:\TianshuData\Data\Agents\system` for an install-contained data directory
 * (`<install dir>\data`), or null when the path has no drive root (POSIX, UNC share).
 *
 * The visible folder stays `<drive>:\TianshuData`; only the per-session directories live
 * in the sub-path below it, which keeps them out of the drive root while matching the layout
 * the relocation code parses.
 *
 * Deliberately derived from the data directory rather than from `app.getPath('exe')`: the
 * data directory is the fact that proves this is an install-contained profile, so the two
 * can never disagree about which drive the workspace belongs on.
 */
export function workspaceRootBesideInstall(dataDir: string): string | null {
  if (!path.isAbsolute(dataDir)) return null
  const driveRoot = path.parse(dataDir).root
  // Windows' parser also reports "/" as the root of a POSIX-style path; only a drive root
  // ("D:\") can carry the workspace folder beside the installation.
  if (!/^[A-Za-z]:[\\/]$/.test(driveRoot)) return null
  return path.join(driveRoot, INSTALL_WORKSPACE_DIR_NAME, ...SYSTEM_WORKSPACES_SUBPATH)
}

/**
 * A picked directory is used as-is, except when it is a filesystem root: nesting
 * the app's own folder there keeps per-session directories out of `D:\`.
 */
export function asWorkspaceRoot(picked: string): string {
  const resolved = path.resolve(picked)
  return path.dirname(resolved) === resolved ? path.join(resolved, WORKSPACE_ROOT_DIR_NAME) : resolved
}
