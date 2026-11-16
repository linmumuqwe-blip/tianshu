import { setupTestDatabase } from '@test-helpers/db'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'

import { agentTable } from '@data/db/schemas/agent'
import { assistantTable } from '@data/db/schemas/assistant'
import { knowledgeBaseTable } from '@data/db/schemas/knowledge'
import { preferenceTable } from '@data/db/schemas/preference'
import { userModelTable } from '@data/db/schemas/userModel'
import { userProviderTable } from '@data/db/schemas/userProvider'
import { BrandDefaultsSeeder } from '@data/db/seeding/seeders/BrandDefaultsSeeder'
import { generateOrderKeyBetween } from '@data/services/utils/orderKey'
import {
  CHERRY_CLOUD_PROVIDER_ID,
  CHERRYAI_DEFAULT_MODEL_ID,
  CHERRYAI_DEFAULT_UNIQUE_MODEL_ID,
  CHERRYAI_PROVIDER_ID
} from '@shared/data/presets/cherryai'
import { DEFAULT_ASSISTANT_SETTINGS } from '@shared/data/types/assistant'

/**
 * The seeder behaves differently in a private build (rows removed) than against an upstream-bound
 * profile (rows only detached). The flag is read once per run through this hoisted switch so a single
 * suite can exercise both paths.
 */
const buildFlags = vi.hoisted(() => ({ privateBuild: false }))
vi.mock('@shared/utils/privateBuild', () => ({
  PRIVATE_BUILD: false,
  isUpstreamNetworkDisabled: () => buildFlags.privateBuild
}))

const insertAssistant = (dbh: ReturnType<typeof setupTestDatabase>, name: string, modelId: string | null = null) =>
  dbh.db.insert(assistantTable).values({
    id: `${Math.random().toString(16).slice(2, 10)}-1111-4111-8111-111111111111`,
    name,
    emoji: '🧭',
    settings: DEFAULT_ASSISTANT_SETTINGS,
    modelId,
    orderKey: generateOrderKeyBetween(null, null)
  })

