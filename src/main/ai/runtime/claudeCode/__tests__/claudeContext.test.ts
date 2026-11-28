import { randomUUID } from 'node:crypto'

import { setupTestDatabase } from '@test-helpers/db'
import { eq } from 'drizzle-orm'
import { beforeEach, expect, it } from 'vitest'

import { application } from '@application'
import { agentSessionTable } from '@data/db/schemas/agentSession'
import { agentSessionContextTable } from '@data/db/schemas/agentSessionContext'
import { agentSessionMessageTable } from '@data/db/schemas/agentSessionMessage'
import { agentWorkspaceTable } from '@data/db/schemas/agentWorkspace'
import { agentSessionContextService as contexts } from '@data/services/AgentSessionContextService'
import { agentSessionMessageService as messages } from '@data/services/AgentSessionMessageService'

import { prepareClaudeBranch, reserveClaudeBranchTx } from '../claudeContext'

const dbh = setupTestDatabase()
let sessionId: string
const sessionContexts = () =>
  dbh.db.select().from(agentSessionContextTable).where(eq(agentSessionContextTable.sessionId, sessionId)).all()
beforeEach(() => {
  const workspaceId = randomUUID()
  sessionId = randomUUID()
  dbh.db
    .insert(agentWorkspaceTable)
    .values({ id: workspaceId, name: 'Work', type: 'user', path: '/test', orderKey: 'a0' })
    .run()
  dbh.db.insert(agentSessionTable).values({ id: sessionId, workspaceId, name: 'Root', orderKey: 'a0' }).run()
})

it('reuses a reserved Claude identity only within its captured backend', () => {
  const context = prepareClaudeBranch(sessionId, '/test/claude')
  expect(context.bindingState).toBe('pending')
  expect(context.nativeThreadId).toBeTruthy()
  expect(prepareClaudeBranch(sessionId, '/test/claude').id).toBe(context.id)
  expect(sessionContexts().map((row) => row.id)).toEqual([context.id])

  // A different config dir cannot reuse the captured identity once the Session holds a real turn.
  messages.saveMessage({
    sessionId,
    message: { role: 'user', data: { parts: [{ type: 'text', text: 'hello' }] } }
  })
  expect(() => prepareClaudeBranch(sessionId, '/test/another-config')).toThrow('another runtime backend')
})

it('re-binds a pristine Session to the config dir its Agent actually uses', () => {
  const first = prepareClaudeBranch(sessionId, '/test/claude')
  const rebound = prepareClaudeBranch(sessionId, '/test/another-config')
  expect(rebound.id).not.toBe(first.id)
  const backend = contexts.backend(rebound.backendId)
  if (backend.locator.kind !== 'claude-code') throw new Error('Expected Claude backend')
  expect(backend.locator.configDir).toBe('/test/another-config')
  expect(sessionContexts().map((row) => row.id)).toEqual([rebound.id])
})

it('rolls back an edit binding with its message metadata and then captures the selected branch', () => {
  const original = prepareClaudeBranch(sessionId, '/test/claude')
  const edited = messages.saveMessage({
    sessionId,
    message: { role: 'user', data: { parts: [{ type: 'text', text: 'Edited request' }] } }
  })
  const nativeId = randomUUID()
  expect(() =>
    application.get('DbService').withWriteTx((tx) => {
      reserveClaudeBranchTx(tx, sessionId, edited.id, nativeId)
      messages.setEditRuntimeTx(tx, sessionId, edited.id, nativeId)
      throw new Error('Edit was cancelled')
    })
  ).toThrow('cancelled')
  expect(sessionContexts().map((row) => row.id)).toEqual([original.id])
  expect(
    dbh.db.select().from(agentSessionMessageTable).where(eq(agentSessionMessageTable.id, edited.id)).get()?.data
      .nativeSessionId
  ).toBeUndefined()

  const branch = application.get('DbService').withWriteTx((tx) => {
    const reserved = reserveClaudeBranchTx(tx, sessionId, edited.id, nativeId)
    messages.setEditRuntimeTx(tx, sessionId, edited.id, nativeId)
    return reserved
  })
  expect(prepareClaudeBranch(sessionId, '/test/claude')).toMatchObject({
    id: branch.id,
    backendId: original.backendId,
    nativeThreadId: nativeId,
    bindingState: 'pending'
  })
  expect(contexts.context(original.id).nativeThreadId).toBe(original.nativeThreadId)
})

// The first reply owns the native binding and is removed atomically when the user resends an edit.
it('reuses the original backend after replacing the first reply', () => {
  const original = messages.saveMessage({
    sessionId,
    message: { role: 'user', data: { parts: [{ type: 'text', text: 'First request' }] } }
  })
  const reply = messages.saveMessage({
    sessionId,
    message: { role: 'assistant', status: 'success', data: { parts: [{ type: 'text', text: 'First answer' }] } }
  })
  const root = prepareClaudeBranch(sessionId, '/test/claude', undefined, reply.id)
  const nativeId = randomUUID()

  const edited = application.get('DbService').withWriteTx((tx) => {
    const target = messages.readEditSnapshotTx(tx, sessionId, original.id)
    const sourceBackendId = contexts.branchTx(tx, sessionId, reply.id)?.backendId
    messages.replaceEditBranchTx(tx, sessionId, target.plan)
    const edited = messages.saveMessage(
      { sessionId, message: { role: 'user', data: { parts: [{ type: 'text', text: 'Edited request' }] } } },
      { db: tx }
    )
    reserveClaudeBranchTx(tx, sessionId, edited.id, nativeId, sourceBackendId)
    return edited
  })

  expect(prepareClaudeBranch(sessionId, '/test/claude', nativeId, edited.id)).toMatchObject({
    backendId: root.backendId,
    nativeThreadId: nativeId,
    anchorMessageId: edited.id
  })
})
