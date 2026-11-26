import { statSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { app } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { application } from '@application'

import {
  asWorkspaceRoot,
  CANDIDATE_WORKSPACE_DRIVES,
  firstAvailableWorkspaceDrive,
  getSystemWorkspacesRoot,
  INSTALL_WORKSPACE_DIR_NAME,
  readWorkspaceRootOverride,
  suggestedWorkspaceDirectory,
  WORKSPACE_ROOT_DIR_NAME,
  workspaceRootBesideInstall,
  workspaceRootFilePath,
  writeWorkspaceRootOverride
} from '../workspaceRoot'

/** `D:\` style candidates are only strings here — the tests never touch a drive. */
const D_DRIVE = `D:${path.sep}`
const E_DRIVE = `E:${path.sep}`
const F_DRIVE = `F:${path.sep}`

/** Layout every system workspace root has to end with (see workspaceRootBesideInstall). */
const SYSTEM_WORKSPACES_LAYOUT = path.join('Data', 'Agents', 'system')

describe('workspace root override', () => {
  let userData: string
  let root: string

  beforeEach(async () => {
    userData = await mkdtemp(path.join(os.tmpdir(), 'workspace-root-'))
    root = path.join(userData, 'tianshu-workspaces')
    vi.spyOn(app, 'getPath').mockImplementation((key: string) => {
      if (key === 'userData') return userData
      return `/mock/${key}`
    })
    vi.spyOn(application, 'getPath').mockReturnValue('/mock/default-system-workspaces')
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await rm(userData, { recursive: true, force: true })
  })

  it('reports no override until one is written', () => {
    expect(workspaceRootFilePath()).toBe(path.join(userData, 'workspace-root.json'))
    expect(readWorkspaceRootOverride()).toBeNull()
  })

  it('stores the chosen root, creates it, and serves it to every consumer', async () => {
    writeWorkspaceRootOverride(root)

    expect(readWorkspaceRootOverride()).toBe(root)
    expect(getSystemWorkspacesRoot()).toBe(root)
    expect(JSON.parse(await readFile(workspaceRootFilePath(), 'utf8'))).toEqual({ root })
    expect(statSync(root).isDirectory()).toBe(true)
  })

  it('rejects a relative path instead of storing it', () => {
    expect(() => writeWorkspaceRootOverride('relative/dir')).toThrow(/absolute/)
    expect(readWorkspaceRootOverride()).toBeNull()
  })

  it('falls back to the registry default when the file is unreadable or malformed', async () => {
    const file = workspaceRootFilePath()
    await writeFile(file, '{not json')
    expect(readWorkspaceRootOverride()).toBeNull()
    expect(getSystemWorkspacesRoot()).toBe('/mock/default-system-workspaces')

    await writeFile(file, JSON.stringify({ root: 'relative/path' }))
    expect(readWorkspaceRootOverride()).toBeNull()

    await writeFile(file, JSON.stringify({ root: '   ' }))
    expect(readWorkspaceRootOverride()).toBeNull()
  })

  it('tolerates a UTF-8 BOM that editors and Windows tooling prepend', async () => {
    // The file is meant to be hand-editable; `JSON.parse` rejects a BOM, which would
    // silently drop the user's choice back to the registry default.
    await writeFile(workspaceRootFilePath(), `\uFEFF${JSON.stringify({ root: '/tmp/chosen' })}`)

    expect(readWorkspaceRootOverride()).toBe('/tmp/chosen')
  })
})

describe('firstAvailableWorkspaceDrive', () => {
  it('offers the candidate drives in order', () => {
    const existing = new Set([D_DRIVE, E_DRIVE, F_DRIVE])
    expect(firstAvailableWorkspaceDrive(CANDIDATE_WORKSPACE_DRIVES, (t) => existing.has(t), 'C:')).toBe(D_DRIVE)
  })

  it('skips drives that do not exist', () => {
    const existing = new Set([F_DRIVE])
    expect(firstAvailableWorkspaceDrive(CANDIDATE_WORKSPACE_DRIVES, (t) => existing.has(t), 'C:')).toBe(F_DRIVE)
  })

  it('never offers the system drive', () => {
    const existing = new Set([D_DRIVE, E_DRIVE])
    expect(firstAvailableWorkspaceDrive(CANDIDATE_WORKSPACE_DRIVES, (t) => existing.has(t), 'D:\\')).toBe(E_DRIVE)
  })

  it('reports none when no candidate exists', () => {
    expect(firstAvailableWorkspaceDrive(CANDIDATE_WORKSPACE_DRIVES, () => false, 'C:')).toBeUndefined()
  })
})

describe('suggestedWorkspaceDirectory', () => {
  const documents = path.join(path.sep, 'Users', 'me', 'Documents')

  it('prefers the app folder when the base already has one', () => {
    const named = path.join(D_DRIVE, WORKSPACE_ROOT_DIR_NAME)
    const existing = new Set([named])
    expect(suggestedWorkspaceDirectory(D_DRIVE, documents, (t) => existing.has(t))).toBe(named)
  })

  it('opens at the drive root when the app folder is not there yet', () => {
    expect(suggestedWorkspaceDirectory(D_DRIVE, documents, (t) => t === D_DRIVE)).toBe(D_DRIVE)
  })

  it('falls back to Documents when no candidate drive exists', () => {
    const named = path.join(documents, WORKSPACE_ROOT_DIR_NAME)
    expect(suggestedWorkspaceDirectory(undefined, documents, (t) => t === named)).toBe(named)
    expect(suggestedWorkspaceDirectory(undefined, documents, (t) => t === documents)).toBe(documents)
    // Documents itself may be missing (unusual but not our call to create it).
    expect(suggestedWorkspaceDirectory(undefined, documents, () => false)).toBe(documents)
  })
})

describe('workspaceRootBesideInstall', () => {
  const itWin = it.runIf(process.platform === 'win32')

  itWin('names the installer folder on the installation drive', () => {
    // The sessions live one level of the app layout deeper than the visible folder, because
    // the relocation code only recognises a root that ends with Data/Agents/system.
    expect(workspaceRootBesideInstall(path.join(D_DRIVE, 'Tianshu', 'data'))).toBe(
      path.join(D_DRIVE, INSTALL_WORKSPACE_DIR_NAME, SYSTEM_WORKSPACES_LAYOUT)
    )
    // It follows the data directory rather than the system drive, so an app installed on
    // E: never sends session files back to C:.
    expect(workspaceRootBesideInstall(path.join(E_DRIVE, 'Apps', 'Tianshu', 'data'))).toBe(
      path.join(E_DRIVE, INSTALL_WORKSPACE_DIR_NAME, SYSTEM_WORKSPACES_LAYOUT)
    )
  })

  it('declines a path that has no drive root to place the folder on', () => {
    expect(workspaceRootBesideInstall('/usr/lib/tianshu/data')).toBeNull()
    expect(workspaceRootBesideInstall('relative/data')).toBeNull()
  })
})

describe('asWorkspaceRoot', () => {
  const filesystemRoot = path.parse(path.resolve(path.sep)).root

  it('keeps a normal directory as the root', () => {
    const picked = path.join(filesystemRoot, 'work')
    expect(asWorkspaceRoot(picked)).toBe(picked)
  })

  it('nests the app folder when a filesystem root is picked', () => {
    expect(asWorkspaceRoot(filesystemRoot)).toBe(path.join(filesystemRoot, WORKSPACE_ROOT_DIR_NAME))
  })
})
