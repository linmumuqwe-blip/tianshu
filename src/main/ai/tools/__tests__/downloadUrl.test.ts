import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { downloadUrlToWorkspace, MAX_DOWNLOAD_BYTES } from '../downloadUrl'

const signal = new AbortController().signal

function respond(body: string, init: { headers?: Record<string, string>; status?: number } = {}): Response {
  const status = init.status ?? 200
  return new Response(status === 200 ? body : 'not found', {
    status,
    statusText: status === 200 ? 'OK' : 'Not Found',
    headers: init.headers
  })
}

describe('downloadUrlToWorkspace', () => {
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
    workspace = await createTempDirectory('download-url-')
    vi.unstubAllGlobals()
  })

  afterEach(async () => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
  })

  it('streams the response into downloads/ and reports the relative path', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(respond('hello world', { headers: { 'content-type': 'text/plain' } }))
    )

    const result = await downloadUrlToWorkspace(workspace, { url: 'https://example.test/files/note.txt' }, signal)

    expect(result.path).toBe('downloads/note.txt')
    expect(result.bytes).toBe(11)
    expect(result.contentType).toBe('text/plain')
    expect(await readFile(path.join(workspace, 'downloads', 'note.txt'), 'utf8')).toBe('hello world')
    expect(await readdir(path.join(workspace, 'downloads'))).toEqual(['note.txt'])
  })

  it('prefers the Content-Disposition filename and creates parent directories', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        respond('iso', {
          headers: { 'content-disposition': "attachment; filename*=UTF-8''ubuntu-24.04.iso" }
        })
      )
    )

    const result = await downloadUrlToWorkspace(
      workspace,
      { url: 'https://example.test/dl?id=7', path: 'isos/os.iso' },
      signal
    )

    expect(result.path).toBe('isos/os.iso')
    expect(await readFile(path.join(workspace, 'isos', 'os.iso'), 'utf8')).toBe('iso')
  })

  it('uses the Content-Disposition name when no destination is given', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(respond('x', { headers: { 'content-disposition': 'attachment; filename="setup.exe"' } }))
    )

    const result = await downloadUrlToWorkspace(workspace, { url: 'https://example.test/download' }, signal)

    expect(result.path).toBe('downloads/setup.exe')
  })

  it('refuses to overwrite unless asked', async () => {
    await mkdir(path.join(workspace, 'downloads'), { recursive: true })
    await writeFile(path.join(workspace, 'downloads', 'note.txt'), 'old')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond('new')))

    await expect(downloadUrlToWorkspace(workspace, { url: 'https://example.test/note.txt' }, signal)).rejects.toThrow(
      /already exists/
    )

    const replaced = await downloadUrlToWorkspace(
      workspace,
      { url: 'https://example.test/note.txt', overwrite: true },
      signal
    )
    expect(replaced.bytes).toBe(3)
    expect(await readFile(path.join(workspace, 'downloads', 'note.txt'), 'utf8')).toBe('new')
  })

  it('fails on a non-success status without leaving a file behind', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond('', { status: 404 })))

    await expect(
      downloadUrlToWorkspace(workspace, { url: 'https://example.test/missing.bin' }, signal)
    ).rejects.toThrow(/HTTP 404/)

    await expect(readdir(workspace)).resolves.toEqual([])
  })

  it('refuses a declared size above the ceiling before writing anything', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(respond('x', { headers: { 'content-length': String(MAX_DOWNLOAD_BYTES + 1) } }))
    )

    await expect(downloadUrlToWorkspace(workspace, { url: 'https://example.test/huge.bin' }, signal)).rejects.toThrow(
      /exceeds/
    )

    await expect(readdir(workspace)).resolves.toEqual([])
  })

  it('rejects non-http URLs and destinations outside the workspace', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(downloadUrlToWorkspace(workspace, { url: 'file:///etc/passwd' }, signal)).rejects.toThrow(/http/)
    await expect(
      downloadUrlToWorkspace(workspace, { url: 'https://example.test/x', path: '../escape.bin' }, signal)
    ).rejects.toThrow(/workspace-relative/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('removes the partial file when the transfer breaks', async () => {
    const broken = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('partial'))
        controller.error(new Error('connection reset'))
      }
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(broken, { status: 200 })))

    await expect(downloadUrlToWorkspace(workspace, { url: 'https://example.test/big.bin' }, signal)).rejects.toThrow(
      /connection reset/
    )

    expect(await readdir(path.join(workspace, 'downloads'))).toEqual([])
  })
})
