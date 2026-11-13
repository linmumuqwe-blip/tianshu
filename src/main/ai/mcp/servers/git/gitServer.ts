import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { McpServer } from '@modelcontextprotocol/server'
import * as z from 'zod'

import { application } from '@application'

const execFileAsync = promisify(execFile)

const MAX_OUTPUT_CHARS = 200_000
const GIT_TIMEOUT_MS = 20_000
const MAX_BUFFER_BYTES = 4 * 1024 * 1024

const cwdSchema = z
  .string()
  .min(1)
  .optional()
  .describe('Absolute path inside a git repository. Defaults to the MCP workspace directory.')

async function resolveRepoDir(cwd?: string): Promise<string> {
  const candidate = cwd?.trim() || application.getPath('feature.mcp.workspace')
  const resolved = path.resolve(candidate)
  const stats = await fs.stat(resolved).catch(() => null)
  if (!stats?.isDirectory()) throw new Error(`Not a directory: ${resolved}`)
  const gitEntry = path.join(resolved, '.git')
  const hasGit = await fs
    .stat(gitEntry)
    .then(() => true)
    .catch(() => false)
  if (!hasGit) throw new Error(`Not a git repository (no .git): ${resolved}`)
  return resolved
}

async function runGit(cwd: string, args: string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', ['-C', cwd, ...args], {
      timeout: GIT_TIMEOUT_MS,
      maxBuffer: MAX_BUFFER_BYTES,
      windowsHide: true
    })
    return stdout.slice(0, MAX_OUTPUT_CHARS)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`git ${args.join(' ')} failed: ${message}`)
  }
}

const gitStatusSchema = z.object({ cwd: cwdSchema })

const gitLogSchema = z.object({
  cwd: cwdSchema,
  limit: z.number().int().min(1).max(100).optional().describe('Number of commits to return (default 20)'),
  path: z.string().optional().describe('Restrict history to this path relative to the repository root')
})

const gitDiffSchema = z.object({
  cwd: cwdSchema,
  staged: z.boolean().optional().describe('Diff the index against HEAD instead of the working tree'),
  path: z.string().optional().describe('Restrict the diff to this path relative to the repository root')
})

const gitShowSchema = z.object({
  cwd: cwdSchema,
  ref: z.string().min(1).describe('Commit, tag or range to show, e.g. HEAD, HEAD~2, v2.2.1-tianshu.2')
})

const gitBranchesSchema = z.object({ cwd: cwdSchema })

const gitCommitSchema = z.object({
  cwd: cwdSchema,
  message: z.string().min(1).describe('Commit message'),
  paths: z
    .array(z.string().min(1))
    .optional()
    .describe('Paths to stage before committing. Omit to commit already-tracked changes with -a.')
})

const gitBranchCreateSchema = z.object({
  cwd: cwdSchema,
  name: z.string().min(1).describe('New branch name'),
  from: z.string().min(1).optional().describe('Start point (branch, tag or commit). Defaults to HEAD.'),
  checkout: z.boolean().optional().describe('Switch to the new branch after creating it (default true)')
})

const textResult = (text: string): CallToolResult => ({
  content: [{ type: 'text', text: text.trim().length > 0 ? text : '(no output)' }]
})

export function createGitServer(): McpServer {
  const server = new McpServer({ name: 'git-server', version: '1.0.0' })

  server.registerTool(
    'git_status',
    {
      description: 'Show the short git status of the repository, including branch and tracking information.',
      inputSchema: gitStatusSchema
    },
    async ({ cwd }) => textResult(await runGit(await resolveRepoDir(cwd), ['status', '--short', '--branch']))
  )

  server.registerTool(
    'git_log',
    {
      description: 'Show recent commits in one-line form, optionally limited to a path.',
      inputSchema: gitLogSchema
    },
    async ({ cwd, limit, path: targetPath }) => {
      const repo = await resolveRepoDir(cwd)
      const args = ['log', `--max-count=${limit ?? 20}`, '--oneline', '--decorate']
      if (targetPath) args.push('--', targetPath)
      return textResult(await runGit(repo, args))
    }
  )

  server.registerTool(
    'git_diff',
    {
      description: 'Show the pending diff. Use staged:true for the index, or pass a path to narrow it.',
      inputSchema: gitDiffSchema
    },
    async ({ cwd, staged, path: targetPath }) => {
      const repo = await resolveRepoDir(cwd)
      const args = ['diff', '--no-color']
      if (staged) args.push('--staged')
      if (targetPath) args.push('--', targetPath)
      return textResult(await runGit(repo, args))
    }
  )

  server.registerTool(
    'git_show',
    {
      description: 'Show a commit (or tag/branch) with its stat summary.',
      inputSchema: gitShowSchema
    },
    async ({ cwd, ref }) => {
      const repo = await resolveRepoDir(cwd)
      return textResult(await runGit(repo, ['--no-pager', 'show', '--stat', '--no-color', ref]))
    }
  )

  server.registerTool(
    'git_branches',
    {
      description: 'List local branches with their upstream tracking and last commit.',
      inputSchema: gitBranchesSchema
    },
    async ({ cwd }) => textResult(await runGit(await resolveRepoDir(cwd), ['branch', '--list', '-vv', '--no-color']))
  )

  server.registerTool(
    'git_commit',
    {
      description:
        'Stage the given paths (or all tracked changes with -a) and commit them. This writes to the repository and requires approval.',
      inputSchema: gitCommitSchema
    },
    async ({ cwd, message, paths }) => {
      const repo = await resolveRepoDir(cwd)
      if (paths && paths.length > 0) await runGit(repo, ['add', '--', ...paths])
      const output = await runGit(repo, ['commit', '-m', message, ...(paths && paths.length > 0 ? [] : ['-a'])])
      const head = await runGit(repo, ['log', '-1', '--oneline'])
      return textResult(`${output}${head}`.trim())
    }
  )

  server.registerTool(
    'git_branch_create',
    {
      description:
        'Create a new branch, optionally starting from another ref and switching to it. This writes to the repository and requires approval.',
      inputSchema: gitBranchCreateSchema
    },
    async ({ cwd, name, from, checkout }) => {
      const repo = await resolveRepoDir(cwd)
      const switchTo = checkout ?? true
      const args = switchTo
        ? ['switch', '--create', name, ...(from ? [from] : [])]
        : ['branch', name, ...(from ? [from] : [])]
      await runGit(repo, args)
      return textResult(await runGit(repo, ['branch', '--list', '--no-color', name]))
    }
  )

  return server
}
