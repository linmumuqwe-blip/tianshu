import { setupTestDatabase } from '@test-helpers/db'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'

import { agentTable } from '@data/db/schemas/agent'
import { assistantTable } from '@data/db/schemas/assistant'
import { preferenceTable } from '@data/db/schemas/preference'
import { BrandDefaultsSeeder } from '@data/db/seeding/seeders/BrandDefaultsSeeder'
import { CherryAiDefaultModelSeeder } from '@data/db/seeding/seeders/cherryaiDefaultModelSeeder'
import { generateOrderKeyBetween } from '@data/services/utils/orderKey'
import { CHERRYAI_DEFAULT_UNIQUE_MODEL_ID } from '@shared/data/presets/cherryai'
import { DEFAULT_ASSISTANT_SETTINGS } from '@shared/data/types/assistant'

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

  // The CherryAI model row is the FK target that upstream-bound assistants reference.
  const seedCherryAiModel = () => new CherryAiDefaultModelSeeder().run(dbh.db)

  it('rebrands the stock Chinese assistant and unbinds the CherryAI model', async () => {
    seedCherryAiModel()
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
    seedCherryAiModel()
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
})
