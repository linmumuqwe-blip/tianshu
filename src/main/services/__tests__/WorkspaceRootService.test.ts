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
    vi.spyOn(app, 'getPath').mockImplementation(((key: string) => {
      if (key === 'userData') return userData
      if (key === 'documents') return documents
      return `/mock/${key}`
    }) as never)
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
    const options = openDialog.mock.calls[0][0] as Electron.OpenDialogOptions
    expect(options.properties).toEqual(['openDirectory', 'createDirectory'])
    expect(options.defaultPath?.endsWith(`天枢工作目录`)).toBe(true)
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
      expect((openDialog.mock.calls[0][0] as Electron.OpenDialogOptions).defaultPath).toBe(writable)
    })

    it('writes nothing when the picker is dismissed', async () => {
      writeWorkspaceRootOverride(writable)
      openDialog.mockResolvedValue({ canceled: true, filePaths: [], bookmarks: [] })

      await expect(new WorkspaceRootService().chooseWorkspaceRoot()).resolves.toBeNull()

      expect(await storedRoot()).toBe(writable)
    })
  })
})
