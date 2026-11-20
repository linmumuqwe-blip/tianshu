import type { UIMessageChunk } from 'ai'

import { agentService } from '@data/services/AgentService'
import type { NotifyChannel } from '@main/ai/runtime/agentMcpServers'
import type { RuntimeForkAnchor } from '@main/ai/runtime/fork'
import { resolveKnowledgeBaseScope } from '@main/ai/utils/knowledgeScope'
import type { AutonomousTurnOrigin } from '@shared/ai/agentSessionTurnOrigin'
import type { AgentEntity } from '@shared/data/api/schemas/agents'
import type { AgentSessionMessageEntity } from '@shared/data/types/agent'
import type { CherryUIMessage, MessageSnapshot } from '@shared/data/types/message'
import type { ServiceTierSelection, UniqueModelId } from '@shared/data/types/model'
import type { ReasoningEffortOption } from '@shared/types/aiSdk'

import type {
  AgentRuntimeConnection,
  AgentRuntimeEvent,
  AgentRuntimeUserInput,
  AgentSessionUsageCapture
} from '../runtime/types'
import {
  type AgentSessionRuntimeConnectionTarget,
  type AgentSessionTerminalStatus,
  type AgentSessionRuntimeState,
  type AgentSessionRuntimeStateEvent,
  getAgentSessionRuntimeCurrentTurn,
  hasAgentSessionRuntimeBackgroundWork,
  isAgentSessionRuntimeTransitioning,
  isAgentSessionRuntimeTurnLive
} from './agentSessionRuntimeState'
import type { AgentSessionUsageAttribution } from './AgentSessionUsageAttribution'
import type { RootMessageProjection } from './RootMessageProjection'

// The session runtime's data model lives apart from the service so the state machine, the
// connection lifecycle and the turn lifecycle can be read without the 3k-line implementation.

/**
 * The sink a live turn pushes into. Deliberately NOT `ReadableStreamDefaultController<UIMessageChunk>`:
 * the DOM lib declares `enqueue(chunk?: T)`, so picking it would let a caller forward an absent chunk
 * and enqueue `{ type: 'control', chunk: undefined }` onto the stream. `message` is the authoritative
 * parts snapshot that agent (pi) sessions emit instead of incremental chunks.
 */
export type AgentSessionTurnController = {
  enqueue: (chunk: UIMessageChunk) => void
  error: (error?: unknown) => void
  close: () => void
  message: (parts: CherryUIMessage['parts']) => void
}

type NativeInputState = Extract<AgentRuntimeEvent, { type: 'input-state' }>['input']

/** Mirrors the service's terminal event so the entry can hold a native outcome. */
type AgentSessionTurnTerminalEvent = {
  sessionId: string
  assistantMessageId: string
  status: AgentSessionTerminalStatus
  boundary: 'turn' | 'row-roll'
}

export type AgentSessionTurn = {
  taskIds: readonly string[]
  forkAnchor?: RuntimeForkAnchor
  turnId: string
  /** True when the user message arrived as a steer — admission wraps it in a system-reminder. */
  systemReminder?: boolean
  assistantMessageId: string
  userMessage: AgentSessionMessageEntity
  modelId: UniqueModelId
  /** Immutable author snapshot captured when this exact turn was submitted. */
  messageSnapshot?: MessageSnapshot
  /** Whether this initial turn owns the session's one automatic AI naming attempt. */
  shouldAutoName?: boolean
  reasoningEffort: ReasoningEffortOption
  serviceTier: ServiceTierSelection
  knowledgeBaseIds: readonly string[]
  fastMode: boolean
  abortController: AbortController
  controller?: AgentSessionTurnController
  activeToolIds: Set<string>
  projection?: RootMessageProjection
  parentId?: string
  origin?: AutonomousTurnOrigin
  headless?: boolean
  trustedNotifyChannels?: readonly NotifyChannel[]
  /** A background run continued this reply after its input ended; Stop then ends that run, not the input. */
  continuedInBackground?: boolean
}

export type PendingAgentSessionTurn = {
  message: AgentSessionMessageEntity
  reasoningEffort: ReasoningEffortOption
  serviceTier: ServiceTierSelection
  knowledgeBaseIds: readonly string[]
  fastMode: boolean
  /** The message arrived mid-turn (steer) — the drained turn wraps it in a system-reminder. */
  steer?: boolean
  /** The follow-up must open a responder-less/headless turn. */
  headless?: boolean
  /** Undefined resolves the linked source channel; [] intentionally grants no notification recipients. */
  trustedNotifyChannels?: readonly NotifyChannel[]
  /** Submit-time author snapshot so a mid-session agent/model change can't restamp the reply. */
  messageSnapshot?: MessageSnapshot
}

export type AgentSessionConnectionTarget = AgentSessionRuntimeConnectionTarget & {
  modelId: UniqueModelId
  reasoningEffort: ReasoningEffortOption
  serviceTier: ServiceTierSelection
  fastMode: boolean
  /** The target turn's dispatch mode: headless turns resolve against the agent default. */
  headless?: boolean
}

export type RuntimeState = AgentSessionRuntimeState<AgentSessionTurn, PendingAgentSessionTurn>
export type RuntimeStateEvent = AgentSessionRuntimeStateEvent<AgentSessionTurn, PendingAgentSessionTurn>

