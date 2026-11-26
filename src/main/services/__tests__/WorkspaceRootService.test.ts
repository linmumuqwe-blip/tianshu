import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { app, dialog } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { application } from '@application'
import { writeWorkspaceRootOverride } from '@main/ai/agents/workspaceRoot'
import { BaseService } from '@main/core/lifecycle'

import { WorkspaceRootService } from '../WorkspaceRootService'

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory()
})

// The service asks the platform module whether this is a portable build; a hoisted flag lets
// one test answer yes without replacing the real module for every other test.
const platformState = vi.hoisted(() => ({ isPortable: false }))
vi.mock('@main/core/platform', async () => {
  const actual = await vi.importActual<typeof import('@main/core/platform')>('@main/core/platform')
  return {
    ...actual,
    get isPortable() {
      return platformState.isPortable
    }
  }
})

const openDialog = vi.mocked(dialog.showOpenDialog)

describe('WorkspaceRootService', () => {
  let userData: string
  let documents: string
  let writable: string
  const originalProfileRoot = process.env.CS_DEV_PROFILE_ROOT

  beforeEach(async () => {
    BaseService.resetInstances()
    userData = await mkdtemp(path.join(os.tmpdir(), 'workspace-root-service-'))
    documents = path.join(userData, 'Documents')
    writable = path.join(userData, 'picked')
    vi.spyOn(app, 'getPath').mockImplementation((key: string) => {
      if (key === 'userData') return userData
      if (key === 'documents') return documents
      return `/mock/${key}`
    })
    vi.spyOn(application, 'getPath').mockReturnValue(path.join(userData, 'app-default'))
    delete process.env.CS_DEV_PROFILE_ROOT
    openDialog.mockReset()
  })

  afterEach(async () => {
    if (originalProfileRoot === undefined) delete process.env.CS_DEV_PROFILE_ROOT
    else process.env.CS_DEV_PROFILE_ROOT = originalProfileRoot
    vi.restoreAllMocks()
    await rm(userData, { recursive: true, force: true })
  })

  const storedRoot = async () =>
    JSON.parse(await readFile(path.join(userData, 'workspace-root.json'), 'utf8')).root as string

  it('stores the picked directory and creates it', async () => {
    openDialog.mockResolvedValue({ canceled: false, filePaths: [writable], bookmarks: [] })

    await new WorkspaceRootService().ensureConfigured()

    expect(await storedRoot()).toBe(writable)
    expect(openDialog).toHaveBeenCalledTimes(1)
    // The suggestion is the app folder under a candidate drive when the host has
    // one, else under Documents — the exact base is covered in workspaceRoot.test.
    const options = openDialog.mock.calls[0][0]
    expect(options.properties).toEqual(['openDirectory', 'createDirectory'])
    // Which base the suggestion comes from depends on the drives the host has (the app folder
    // on a candidate drive, else Documents — covered in workspaceRoot.test), so assert only
    // the invariant that holds on every host.
    expect(path.isAbsolute(options.defaultPath ?? '')).toBe(true)
  })

  it('falls back to the app default when the picker is dismissed', async () => {
    openDialog.mockResolvedValue({ canceled: true, filePaths: [], bookmarks: [] })

    await new WorkspaceRootService().ensureConfigured()

    // Written rather than left absent: an unanswered first launch must not ask
    // again on every subsequent start.
    expect(await storedRoot()).toBe(path.join(userData, 'app-default'))
  })

  it('does not ask again once a root is stored', async () => {
    writeWorkspaceRootOverride(writable)

    await new WorkspaceRootService().ensureConfigured()

    expect(openDialog).not.toHaveBeenCalled()
    expect(await storedRoot()).toBe(writable)
  })

  it('skips the picker for an isolated dev profile', async () => {
    process.env.CS_DEV_PROFILE_ROOT = userData

    await new WorkspaceRootService().ensureConfigured()

    expect(openDialog).not.toHaveBeenCalled()
    await expect(readFile(path.join(userData, 'workspace-root.json'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT'
    })
  })

  describe('installation that answers the question itself', () => {
    /**
     * The decision is a pure function of two paths plus the platform, so it is exercised
     * directly: writing a root for real would create folders on whichever drive the
     * installation happens to be on.
     */
    class Exposed extends WorkspaceRootService {
      plan(): string | null {
        return this.installWorkspaceRoot()
      }
    }

    function stubInstallPaths(exePath: string, userDataPath: string) {
      vi.spyOn(app, 'getPath').mockImplementation((key: string) => {
        if (key === 'exe') return exePath
        if (key === 'userData') return userDataPath
        if (key === 'documents') return documents
        return '/mock/' + key
      })
    }

    afterEach(() => {
      platformState.isPortable = false
    })

    it('names <drive>:\\TianshuData when the profile lives inside the installation', () => {
      stubInstallPaths(path.join('D:\\', 'Tianshu', 'Tianshu.exe'), path.join('D:\\', 'Tianshu', 'data'))

      // The session folders hang off Data/Agents/system inside it: the relocation code only
      // recognises a root with that shape, so the visible folder alone is not enough.
      expect(new Exposed().plan()).toBe(path.join('D:\\', 'TianshuData', 'Data', 'Agents', 'system'))
    })

    it('declines when the profile lives somewhere else', () => {
      // A %APPDATA% profile or a relocated data directory: the app has no evidence about
      // where session files belong, so the question is still worth asking.
      stubInstallPaths(
        path.join('D:\\', 'Tianshu', 'Tianshu.exe'),
        path.join('C:\\', 'Users', 'u', 'AppData', 'Roaming', 'tianshu')
      )

      expect(new Exposed().plan()).toBeNull()
    })

    it('declines for an installation on the system drive', () => {
      const systemDrive = (process.env.SystemDrive ?? 'C:') + '\\'
      stubInstallPaths(path.join(systemDrive, 'Tianshu', 'Tianshu.exe'), path.join(systemDrive, 'Tianshu', 'data'))

      // The session tree would still land on C:, so nothing has been answered.
      expect(new Exposed().plan()).toBeNull()
    })

    it('declines for a portable build, which keeps everything in its own folder', () => {
      platformState.isPortable = true
      stubInstallPaths(path.join('D:\\', 'Tianshu', 'Tianshu.exe'), path.join('D:\\', 'Tianshu', 'data'))

      expect(new Exposed().plan()).toBeNull()
    })
  })

  describe('choosing a root again from settings', () => {
    it('reports the root in use before any change', () => {
      writeWorkspaceRootOverride(writable)

      expect(new WorkspaceRootService().currentRoot()).toBe(writable)
    })

    it('stores a new directory and returns it', async () => {
      writeWorkspaceRootOverride(writable)
      const next = path.join(userData, 'next-root')
      openDialog.mockResolvedValue({ canceled: false, filePaths: [next], bookmarks: [] })

      await expect(new WorkspaceRootService().chooseWorkspaceRoot()).resolves.toBe(next)

      expect(await storedRoot()).toBe(next)
      // The dialog opens at the current root, not at the first-launch suggestion.
      expect(openDialog.mock.calls[0][0].defaultPath).toBe(writable)
    })

    it('writes nothing when the picker is dismissed', async () => {
      writeWorkspaceRootOverride(writable)
      openDialog.mockResolvedValue({ canceled: true, filePaths: [], bookmarks: [] })

      await expect(new WorkspaceRootService().chooseWorkspaceRoot()).resolves.toBeNull()

      expect(await storedRoot()).toBe(writable)
    })
  })
})
