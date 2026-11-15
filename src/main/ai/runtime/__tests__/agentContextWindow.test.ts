import { describe, expect, it } from 'vitest'

import type { Model } from '@shared/data/types/model'

import {
  DEFAULT_AGENT_CONTEXT_WINDOW,
  isLocalRuntimeProvider,
  isLoopbackBaseUrl,
  LOCAL_AGENT_CONTEXT_WINDOW,
  resolveAgentContextWindow
} from '../agentContextWindow'

const modelWith = (contextWindow: unknown) => ({ id: 'p::m', contextWindow }) as unknown as Model

type RuntimeProvider = Parameters<typeof isLocalRuntimeProvider>[0]
const providerWith = (patch: Partial<RuntimeProvider> = {}) => patch as unknown as RuntimeProvider

describe('resolveAgentContextWindow', () => {
  it('keeps a declared positive window', () => {
    expect(resolveAgentContextWindow(modelWith(128_000))).toBe(128_000)
  })

  // A non-positive or non-finite window would make Pi compact immediately or never.
  it('ignores a declared window that no runtime could honour', () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, undefined, null, '128000']) {
      expect(resolveAgentContextWindow(modelWith(bad))).toBe(DEFAULT_AGENT_CONTEXT_WINDOW)
    }
  })

  // Guards the P0 regression: with an undeclared window, Pi received 256K and kept sending history
  // a self-hosted server had sized to 32K, so the server rejected the request outright instead of
  // the runtime compacting first.
  it('does not over-promise when a self-hosted provider declares no window', () => {
    const declared = resolveAgentContextWindow(modelWith(undefined), providerWith({ id: 'ollama' }))
    expect(declared).toBe(LOCAL_AGENT_CONTEXT_WINDOW)
    expect(declared).toBeLessThan(DEFAULT_AGENT_CONTEXT_WINDOW)
  })

  // The same server reached through a custom provider is only recognisable by its address.
  it('treats a custom provider pointed at this machine as self-hosted', () => {
    const provider = providerWith({
      id: 'my-llamacpp',
      endpointConfigs: { openai_chat_completions: { baseUrl: 'http://127.0.0.1:8080/v1' } }
    } as Partial<RuntimeProvider>)
    expect(resolveAgentContextWindow(modelWith(undefined), provider)).toBe(LOCAL_AGENT_CONTEXT_WINDOW)
  })

  // A relay that publishes a real limit must keep the published assumption, or cloud models would
  // compact four times earlier than they need to.
  it('keeps the cloud assumption for a remote provider that declares no window', () => {
    const provider = providerWith({
      id: 'relay',
      endpointConfigs: { openai_chat_completions: { baseUrl: 'https://api.example.com/v1' } }
    } as Partial<RuntimeProvider>)
    expect(resolveAgentContextWindow(modelWith(undefined), provider)).toBe(DEFAULT_AGENT_CONTEXT_WINDOW)
  })

  // Without a provider there is nothing to discriminate on, so the pre-existing behaviour stands.
  it('falls back to the cloud assumption when no provider is supplied', () => {
    expect(resolveAgentContextWindow(modelWith(undefined))).toBe(DEFAULT_AGENT_CONTEXT_WINDOW)
  })

  it('still prefers a declared window over the local fallback', () => {
    expect(resolveAgentContextWindow(modelWith(131_072), providerWith({ id: 'ollama' }))).toBe(131_072)
  })
})

describe('isLoopbackBaseUrl', () => {
  it.each([
    ['http://127.0.0.1:8080/v1', true],
    ['http://localhost:11434', true],
    ['https://localhost', true],
    ['http://[::1]:8080', true],
    ['http://0.0.0.0:8080', true],
    ['http://192.168.1.10:8080', false],
    ['https://api.openai.com/v1', false],
    ['http://127.0.0.1.evil.example/v1', false],
    ['', false],
    ['   ', false],
    ['not a url', false],
    [undefined, false]
  ])('%s → %s', (baseUrl, expected) => {
    expect(isLoopbackBaseUrl(baseUrl)).toBe(expected)
  })
})

describe('isLocalRuntimeProvider', () => {
  it('recognises Ollama by id, preset or endpoint', () => {
    expect(isLocalRuntimeProvider(providerWith({ id: 'ollama' }))).toBe(true)
    expect(isLocalRuntimeProvider(providerWith({ presetProviderId: 'ollama' }))).toBe(true)
    expect(isLocalRuntimeProvider(providerWith({ defaultChatEndpoint: 'ollama-chat' as never }))).toBe(true)
  })

  it('recognises a preset pointed at a loopback address', () => {
    const provider = providerWith({
      id: 'openai',
      endpointConfigs: { openai_chat_completions: { baseUrl: 'http://localhost:1234/v1' } }
    } as Partial<RuntimeProvider>)
    expect(isLocalRuntimeProvider(provider)).toBe(true)
  })

  it('does not mistake a remote provider for a local one', () => {
    expect(isLocalRuntimeProvider(providerWith({ id: 'deepseek' }))).toBe(false)
  })
})
