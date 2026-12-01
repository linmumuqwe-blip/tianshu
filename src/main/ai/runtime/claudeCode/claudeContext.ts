import { v4 as uuid } from 'uuid'

import { application } from '@application'
import type { AgentSessionContextRow } from '@data/db/schemas/agentSessionContext'
import type { DbOrTx } from '@data/db/types'
import { agentSessionContextService as contexts } from '@data/services/AgentSessionContextService'
import { ensureAgentSessionRootTx, getAgentSessionHead } from '@data/services/agentSessionMessageTree'
import { agentSessionService } from '@data/services/AgentSessionService'

export function prepareClaudeBranch(
  sessionId: string,
  configDir: string,
  nativeId?: string,
  messageId?: string,
  opening = false,
  db?: DbOrTx
) {
  agentSessionService.assertIndependentSession(sessionId)
  const reserve = (tx: DbOrTx) => {
    const root = ensureAgentSessionRootTx(tx, sessionId)
    const anchor = messageId ?? getAgentSessionHead(tx, sessionId) ?? root
    const existing = contexts.branchTx(tx, sessionId, anchor)
    const backend = contexts.ensureBackendTx(tx, { version: 1, kind: 'claude-code', configDir }, 'bound')
    if (existing && (opening || !nativeId || existing.nativeThreadId === nativeId)) {
      const branchBackend = contexts.backendTx(tx, existing.backendId)
      if (branchBackend.locator.kind !== 'claude-code' || branchBackend.locator.configDir !== configDir) {
        // A Session that never ran a turn holds no native state, so a branch reserved by another
        // runtime (or another Claude config dir) can be released and re-bound here.
        if (!contexts.discardPristineSessionBranchTx(tx, sessionId))
          throw new Error('The selected branch belongs to another runtime backend')
        const fresh = contexts.ensureBackendTx(tx, { version: 1, kind: 'claude-code', configDir }, 'bound')
        return contexts.reserveBranchTx(tx, {
          sessionId,
          backendId: fresh.id,
          nativeThreadId: nativeId ?? uuid(),
          anchorMessageId: root
        })
      }
      return existing
    }
    return contexts.reserveBranchTx(tx, {
      sessionId,
      backendId: backend.id,
      nativeThreadId: nativeId ?? uuid(),
      anchorMessageId: anchor,
      ...(db && nativeId && { bindingState: 'bound' as const }),
      checkpointMapping: opening && !nativeId ? { referenceHistory: true } : undefined
    })
  }
  return db ? reserve(db) : application.get('DbService').withWriteTx(reserve)
}

export function claudeBranchQueryIdentity(context: AgentSessionContextRow, requestedResume?: string) {
  const nativeId = context.nativeThreadId!
  const resume = context.bindingState === 'bound' || requestedResume === nativeId ? nativeId : undefined
  return { resume, sessionId: resume ? undefined : context.nativeThreadId! }
}

export function reserveClaudeBranchTx(
  tx: DbOrTx,
  sessionId: string,
  anchor: string,
  nativeId: string,
  sourceBackendId?: string
) {
  const backendId = contexts.branchTx(tx, sessionId, anchor)?.backendId ?? sourceBackendId
  if (!backendId || contexts.backendTx(tx, backendId).locator.kind !== 'claude-code')
    throw new Error('Claude edit requires an existing native backend')
  return contexts.reserveBranchTx(tx, {
    sessionId,
    backendId,
    anchorMessageId: anchor,
    nativeThreadId: nativeId
  })
}
