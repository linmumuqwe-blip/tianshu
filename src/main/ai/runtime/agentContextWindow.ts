/**
 * Runtime-neutral context-window resolution for agent runtimes. Model filtering no longer gates on
 * the window, so this stays main-side.
 *
 * The window decides when a runtime compacts. Declaring more than the backend can serve is not a
 * benign over-estimate: the runtime keeps sending history the backend rejects outright with
 * `request (N tokens) exceeds the available context size (M tokens)`, and a failed turn cannot
 * compact its way out because compaction replays the same oversized history.
 */

import type { Model } from '@shared/data/types/model'
import type { Provider } from '@shared/data/types/provider'
import { isOllamaProvider } from '@shared/utils/provider'

/**
 * Decimal 256K: a model whose real window is 256K never overflows this boundary.
 *
 * Only safe for providers that publish a real limit. A self-hosted server allocates its window at
 * startup (llama.cpp `-c`, Ollama `num_ctx`) and has no way to honour this number, so see
 * {@link LOCAL_AGENT_CONTEXT_WINDOW}.
 */
export const DEFAULT_AGENT_CONTEXT_WINDOW = 256_000

/**
 * Fallback for a provider we cannot distinguish from a self-hosted server. Sized to the smallest
 * window that still runs a Cherry agent turn — the same 32K floor the Claude Code runtime refuses to
 * go below — because under-declaring costs some usable context whereas over-declaring costs the turn.
 */
export const LOCAL_AGENT_CONTEXT_WINDOW = 32_000

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0'])

/** True when the base URL points at this machine (or at the wildcard bind address). */
export function isLoopbackBaseUrl(baseUrl: string | undefined): boolean {
  if (!baseUrl) return false
  const trimmed = baseUrl.trim()
  if (!trimmed) return false
  try {
    // Bracket-less IPv6 (`::1:8080`) never parses as a URL; the hostname set above still covers
    // the common `http://[::1]:port` form, so a parse failure is simply "not loopback".
    return LOOPBACK_HOSTNAMES.has(new URL(trimmed).hostname.toLowerCase())
  } catch {
    return false
  }
}

/**
 * Whether this provider most likely serves from a machine we cannot ask about its window.
 *
 * Ollama is identified structurally. Everything else has to go by address, because a private build
 * can point any preset at a local server, and a custom provider can point at a relay: only the
 * address tells the two apart. An unparseable or absent address is treated as remote — the caller
 * then keeps the published 256K assumption, which is what such a provider already assumes today.
 */
export function isLocalRuntimeProvider(
  provider: Pick<Provider, 'id' | 'presetProviderId' | 'defaultChatEndpoint'> & {
    endpointConfigs?: Provider['endpointConfigs']
  }
): boolean {
  if (isOllamaProvider(provider)) return true
  return Object.values(provider.endpointConfigs ?? {}).some((config) => isLoopbackBaseUrl(config?.baseUrl))
}

/**
 * The model's declared context window, or a fallback when it declares none.
 *
 * `provider` is optional so no-window callers keep the previous 256K behaviour; pass it whenever it
 * is known, because an undeclared window on a self-hosted server means "ask the server", and the
 * server will not answer 256K.
 */
export function resolveAgentContextWindow(
  model: Model,
  provider?: Parameters<typeof isLocalRuntimeProvider>[0]
): number {
  if (typeof model.contextWindow === 'number' && Number.isFinite(model.contextWindow) && model.contextWindow > 0) {
    return model.contextWindow
  }
  if (provider && isLocalRuntimeProvider(provider)) return LOCAL_AGENT_CONTEXT_WINDOW
  return DEFAULT_AGENT_CONTEXT_WINDOW
}
