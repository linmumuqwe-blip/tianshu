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

export function preparePiBranch(sessionId: string, messageId?: string, nativeId?: string) {
  agentSessionService.assertIndependentSession(sessionId)
  return application.get('DbService').withWriteTx((tx) => {
    const root = ensureAgentSessionRootTx(tx, sessionId)
    let existing = contexts.branchTx(tx, sessionId, messageId ?? root)
    if (existing && contexts.backendTx(tx, existing.backendId).locator.kind !== 'pi') {
      // A Session that never ran a turn may have reserved a branch for another runtime (a
      // `pi-durable` default, for example) before an Agent was bound to it. Nothing native exists
      // yet, so release that branch and bind this Session to Pi instead of failing the turn.
      if (!contexts.discardPristineSessionBranchTx(tx, sessionId))
        throw new Error('The selected branch belongs to another runtime')
      existing = undefined
    }
    if (existing) {
      if (nativeId && existing.nativeThreadId !== nativeId)
        throw new Error('Requested Pi identity does not match the captured branch')
      return existing
    }
    return reservePiBranchTx(tx, sessionId, messageId ?? root, nativeId ?? uuid())
  })
}
