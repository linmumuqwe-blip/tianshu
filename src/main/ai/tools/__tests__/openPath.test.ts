import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { app, shell } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { openLocalPath } from '../openPath'

describe('openLocalPath', () => {
  const tempDirectories: string[] = []
  let workspace: string

  async function createTempDirectory(prefix: string): Promise<string> {
    const tempRoot = path.join(process.cwd(), '.context', 'vitest-temp')
    await mkdir(tempRoot, { recursive: true })
    const directory = await mkdtemp(path.join(tempRoot, prefix))
    tempDirectories.push(directory)
    return directory
  }

  beforeEach(async () => {
    workspace = await createTempDirectory('open-path-')
    await writeFile(path.join(workspace, 'app.exe'), 'MZ')
    vi.mocked(shell.openPath).mockReset()
    vi.mocked(shell.openPath).mockResolvedValue('')
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
  })

  it('hands an existing absolute path to the OS and reports what it opened', async () => {
    const target = path.join(workspace, 'app.exe')

    const result = await openLocalPath({ path: target })

    expect(result.opened).toBe(target)
    expect(shell.openPath).toHaveBeenCalledExactlyOnceWith(target)
  })

  it('opens a directory as well as a file', async () => {
    const result = await openLocalPath({ path: workspace })

    expect(result.opened).toBe(workspace)
    expect(shell.openPath).toHaveBeenCalledWith(workspace)
  })

  it('rejects a relative path instead of guessing a working directory', async () => {
    await expect(openLocalPath({ path: 'app.exe' })).rejects.toThrow(/absolute/)

    expect(shell.openPath).not.toHaveBeenCalled()
  })

  it('rejects a path that does not exist', async () => {
    await expect(openLocalPath({ path: path.join(workspace, 'missing.exe') })).rejects.toThrow(/does not exist/)

    expect(shell.openPath).not.toHaveBeenCalled()
  })

  it('surfaces the operating system refusal', async () => {
    vi.mocked(shell.openPath).mockResolvedValue('Failed to open path')

    await expect(openLocalPath({ path: path.join(workspace, 'app.exe') })).rejects.toThrow(/Failed to open path/)
  })

  it('expands a leading tilde against the home directory', async () => {
    vi.mocked(app.getPath).mockReturnValue(workspace)

    const result = await openLocalPath({ path: '~/app.exe' })

    expect(result.opened).toBe(path.join(workspace, 'app.exe'))
  })
})
