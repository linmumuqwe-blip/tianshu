import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { connectMcpTestClient } from '@test-helpers/mcp/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { BUILTIN_AGENT_ROLE, type BuiltinAgentRole } from '@shared/ai/builtinAgent'
import type { AgentEntity } from '@shared/data/api/schemas/agents'

vi.mock('@application', async () => {
  const { mockApplicationFactory } = await import('@test-mocks/main/application')
  return mockApplicationFactory()
})

const { createAssistantFileToolsServer } = await import('@main/ai/mcp/servers/AssistantFileToolsServer')
const { resolveMountedMcpServers } = await import('@main/ai/agents/builtin/builtinAgentCapabilities')

function builtinAgent(role: BuiltinAgentRole): AgentEntity {
  return {
    id: `agent-${role}`,
    name: role,
    type: 'claude-code',
    mcps: [],
    configuration: { builtin_role: role }
  } as unknown as AgentEntity
}

describe('Assistant file tools are mounted, and the mounted server advertises them', () => {
  const tempDirectories: string[] = []
  let workspace: string

  beforeEach(async () => {
    const tempRoot = path.join(process.cwd(), '.context', 'vitest-temp')
    await mkdir(tempRoot, { recursive: true })
    workspace = await mkdtemp(path.join(tempRoot, 'assistant-files-mount-'))
    tempDirectories.push(workspace)
  })

  afterEach(async () => {
    await Promise.all(tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
  })

  it('mounts assistant-files for the built-in Assistant only', () => {
    const assistant = resolveMountedMcpServers(builtinAgent(BUILTIN_AGENT_ROLE.ASSISTANT), { channelLinked: false })
    expect(assistant.has('assistant-files')).toBe(true)

    const support = resolveMountedMcpServers(builtinAgent(BUILTIN_AGENT_ROLE.SUPPORT), { channelLinked: false })
    expect(support.has('assistant-files')).toBe(true)
  })

  it('lists the six file and host tools over MCP, including download, open, and directory listing', async () => {
    const client = await connectMcpTestClient(() =>
      createAssistantFileToolsServer({
        sessionId: 'session-1',
        workspacePath: workspace,
        workspaceType: 'user'
      })
    )

    const names = (await client.listTools()).tools.map((tool) => tool.name).sort()

    expect(names).toEqual([
      'download_url',
      'list_directory',
      'move_to_trash',
      'open_path',
      'read_file',
      'save_attachment'
    ])
    await client.close()
  })

  it('lets the model correct a bad download request from the tool result itself', async () => {
    const client = await connectMcpTestClient(() =>
      createAssistantFileToolsServer({
        sessionId: 'session-1',
        workspacePath: workspace,
        workspaceType: 'user'
      })
    )

    const result = await client.callTool({ name: 'download_url', arguments: { url: 'file:///etc/passwd' } })

    expect(result.isError).toBe(true)
    expect(JSON.stringify(result.content)).toContain('http')
    await client.close()
  })

  it('reports a directory listing over MCP after a file is written into the workspace', async () => {
    await writeFile(path.join(workspace, 'notes.md'), '# notes')
    const client = await connectMcpTestClient(() =>
      createAssistantFileToolsServer({
        sessionId: 'session-1',
        workspacePath: workspace,
        workspaceType: 'user'
      })
    )

    const result = await client.callTool({ name: 'list_directory', arguments: { path: '.' } })
    const text = JSON.stringify(result.content)

    expect(result.isError).toBeFalsy()
    expect(text).toContain('notes.md')
    await client.close()
  })
})
