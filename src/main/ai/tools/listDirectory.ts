import { lstat, readdir } from 'node:fs/promises'
import path from 'node:path'

import * as z from 'zod'

import { validatePath } from '@main/ai/mcp/servers/filesystem'

export const LIST_DIRECTORY_TOOL_NAME = 'list_directory'
export const LIST_DIRECTORY_DESCRIPTION =
  'List one directory inside the current session workspace: subdirectories first, then files, each sorted by name. ' +
  'Pass "." (or omit the path) for the workspace root and set recursive for a bounded tree walk. ' +
  'Read-only and workspace-scoped: use it to find out what exists before reading, moving, or downloading anything.'

export const listDirectoryInputSchema = z.object({
  path: z
    .string()
    .trim()
    .max(4096)
    .optional()
    .describe('Workspace-relative directory to list. Omit or pass "." for the workspace root.'),
  recursive: z
    .boolean()
    .optional()
    .describe('Also list nested directories, three levels deep at most. Defaults to false.')
})

export type ListDirectoryInput = z.infer<typeof listDirectoryInputSchema>

export interface DirectoryEntry {
  /** Path relative to the listed directory, always with forward slashes. */
  path: string
  type: 'file' | 'directory'
  size?: number
  modified?: string
}

export interface DirectoryListing {
  root: string
  entries: DirectoryEntry[]
  /** True when the walk stopped at the entry cap; the listing is then incomplete. */
  truncated: boolean
}

/** One call never returns more than this many entries, so a huge tree stays a usable answer. */
const MAX_ENTRIES = 200
const MAX_DEPTH = 3

/**
 * List a workspace directory without following symlinks and without leaving the workspace.
 *
 * Directories are listed before files (that is how a person reads a directory), entries are
 * capped so the model gets a bounded answer, and `truncated` says when the cap was hit instead
 * of pretending the directory ends there.
 */
export async function listWorkspaceDirectory(
  workspacePath: string,
  input: ListDirectoryInput,
  signal: AbortSignal
): Promise<DirectoryListing> {
  signal.throwIfAborted()
  const validated = listDirectoryInputSchema.parse(input ?? {})
  const root = await validatePath(validated.path || '.', workspacePath)
  const rootStats = await lstat(root)
  if (!rootStats.isDirectory()) {
    throw new Error(`Not a directory: ${validated.path || '.'}`)
  }

  const entries: DirectoryEntry[] = []
  let truncated = false

  const walk = async (directory: string, depth: number): Promise<void> => {
    signal.throwIfAborted()
    const names = await readdir(directory, { withFileTypes: true })
    const ordered = names.sort((left, right) => {
      if (left.isDirectory() !== right.isDirectory()) return left.isDirectory() ? -1 : 1
      return left.name.localeCompare(right.name)
    })

    for (const dirent of ordered) {
      if (entries.length >= MAX_ENTRIES) {
        truncated = true
        return
      }
      const absolute = path.join(directory, dirent.name)
      const relative = path.relative(root, absolute).split(path.sep).join('/')
      // Symlinks are reported as files: listing must never wander through one.
      const isDirectory = dirent.isDirectory()
      const entry: DirectoryEntry = { path: relative, type: isDirectory ? 'directory' : 'file' }
      if (!isDirectory) {
        try {
          const stats = await lstat(absolute)
          entry.size = stats.size
          entry.modified = stats.mtime.toISOString()
        } catch {
          // A file that vanished between readdir and lstat is still worth naming.
        }
      }
      entries.push(entry)

      if (isDirectory && validated.recursive && depth < MAX_DEPTH) {
        if (entries.length >= MAX_ENTRIES) {
          truncated = true
          return
        }
        await walk(absolute, depth + 1)
      }
    }
  }

  await walk(root, 1)
  return { root: validated.path || '.', entries, truncated }
}
