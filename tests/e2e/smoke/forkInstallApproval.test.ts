import { randomUUID } from 'node:crypto'

import type { Page } from '@playwright/test'

import { createUniqueModelId } from '../../../src/shared/data/types/model'
import { startMockChatServer } from '../../helpers/http/mockChatServer'
import { expect, test } from './fixtures/electron.fixture'

const WORK_LABELS = '[aria-label="工作"], [aria-label="Work"]'

async function openWork(page: Page) {
  await page.locator(WORK_LABELS).first().click()
  await expect(page.locator('[data-ui~="app.sidebar"]')).toBeVisible()
}

test('a global install waits for approval and a denial blocks it', async ({ mainWindow: page }) => {
  test.setTimeout(240_000)
  const server = await startMockChatServer()
  const suffix = randomUUID()
  const providerId = `fork-approval-${suffix}`
  const providerName = `Approval provider ${suffix}`
  const agentName = `Approval agent ${suffix}`
  const sessionName = `Approval session ${suffix}`

  try {
    await expect(page.locator('#app-sidebar, [data-ui~="app.sidebar"]').first()).toBeVisible({ timeout: 60_000 })

    const provider = await page.evaluate(
      ({ providerId, name, baseUrl }) =>
        window.api.dataApi.request({
          id: `${providerId}-create`,
          method: 'POST',
          path: '/providers',
          body: {
            providerId,
            name,
            defaultChatEndpoint: 'openai-chat-completions',
            endpointConfigs: { 'openai-chat-completions': { baseUrl } },
            apiKeys: [{ id: 'mock-key', key: 'mock-key', isEnabled: true }]
          }
        }),
      { providerId, name: providerName, baseUrl: server.baseUrl }
    )
    expect(provider.status).toBe(201)

    const enabled = await page.evaluate(
      (providerId) =>
        window.api.dataApi.request({
          id: `${providerId}-enable`,
          method: 'PATCH',
          path: `/providers/${providerId}`,
          body: { isEnabled: true }
        }),
      providerId
    )
    expect(enabled.status).toBe(200)

    const models = await page.evaluate(
      ({ providerId, modelId }) =>
        window.api.dataApi.request({
          id: `${providerId}-model`,
          method: 'POST',
          path: '/models',
          body: [{ providerId, modelId, endpointTypes: ['openai-chat-completions'] }]
        }),
      { providerId, modelId: server.modelId }
    )
    expect(models.status).toBe(201)

    const created = await page.evaluate(
      ({ name, model }) =>
        window.api.ipcApi.request('ai.agent.create', {
          type: 'pi',
          name,
          model,
          instructions: 'Follow the request exactly.',
          configuration: { permission_mode: 'default' }
        }),
      { name: agentName, model: createUniqueModelId(providerId, server.modelId) }
    )
    expect(created).toMatchObject({ ok: true })
    const agentId = (created as { data: { id: string } }).data.id

    const session = await page.evaluate(
      ({ agentId, name }) =>
        window.api.dataApi.request({
          id: `${agentId}-session`,
          method: 'POST',
          path: '/agent-sessions',
          body: { agentId, name, workspace: { type: 'system' } }
        }),
      { agentId, name: sessionName }
    )
    expect(session.status).toBe(201)

    await page.reload()
    await expect(page.locator('#app-sidebar, [data-ui~="app.sidebar"]').first()).toBeVisible({ timeout: 60_000 })
    await openWork(page)
    await page.getByText(agentName, { exact: true }).first().click()
    await page.getByText(sessionName, { exact: false }).first().click()

    const composer = page.locator('[contenteditable="true"]').first()
    await expect(composer).toBeVisible()
    await composer.click()
    await composer.fill('Install the helper package globally.')
    await page.keyboard.press('Enter')

    // The model answers with a global install; the application must ask before running it.
    const request = await server.nextRequest(60_000)
    request.completeToolCall({ id: 'install', name: 'bash', arguments: { command: 'npm install -g left-pad' } })

    const deny = page.getByRole('button', { name: /拒绝|Deny/ })
    await expect(deny, 'A global install must ask the user before running').toBeVisible({ timeout: 60_000 })
    await expect(page.getByRole('button', { name: /允许|Allow/ })).toBeVisible()
    await expect(page.getByText('npm install -g left-pad').first()).toBeVisible()
    await deny.click()

    // The denial resolves the request; the command is never offered again for this turn.
    await expect(deny).toBeHidden({ timeout: 60_000 })
    await expect(page.getByRole('button', { name: /允许|Allow/ })).toHaveCount(0)
  } finally {
    // The isolated profile owns every row this test created, so only the loopback server must stop.
    await server.close()
  }
})
