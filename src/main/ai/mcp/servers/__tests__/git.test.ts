import { execFileSync } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { createGitServer } from '../git/gitServer'
import { callBuiltinTool, toolText } from './builtinMcpClient'

const tempDirs: string[] = []

async function createRepo() {
  const root = path.join(process.cwd(), '.context', 'vitest-temp')
  await fs.mkdir(root, { recursive: true })
  const repo = await fs.mkdtemp(path.join(root, 'git-mcp-'))
  tempDirs.push(repo)
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', repo, ...args], {
      encoding: 'utf8',
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Tianshu Test',
        GIT_AUTHOR_EMAIL: 'test@tianshu.local',
        GIT_COMMITTER_NAME: 'Tianshu Test',
        GIT_COMMITTER_EMAIL: 'test@tianshu.local'
      }
    })
  git('init', '--quiet')
  git('config', 'user.email', 'test@tianshu.local')
  git('config', 'user.name', 'Tianshu Test')
  await fs.writeFile(path.join(repo, 'README.md'), '# tianshu\n')
  git('add', '.')
  git('commit', '--quiet', '-m', 'initial commit')
  return repo
}

async function callTool(name: string, args: Record<string, unknown>) {
  const result = await callBuiltinTool(createGitServer, name, args)
  if (result.isError) throw new Error(toolText(result))
  return toolText(result)
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })))
})

describe('git MCP server', () => {
  it('reports status, history and branches of a repository', async () => {
    const repo = await createRepo()
    await fs.writeFile(path.join(repo, 'pending.txt'), 'uncommitted\n')

    const status = await callTool('git_status', { cwd: repo })
    expect(status).toContain('## ')
    expect(status).toContain('pending.txt')

    const log = await callTool('git_log', { cwd: repo, limit: 5 })
    expect(log).toContain('initial commit')

    const branches = await callTool('git_branches', { cwd: repo })
    expect(branches.trim().length).toBeGreaterThan(0)
  })

  it('shows a commit and the pending diff', async () => {
    const repo = await createRepo()
    await fs.writeFile(path.join(repo, 'README.md'), '# tianshu\n\nchanged\n')

    const diff = await callTool('git_diff', { cwd: repo })
    expect(diff).toContain('changed')

    const show = await callTool('git_show', { cwd: repo, ref: 'HEAD' })
    expect(show).toContain('initial commit')
  })

  it('rejects a directory that is not a git repository', async () => {
    const root = path.join(process.cwd(), '.context', 'vitest-temp')
    await fs.mkdir(root, { recursive: true })
    const plain = await fs.mkdtemp(path.join(root, 'not-a-repo-'))
    tempDirs.push(plain)

    await expect(callTool('git_status', { cwd: plain })).rejects.toThrow(/Not a git repository/)
  })

  it('stages paths and commits them', async () => {
    const repo = await createRepo()
    await fs.writeFile(path.join(repo, 'notes.txt'), 'from the test\n')

    const committed = await callTool('git_commit', { cwd: repo, message: 'add notes', paths: ['notes.txt'] })
    expect(committed).toContain('add notes')

    const log = await callTool('git_log', { cwd: repo, limit: 5 })
    expect(log).toContain('add notes')
    const status = await callTool('git_status', { cwd: repo })
    expect(status).not.toContain('notes.txt')
  })

  it('creates and switches to a branch', async () => {
    const repo = await createRepo()

    const created = await callTool('git_branch_create', { cwd: repo, name: 'feature/inline' })
    expect(created).toContain('feature/inline')

    const status = await callTool('git_status', { cwd: repo })
    expect(status).toContain('feature/inline')
  })
})