describe('BrandDefaultsSeeder', () => {
  const dbh = setupTestDatabase()

  const insertAgent = (name: string, configuration: Record<string, unknown>) =>
    dbh.db.insert(agentTable).values({
      id: `${Math.random().toString(16).slice(2, 10)}-2222-4222-8222-222222222222`,
      type: 'claude-code',
      name,
      instructions: '',
      orderKey: 'a0',
      configuration
    })

  // The managed CherryAI rows are the FK targets an upstream-bound profile carries. They are written
  // here directly because the fork no longer ships a seeder that creates them.
  const seedCherryAiProviderAndModel = (providerId: string = CHERRYAI_PROVIDER_ID) => {
    dbh.db
      .insert(userProviderTable)
      .values({
        providerId,
        name: 'CherryAI',
        isEnabled: true,
        orderKey: generateOrderKeyBetween(null, null)
      })
      .onConflictDoNothing()
      .run()
    dbh.db
      .insert(userModelTable)
      .values({
        id: providerId === CHERRYAI_PROVIDER_ID ? CHERRYAI_DEFAULT_UNIQUE_MODEL_ID : `${providerId}::qwen`,
        providerId,
        modelId: CHERRYAI_DEFAULT_MODEL_ID,
        presetModelId: CHERRYAI_DEFAULT_MODEL_ID,
        isEnabled: true,
        orderKey: generateOrderKeyBetween(null, null)
      })
      .onConflictDoNothing()
      .run()
  }

  it('rebrands the stock Chinese assistant and unbinds the CherryAI model', async () => {
    seedCherryAiProviderAndModel()
    await insertAssistant(dbh, 'Cherry 助手', CHERRYAI_DEFAULT_UNIQUE_MODEL_ID)

    new BrandDefaultsSeeder().run(dbh.db)

    const [assistant] = await dbh.db.select().from(assistantTable).limit(1)
    expect(assistant).toMatchObject({ name: '天枢助手', modelId: null })
  })

  it('rebrands the stock English assistant', async () => {
    await insertAssistant(dbh, 'Cherry Assistant')

    new BrandDefaultsSeeder().run(dbh.db)

    const [assistant] = await dbh.db.select().from(assistantTable).limit(1)
    expect(assistant?.name).toBe('Tianshu Assistant')
  })

  it('leaves a user-renamed assistant name untouched but still detaches the CherryAI model', async () => {
    seedCherryAiProviderAndModel()
    await insertAssistant(dbh, '我的助手', CHERRYAI_DEFAULT_UNIQUE_MODEL_ID)

    new BrandDefaultsSeeder().run(dbh.db)

    const [assistant] = await dbh.db.select().from(assistantTable).limit(1)
    expect(assistant).toMatchObject({ name: '我的助手', modelId: null })
  })

  it('rebrands the stock built-in assistant Agent row and its cherry avatar', async () => {
    await insertAgent('Cherry 小助手', { builtin_role: 'assistant', avatar: '🍒', permission_mode: 'acceptEdits' })

    new BrandDefaultsSeeder().run(dbh.db)

    const [agent] = await dbh.db.select().from(agentTable).limit(1)
    expect(agent?.name).toBe('天枢助手')
    expect(agent?.configuration).toMatchObject({
      builtin_role: 'assistant',
      avatar: '🧭',
      permission_mode: 'acceptEdits'
    })
  })

  it('rebrands the stock English built-in assistant Agent to the English name', async () => {
    await insertAgent('Cherry Assistant', { builtin_role: 'assistant', avatar: '🍒' })

    new BrandDefaultsSeeder().run(dbh.db)

    const [agent] = await dbh.db.select().from(agentTable).limit(1)
    expect(agent?.name).toBe('Tianshu Assistant')
  })

  it('keeps a user-renamed built-in assistant Agent name and only swaps the stock avatar', async () => {
    await insertAgent('我的小助手', { builtin_role: 'assistant', avatar: '🍒' })

    new BrandDefaultsSeeder().run(dbh.db)

    const [agent] = await dbh.db.select().from(agentTable).limit(1)
    expect(agent?.name).toBe('我的小助手')
    expect(agent?.configuration).toMatchObject({ avatar: '🧭' })
  })

  it('leaves ordinary Agents and already-rebranded assistants untouched', async () => {
    await insertAgent('Cherry 小助手', { avatar: '🍒' })
    await insertAgent('天枢助手', { builtin_role: 'assistant', avatar: '🧭' })

    new BrandDefaultsSeeder().run(dbh.db)

    const names = (await dbh.db.select().from(agentTable)).map((agent) => agent.name).sort()
    expect(names).toEqual(['Cherry 小助手', '天枢助手'])
  })

  it('clears default-model preferences that point at the CherryAI model', async () => {
    for (const key of ['chat.default_model_id', 'feature.quick_assistant.model_id', 'feature.translate.model_id']) {
      await dbh.db.insert(preferenceTable).values({ scope: 'default', key, value: CHERRYAI_DEFAULT_UNIQUE_MODEL_ID })
    }
    await dbh.db.insert(preferenceTable).values({ scope: 'default', key: 'ui.sidebar_shortcut', value: [] })

    new BrandDefaultsSeeder().run(dbh.db)

    const cleared = await dbh.db
      .select()
      .from(preferenceTable)
      .where(eq(preferenceTable.value, CHERRYAI_DEFAULT_UNIQUE_MODEL_ID))
    expect(cleared).toHaveLength(0)

    const [sidebar] = await dbh.db
      .select()
      .from(preferenceTable)
      .where(and(eq(preferenceTable.scope, 'default'), eq(preferenceTable.key, 'ui.sidebar_shortcut')))
    expect(sidebar).toBeDefined()
  })

  describe('in a private build', () => {
    const clearCherryAiRows = () => {
      dbh.db.delete(userModelTable).where(eq(userModelTable.providerId, CHERRYAI_PROVIDER_ID)).run()
      dbh.db.delete(userModelTable).where(eq(userModelTable.providerId, CHERRY_CLOUD_PROVIDER_ID)).run()
      dbh.db.delete(userProviderTable).where(eq(userProviderTable.providerId, CHERRYAI_PROVIDER_ID)).run()
      dbh.db.delete(userProviderTable).where(eq(userProviderTable.providerId, CHERRY_CLOUD_PROVIDER_ID)).run()
      dbh.db
        .delete(preferenceTable)
        .where(and(eq(preferenceTable.scope, 'default')))
        .run()
    }

    it('removes the managed Cherry providers, their models, and every binding left pointing at them', async () => {
      buildFlags.privateBuild = true
      try {
        clearCherryAiRows()
        seedCherryAiProviderAndModel(CHERRYAI_PROVIDER_ID)
        seedCherryAiProviderAndModel(CHERRY_CLOUD_PROVIDER_ID)
        dbh.db
          .insert(agentTable)
          .values({
            id: 'aaaa1111-2222-4333-8444-555566667777',
            type: 'claude-code',
            name: 'bound agent',
            instructions: '',
            orderKey: 'a0',
            configuration: {},
            model: CHERRYAI_DEFAULT_UNIQUE_MODEL_ID
          })
          .run()
        dbh.db
          .insert(preferenceTable)
          .values({ scope: 'default', key: 'chat.default_model_id', value: CHERRYAI_DEFAULT_UNIQUE_MODEL_ID })
          .run()
        // A second managed family, to cover the prefix filter (the JSON column stores a *quoted*
        // string, which a SQL `LIKE 'cherryai%'` would never match).
        dbh.db
          .insert(preferenceTable)
          .values({ scope: 'default', key: 'feature.quick_assistant.model_id', value: 'cherryai-subscription::sonnet' })
          .run()
        // A knowledge base pinned to a managed model: `embedding_model_id` has no ON DELETE action,
        // so removing the model without unbinding would abort the whole transaction.
        dbh.db
          .insert(knowledgeBaseTable)
          .values({
            id: 'bbbb1111-2222-4333-8444-555566667777',
            name: 'pinned base',
            orderKey: generateOrderKeyBetween(null, null),
            status: 'completed',
            chunkSize: 1000,
            chunkOverlap: 0,
            embeddingModelId: CHERRYAI_DEFAULT_UNIQUE_MODEL_ID,
            dimensions: 1024,
            rerankModelId: CHERRYAI_DEFAULT_UNIQUE_MODEL_ID
          })
          .run()

        new BrandDefaultsSeeder().run(dbh.db)

        const providers = await dbh.db.select().from(userProviderTable)
        expect(providers.map((row) => row.providerId)).not.toContain(CHERRYAI_PROVIDER_ID)
        expect(providers.map((row) => row.providerId)).not.toContain(CHERRY_CLOUD_PROVIDER_ID)

        const models = await dbh.db.select().from(userModelTable)
        expect(models.map((row) => row.id)).not.toContain(CHERRYAI_DEFAULT_UNIQUE_MODEL_ID)

        const [agent] = await dbh.db
          .select()
          .from(agentTable)
          .where(eq(agentTable.id, 'aaaa1111-2222-4333-8444-555566667777'))
        expect(agent?.model).toBeNull()

        const [preference] = await dbh.db
          .select()
          .from(preferenceTable)
          .where(and(eq(preferenceTable.scope, 'default'), eq(preferenceTable.key, 'chat.default_model_id')))
        expect(preference?.value).toBeNull()

        const [quickPreference] = await dbh.db
          .select()
          .from(preferenceTable)
          .where(and(eq(preferenceTable.scope, 'default'), eq(preferenceTable.key, 'feature.quick_assistant.model_id')))
        expect(quickPreference?.value).toBeNull()

        const [base] = await dbh.db
          .select()
          .from(knowledgeBaseTable)
          .where(eq(knowledgeBaseTable.id, 'bbbb1111-2222-4333-8444-555566667777'))
        expect(base?.embeddingModelId).toBeNull()
        expect(base?.dimensions).toBeNull()
        expect(base?.rerankModelId).toBeNull()
      } finally {
        buildFlags.privateBuild = false
      }
    })

    it('keeps untouched providers and models', async () => {
      buildFlags.privateBuild = true
      try {
        clearCherryAiRows()
        dbh.db
          .insert(userProviderTable)
          .values({
            providerId: 'deepseek',
            name: 'deepseek',
            isEnabled: true,
            orderKey: generateOrderKeyBetween(null, null)
          })
          .onConflictDoNothing()
          .run()
        dbh.db
          .insert(userModelTable)
          .values({
            id: 'deepseek::deepseek-chat',
            providerId: 'deepseek',
            modelId: 'deepseek-chat',
            presetModelId: 'deepseek-chat',
            isEnabled: true,
            orderKey: generateOrderKeyBetween(null, null)
          })
          .onConflictDoNothing()
          .run()

        new BrandDefaultsSeeder().run(dbh.db)

        const models = await dbh.db.select().from(userModelTable)
        expect(models.map((row) => row.id)).toContain('deepseek::deepseek-chat')
      } finally {
        buildFlags.privateBuild = false
      }
    })
  })
})
