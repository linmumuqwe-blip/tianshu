import { v4 as uuid } from 'uuid'

import { application } from '@application'
import type { DbOrTx } from '@data/db/types'
import { agentSessionContextService as contexts } from '@data/services/AgentSessionContextService'
import { ensureAgentSessionRootTx } from '@data/services/agentSessionMessageTree'
import { agentSessionService } from '@data/services/AgentSessionService'

export function reservePiBranchTx(tx: DbOrTx, sessionId: string, anchorMessageId: string, nativeId: string) {
  const backend = contexts.ensureBackendTx(tx, { version: 1, kind: 'pi' }, 'bound')
  return contexts.reserveBranchTx(tx, { sessionId, backendId: backend.id, anchorMessageId, nativeThreadId: nativeId })
}

export function preparePiBranch(sessionId: string, messageId?: string, nativeId?: string, opening = false) {
  agentSessionService.assertIndependentSession(sessionId)
  return application.get('DbService').withWriteTx((tx) => {
    const root = ensureAgentSessionRootTx(tx, sessionId)
    const anchorMessageId = messageId ?? root
    let existing = contexts.branchTx(tx, sessionId, anchorMessageId)
    if (existing && contexts.backendTx(tx, existing.backendId).locator.kind !== 'pi') {
      // A Session that never ran a turn may have reserved a branch for another runtime (a
      // `pi-durable` default, for example) before an Agent was bound to it. Nothing native exists
      // yet, so release that branch and bind this Session to Pi instead of failing the turn.
      if (!contexts.discardPristineSessionBranchTx(tx, sessionId))
        throw new Error('The selected branch belongs to another runtime')
      existing = undefined
    }
    if (existing) {
      if (!opening && nativeId && existing.nativeThreadId !== nativeId && !existing.checkpointMapping?.referenceHistory)
        throw new Error('Requested Pi identity does not match the captured branch')
      return existing
    }
    if (!opening || nativeId) return reservePiBranchTx(tx, sessionId, anchorMessageId, nativeId ?? uuid())
    const backend = contexts.ensureBackendTx(tx, { version: 1, kind: 'pi' }, 'bound')
    return contexts.reserveBranchTx(tx, {
      sessionId,
      backendId: backend.id,
      anchorMessageId,
      nativeThreadId: uuid(),
      checkpointMapping: { referenceHistory: true }
    })
  })
}