export type AgentSessionRuntimeEntry = {
  prediction?: {
    requestId?: string
    replyId: string
    modelId: UniqueModelId
    controller: AbortController
    result: Promise<string>
  }
  closing?: true
  /**
   * User Stop on a retained connection; `confirmed` runs on native confirmation, disconnect or close.
   * `input` records the stopped input's native outcome, which may differ from the paused reply.
   */
  stopping?: {
    connection: AgentRuntimeConnection
    confirmed: () => void
    settled: Promise<void>
    input?: { id: string; replyId: string; outcome?: NativeInputState; terminal?: AgentSessionTurnTerminalEvent }
  }
  /** Native outcomes for unsettled replies outside any runtime turn, applied after the next projection. */
  recoveredOutcomes?: Map<string, NativeInputState>
  /** `inputId:outcome` pairs already resolved outside a live turn; Durable republishes them every revision. */
  notedOutcomes?: Set<string>
  /** Follow-up placements waiting for the current reply to open; each starts its own reply, in order. */
  deferredPlacements?: (readonly string[])[]
  /** Inputs whose reply a follow-up placement settled before Durable reported their outcome, mapped to that reply. */
  followedReplies?: Map<string, string>
  interactionWindowId?: string
  sessionId: string
  topicId: string
  /** Container-level OTel trace id (one trace tree per session); the warm connection's traceparent. */
  sessionTraceId?: string
  agentId: string
  agentType: string
  modelId: UniqueModelId
  /** Author snapshot (agent + nested model) for assistant rows the runtime opens this session. */
  messageSnapshot?: MessageSnapshot
  runtimeState: RuntimeState
  /** Capture owner/receipt of the installed connection; retained through terminal persistence. */
  usageCapture?: AgentSessionUsageCapture
  connectionLoop?: Promise<void>
  connectionGeneration?: string
  /** Pending product handoffs outlive the connection that attempted native admission. */
  pendingInputs?: Map<
    string,
    {
      input: AgentRuntimeUserInput
      generation?: string
      contextId?: string
    }
  >
  lastResumeToken?: string
  branchHead?: string
  usageAttribution?: AgentSessionUsageAttribution
  rootProjections?: Map<string, RootMessageProjection>
  idleTimer?: ReturnType<typeof setTimeout>
  /** Throttle stamp for {@link AgentSessionRuntimeService.refreshContextUsageOnDemand}. */
  lastContextUsageRefreshAt?: number
  /** Single-flight marker for context-usage reads on the current connection. */
  contextUsageRefresh?: { connection: AgentRuntimeConnection; pending: boolean }
  /** Synchronous terminal commits; later native changes update these rows directly. */
  persistedMessageIds?: Set<string>
  contextUsageEpoch?: number
  contextUsageModel?: UniqueModelId
}

export function knowledgeScopeEquals(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false
  const rightIds = new Set(right)
  return left.every((id) => rightIds.has(id))
}

export function notifyChannelsEqual(
  left: readonly NotifyChannel[] | undefined,
  right: readonly NotifyChannel[] | undefined
): boolean {
  if (left === undefined || right === undefined) return left === right
  if (left.length !== right.length) return false
  const rightChannels = new Map(right.map((channel) => [channel.id, channel.type]))
  return left.every((channel) => rightChannels.get(channel.id) === channel.type)
}

/**
 * The connection target is what a live turn pins and an idle session falls back to: a turn's own
 * model/effort/scope while it is in flight, otherwise the agent's configured defaults. Pinning the
 * last turn's selection on idle would only move the rebuild onto the next turn that differs, so the
 * idle branch reads configuration rather than the previous turn.
 */
export function resolveConnectionTarget(
  entry: AgentSessionRuntimeEntry,
  // `agentService.getAgent` is four queries (the row, its MCPs, its knowledge bases, the model
  // name) and is not cached, so a caller that already holds the agent hands it over rather than
  // paying for it again. The push reconcile is the one that matters: it walks every session of
  // one agent and already has the updated entity.
  agent: AgentEntity | null = agentService.getAgent(entry.agentId)
): AgentSessionConnectionTarget {
  const turn = getAgentSessionRuntimeCurrentTurn(entry.runtimeState)
  const live =
    turn &&
    (isAgentSessionRuntimeTurnLive(entry.runtimeState, turn) ||
      isAgentSessionRuntimeTransitioning(entry.runtimeState) ||
      hasAgentSessionRuntimeBackgroundWork(entry.runtimeState))
  return live
    ? {
        modelId: turn.modelId,
        reasoningEffort: turn.reasoningEffort,
        serviceTier: turn.serviceTier,
        knowledgeBaseIds: turn.knowledgeBaseIds,
        fastMode: turn.fastMode,
        headless: turn.headless === true,
        trustedNotifyChannels: turn.trustedNotifyChannels
      }
    : {
        modelId: entry.modelId,
        reasoningEffort: agent?.configuration?.reasoning_effort ?? 'default',
        serviceTier: 'standard',
        knowledgeBaseIds: [],
        fastMode: false,
        trustedNotifyChannels: undefined
      }
}

export function isSameConnectionTarget(entry: AgentSessionRuntimeEntry, target: AgentSessionConnectionTarget): boolean {
  const agent = agentService.getAgent(entry.agentId)
  const current = resolveConnectionTarget(entry, agent)
  const configuredKnowledgeBaseIds = agent?.knowledgeBaseIds
  return (
    current.modelId === target.modelId &&
    current.reasoningEffort === target.reasoningEffort &&
    current.serviceTier === target.serviceTier &&
    current.fastMode === target.fastMode &&
    (current.headless === true) === (target.headless === true) &&
    knowledgeScopeEquals(
      resolveKnowledgeBaseScope(configuredKnowledgeBaseIds, current.knowledgeBaseIds),
      resolveKnowledgeBaseScope(configuredKnowledgeBaseIds, target.knowledgeBaseIds)
    ) &&
    notifyChannelsEqual(current.trustedNotifyChannels, target.trustedNotifyChannels)
  )
}
