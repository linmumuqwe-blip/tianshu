import path from 'node:path'

import { app, shell } from 'electron'
import * as z from 'zod'

import { loggerService } from '@logger'
import { getPathStatus } from '@main/utils/file'
import { AbsoluteFilePathSchema } from '@shared/types/file'

const logger = loggerService.withContext('OpenPath')

export const OPEN_PATH_TOOL_NAME = 'open_path'
export const OPEN_PATH_DESCRIPTION =
  'Open a local file, folder, or application with the operating system default handler: ' +
  'an .exe starts the program, a directory opens in the file manager, a document opens in its default app. ' +
  'State the exact absolute path to the user first; this action requires user approval and does not run a shell command.'

export const openPathInputSchema = z.object({
  path: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .describe('Absolute local path to a file, folder, or executable. "~" expands to the home directory.')
})

export type OpenPathInput = z.infer<typeof openPathInputSchema>

export interface OpenPathResult {
  opened: string
}

/**
 * Hand one existing local path to the OS.
 *
 * Deliberately not a shell: no arguments, no command line, no environment. The path must already
 * exist, so a typo becomes a clear error instead of a stray window, and the OS decides what
 * "open" means for that file type.
 */
export async function openLocalPath(input: OpenPathInput): Promise<OpenPathResult> {
  const validated = openPathInputSchema.parse(input)
  const expanded = validated.path.startsWith('~')
    ? path.join(app.getPath('home'), validated.path.slice(1))
    : validated.path
  if (!path.isAbsolute(expanded)) {
    throw new Error(`Path must be absolute: ${validated.path}`)
  }

  const absolute = AbsoluteFilePathSchema.parse(path.resolve(expanded))
  const status = await getPathStatus(absolute)
  if (!status.ok) {
    const reason = status.reason === 'missing' ? 'does not exist' : 'is not accessible'
    throw new Error(`Cannot open a path that ${reason}: ${absolute}`)
  }

  const failure = await shell.openPath(absolute)
  if (failure) {
    throw new Error(`The operating system could not open ${absolute}: ${failure}`)
  }

  logger.info('Opened local path', { path: absolute })
  return { opened: absolute }
}
