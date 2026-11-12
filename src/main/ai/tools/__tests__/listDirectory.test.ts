import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { listWorkspaceDirectory } from '../listDirectory'

describe('listWorkspaceDirectory', () => {
  const tempDirectories: string[] = []
  let workspace: string
  const signal = new AbortController().signal

  async function createTempDirectory(prefix: string): Promise<string> {
    const tempRoot = path.join(process.cwd(), '.context', 'vitest-temp')
    await mkdir(tempRoot, { recursive: true })
    const directory = await mkdtemp(path.join(tempRoot, prefix))
    tempDirectories.push(directory)
    return directory
  }

  beforeEach(async () => {
    workspace = await createTempDirectory('list-directory-')
    await mkdir(path.join(workspace, 'reports', 'nested'), { recursive: true })
    await writeFile(path.join(workspace, 'b.txt'), 'b')
    await writeFile(path.join(workspace, 'a.md'), 'aaa')
    await writeFile(path.join(workspace, 'reports', 'q1.csv'), 'x,y')
  })

  afterEach(async () => {
    await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
  })

  it('lists directories before files, each sorted by name, with sizes for files', async () => {
    const listing = await listWorkspaceDirectory(workspace, {}, signal)

    expect(listing.entries.map((entry) => entry.path)).toEqual(['reports', 'a.md', 'b.txt'])
    expect(listing.entries.map((entry) => entry.type)).toEqual(['directory', 'file', 'file'])
    expect(listing.entries[1].size).toBe(3)
    expect(listing.truncated).toBe(false)
    expect(listing.root).toBe('.')
  })

  it('does not descend unless recursive is set', async () => {
    const listing = await listWorkspaceDirectory(workspace, { path: '.', recursive: false }, signal)

    expect(listing.entries.some((entry) => entry.path === 'reports/q1.csv')).toBe(false)
  })

  it('walks nested directories when asked and reports workspace-relative paths', async () => {
    const listing = await listWorkspaceDirectory(workspace, { path: '.', recursive: true }, signal)

    expect(listing.entries.map((entry) => entry.path)).toEqual([
      'reports',
      'reports/nested',
      'reports/q1.csv',
      'a.md',
      'b.txt'
    ])
  })

  it('rejects a path outside the workspace', async () => {
    await expect(listWorkspaceDirectory(workspace, { path: '../' }, signal)).rejects.toThrow(/outside/i)
  })

  it('reports a file target as not a directory', async () => {
    await expect(listWorkspaceDirectory(workspace, { path: 'a.md' }, signal)).rejects.toThrow(/Not a directory/)
  })

  it('caps the listing and says it was truncated', async () => {
    for (let index = 0; index < 210; index += 1) {
      await writeFile(path.join(workspace, `f-${String(index).padStart(3, '0')}.txt`), 'x')
    }

    const listing = await listWorkspaceDirectory(workspace, {}, signal)

    expect(listing.entries).toHaveLength(200)
    expect(listing.truncated).toBe(true)
  })

  it('stops when the caller aborts', async () => {
    const controller = new AbortController()
    controller.abort()

    await expect(listWorkspaceDirectory(workspace, {}, controller.signal)).rejects.toThrow()
  })
})
