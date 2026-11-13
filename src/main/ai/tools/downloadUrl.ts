import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'

import * as z from 'zod'

import { loggerService } from '@logger'
import { validatePath } from '@main/ai/mcp/servers/filesystem'
import { isAbortError } from '@main/utils/error'

const logger = loggerService.withContext('DownloadUrl')

export const DOWNLOAD_URL_TOOL_NAME = 'download_url'
export const DOWNLOAD_URL_DESCRIPTION =
  'Download a public http(s) URL into the current session workspace and return the saved path. ' +
  'Streams to disk (never through memory), follows redirects, and refuses to overwrite unless overwrite is true. ' +
  'Use it for installers, archives, images, or any file the user asked you to fetch; it cannot fetch pages behind a login. ' +
  'This action requires user approval.'

/** Hard ceiling per download; larger files must be fetched by the user. */
export const MAX_DOWNLOAD_BYTES = 32 * 1024 * 1024 * 1024
const DOWNLOAD_TIMEOUT_MS = 30 * 60 * 1000
const PROGRESS_LOG_STEP_BYTES = 128 * 1024 * 1024

/** Same workspace-relative contract as save_attachment: no absolute paths, no traversal. */
const workspaceRelativePath = (value: string) =>
  !/^(?:[/\\]|[A-Za-z]:)/.test(value) && !value.split(/[\\/]+/).some((segment) => segment === '..')

export const downloadUrlInputSchema = z.object({
  url: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .refine((value) => /^https?:\/\//i.test(value), 'URL must start with http:// or https://')
    .describe('Absolute http(s) URL of the file to download.'),
  path: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .refine(workspaceRelativePath, 'Destination must be workspace-relative and must not traverse outside it')
    .optional()
    .describe(
      'Workspace-relative destination file path, for example "downloads/ubuntu.iso". ' +
        'Defaults to "downloads/<file name from the URL or response>".'
    ),
  overwrite: z.boolean().optional().describe('Replace an existing file at the destination. Defaults to false.')
})

export type DownloadUrlInput = z.infer<typeof downloadUrlInputSchema>

export interface DownloadUrlResult {
  /** Workspace-relative path of the saved file. */
  path: string
  bytes: number
  contentType?: string
  durationMs: number
}

function sanitizeFileName(candidate: string): string {
  const base = path.basename(candidate.split('?')[0].split('#')[0])
  const cleaned = base
    // oxlint-disable-next-line no-control-regex -- control characters are exactly what a filename must not carry
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, '-')
    .replace(/[. ]+$/, '')
    .trim()
  return cleaned.slice(0, 180) || 'download'
}

/** Prefer the server's Content-Disposition name, then the URL path, then a generic name. */
function resolveFileName(response: Response, url: string): string {
  const disposition = response.headers.get('content-disposition') ?? ''
  const encoded = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(disposition)?.[1]
  const quoted = /filename="?([^";]+)"?/i.exec(disposition)?.[1]
  for (const candidate of [encoded, quoted]) {
    if (!candidate) continue
    try {
      return sanitizeFileName(decodeURIComponent(candidate))
    } catch {
      return sanitizeFileName(candidate)
    }
  }
  const fromUrl = sanitizeFileName(new URL(url).pathname)
  return fromUrl === 'download' ? 'download' : fromUrl
}

/**
 * Download `url` into the workspace.
 *
 * The bytes go to a sibling temp file first and are renamed into place only on success, so an
 * interrupted download never leaves a truncated file that looks complete. Content-Length is
 * checked before the first byte and the running total is checked during the stream, so the
 * byte ceiling holds even for a server that lies about the size.
 */
export async function downloadUrlToWorkspace(
  workspacePath: string,
  input: DownloadUrlInput,
  signal: AbortSignal
): Promise<DownloadUrlResult> {
  signal.throwIfAborted()
  const validated = downloadUrlInputSchema.parse(input)
  const workspaceRoot = await validatePath('.', workspacePath)
  const startedAt = Date.now()

  const timeoutSignal = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
  const composedSignal = AbortSignal.any([signal, timeoutSignal])

  const response = await fetch(validated.url, {
    redirect: 'follow',
    signal: composedSignal,
    headers: { accept: '*/*' }
  })
  if (!response.ok) {
    throw new Error(`Download failed: HTTP ${response.status} ${response.statusText} for ${validated.url}`)
  }
  if (!response.body) {
    throw new Error(`Download failed: the response has no body (${validated.url})`)
  }

  const declaredLength = Number(response.headers.get('content-length') ?? Number.NaN)
  if (Number.isFinite(declaredLength) && declaredLength > MAX_DOWNLOAD_BYTES) {
    throw new Error(
      `Download refused: ${declaredLength} bytes exceeds the ${MAX_DOWNLOAD_BYTES}-byte limit; ask the user to download it`
    )
  }

  const targetPath = await validatePath(
    validated.path ?? path.posix.join('downloads', resolveFileName(response, validated.url)),
    workspaceRoot
  )
  await mkdir(path.dirname(targetPath), { recursive: true })

  if (!validated.overwrite) {
    const existing = await stat(targetPath).catch(() => null)
    if (existing) throw new Error(`Destination already exists: ${path.basename(targetPath)}`)
  }

  const tempPath = `${targetPath}.${randomUUID()}.part`
  let bytes = 0
  let nextLogAt = PROGRESS_LOG_STEP_BYTES

  try {
    const source = Readable.fromWeb(response.body as unknown as NodeReadableStream)
    source.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > MAX_DOWNLOAD_BYTES) {
        source.destroy(new Error(`Download refused: exceeded the ${MAX_DOWNLOAD_BYTES}-byte limit`))
        return
      }
      if (bytes >= nextLogAt) {
        nextLogAt += PROGRESS_LOG_STEP_BYTES
        logger.info('Download progress', { url: validated.url, bytes })
      }
    })
    await pipeline(source, createWriteStream(tempPath), { signal: composedSignal })
    // `on('data')` above already counted the bytes; trust the file size as the final authority.
    const written = await stat(tempPath)
    bytes = written.size
    await rename(tempPath, targetPath)
    const contentType = response.headers.get('content-type') ?? undefined
    logger.info('Downloaded file', { url: validated.url, bytes, path: targetPath })
    return {
      path: path.relative(workspaceRoot, targetPath).split(path.sep).join('/'),
      bytes,
      contentType,
      durationMs: Date.now() - startedAt
    }
  } catch (error) {
    await unlink(tempPath).catch(() => undefined)
    if (isAbortError(error) && timeoutSignal.aborted) {
      throw new Error(`Download timed out after ${DOWNLOAD_TIMEOUT_MS / 60000} minutes`)
    }
    throw error
  }
}
