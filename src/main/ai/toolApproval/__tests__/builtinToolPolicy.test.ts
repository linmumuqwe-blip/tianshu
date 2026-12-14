import { describe, expect, it, vi } from 'vitest'

import { application } from '@application'

import {
  approvalHoldsInMode,
  findBuiltinToolPolicy,
  listBuiltinToolPolicies,
  toMcpRuntimeName
} from '../builtinToolPolicy'

const WITHOUT_HOST_TOOLS: ReadonlySet<string> = new Set(['tianshu-tools', 'agent-memory', 'skills', 'mcp-manager'])
const WITH_HOST_TOOLS: ReadonlySet<string> = new Set([...WITHOUT_HOST_TOOLS, 'assistant', 'assistant-files'])

describe('builtinToolPolicy', () => {
  it('queries static policies before preferences are available', () => {
    const get = vi.spyOn(application.get('PreferenceService'), 'get').mockImplementation(() => {
      throw new Error('Preferences are not initialized')
    })
    try {
      expect(listBuiltinToolPolicies({ approval: 'auto' }).map(toMcpRuntimeName)).toContain('mcp__assistant__navigate')
      expect(findBuiltinToolPolicy('mcp__browser__click', WITHOUT_HOST_TOOLS)).toBeUndefined()
    } finally {
      get.mockRestore()
    }
  })

  it('authorizes known browser tools together and honors revocation without approving unknown tools', async () => {
    const preferences = application.get('PreferenceService')
    const mountedServers = new Set(['browser'])
    await preferences.set('app.browser.agent_control.enabled', true)
    for (const toolName of ['open', 'snapshot', 'click', 'scroll', 'execute', 'list_web_tools', 'call_web_tool']) {
      expect(findBuiltinToolPolicy(`mcp__browser__${toolName}`, mountedServers)?.approval).toBe('auto')
    }
    expect(findBuiltinToolPolicy('mcp__browser__future_tool', mountedServers)).toBeUndefined()
    expect(findBuiltinToolPolicy('mcp__browser__click', WITHOUT_HOST_TOOLS)).toBeUndefined()
    await preferences.set('app.browser.agent_control.enabled', false)
    expect(findBuiltinToolPolicy('mcp__browser__click', mountedServers)?.approval).toBe('required')
  })

  it('filters Assistant-only entries when their MCP servers are not mounted', () => {
    expect(findBuiltinToolPolicy('mcp__assistant__diagnose', WITHOUT_HOST_TOOLS)).toBeUndefined()
    expect(findBuiltinToolPolicy('mcp__assistant__diagnose', WITH_HOST_TOOLS)?.approval).toBe('required')
    expect(
      listBuiltinToolPolicies({ mountedServers: WITHOUT_HOST_TOOLS }).every((entry) =>
        WITHOUT_HOST_TOOLS.has(entry.serverName)
      )
    ).toBe(true)
  })

  it('does not auto-approve an undeclared future tool', () => {
    expect(findBuiltinToolPolicy('mcp__tianshu-tools__future_mutator', WITHOUT_HOST_TOOLS)).toBeUndefined()
    expect(
      listBuiltinToolPolicies({ approval: 'auto', mountedServers: WITHOUT_HOST_TOOLS })
        .map(toMcpRuntimeName)
        .includes('mcp__tianshu-tools__future_mutator')
    ).toBe(false)
  })

  // Catches every inline UI waiting on an approval prompt, though drawing it changes nothing.
  it('auto-approves render_ui on cherry-tools only', () => {
    expect(findBuiltinToolPolicy('mcp__tianshu-tools__render_ui', WITHOUT_HOST_TOOLS)?.approval).toBe('auto')
    expect(findBuiltinToolPolicy('mcp__weather__render_ui', new Set(['weather']))).toBeUndefined()
  })

  it('auto-approves Session renames only when cherry-tools is mounted', () => {
    expect(findBuiltinToolPolicy('mcp__tianshu-tools__session_rename', WITHOUT_HOST_TOOLS)?.approval).toBe('auto')
    expect(findBuiltinToolPolicy('mcp__tianshu-tools__session_rename', new Set())).toBeUndefined()
  })

  it('asks before every Agent or Assistant create and every settings change, even under Full Access, while config stays approval-free', () => {
    for (const runtimeName of [
      'mcp__assistant__create_agent',
      'mcp__assistant__create_assistant',
      'mcp__assistant__update_agent',
      'mcp__tianshu-tools__agent_create',
      'mcp__tianshu-tools__assistant_create',
      'mcp__tianshu-tools__config_update'
    ]) {
      expect(findBuiltinToolPolicy(runtimeName, WITH_HOST_TOOLS)).toMatchObject({
        approval: 'required',
        bypassApproval: 'enforce'
      })
    }
    expect(findBuiltinToolPolicy('mcp__tianshu-tools__config', WITHOUT_HOST_TOOLS)?.approval).toBe('auto')
  })

  it('auto-approves downloads and app launching once the user picks Full Access', () => {
    const mountedServers = new Set(['assistant', 'assistant-files'])
    for (const tool of ['download_url', 'open_path']) {
      const policy = findBuiltinToolPolicy(`mcp__assistant-files__${tool}`, mountedServers)
      expect(policy?.approval).toBe('required')
      expect(policy?.bypassApproval).toBe('lift')
      // Full Access is the user's own decision to stop confirming this tool…
      expect(approvalHoldsInMode(policy, () => 'bypassPermissions')).toBe(false)
      // …while every other mode still asks.
      expect(approvalHoldsInMode(policy, () => 'acceptEdits')).toBe(true)
      expect(approvalHoldsInMode(policy, () => 'auto')).toBe(true)
    }
  })

  it('never prompts for the read-only directory listing', () => {
    const policy = findBuiltinToolPolicy('mcp__assistant-files__list_directory', new Set(['assistant-files']))

    expect(policy?.approval).toBe('auto')
    expect(approvalHoldsInMode(policy, () => 'default')).toBe(false)
    expect(approvalHoldsInMode(policy, () => 'bypassPermissions')).toBe(false)
  })

  it('keeps delegation and enforced approvals on the interactive path in every mode', () => {
    expect(approvalHoldsInMode({ approval: 'delegation', bypassApproval: 'lift' }, () => 'bypassPermissions')).toBe(
      true
    )
    expect(approvalHoldsInMode({ approval: 'required', bypassApproval: 'enforce' }, () => 'bypassPermissions')).toBe(
      true
    )
    expect(approvalHoldsInMode(undefined, () => 'bypassPermissions')).toBe(false)
  })
})
