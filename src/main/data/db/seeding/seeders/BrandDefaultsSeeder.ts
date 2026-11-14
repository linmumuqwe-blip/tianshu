import { and, eq, inArray, isNull } from 'drizzle-orm'

import { agentTable } from '@data/db/schemas/agent'
import { assistantTable } from '@data/db/schemas/assistant'
import { preferenceTable } from '@data/db/schemas/preference'
import { CHERRYAI_DEFAULT_UNIQUE_MODEL_ID } from '@shared/data/presets/cherryai'

import type { DbType, ISeeder } from '../../types'

const STOCK_EN = 'Cherry Assistant'
const STOCK_ZH = 'Cherry 助手'
const STOCK_ASSISTANT_NAMES = [STOCK_EN, STOCK_ZH]

/** Names the bundled assistant Agent shipped with before the fork renamed it. */
const STOCK_BUILTIN_AGENT_NAMES = ['Cherry 小助手', STOCK_EN, STOCK_ZH]
const STOCK_BUILTIN_AGENT_AVATAR = '🍒'
const REBRANDED_AGENT_NAME_ZH = '天枢助手'
const REBRANDED_AGENT_NAME_EN = 'Tianshu Assistant'
const REBRANDED_AGENT_AVATAR = '🧭'
const CJK_PATTERN = /[\u3400-\u9fff]/
const DEFAULT_MODEL_PREFERENCE_KEYS = [
  'chat.default_model_id',
  'feature.quick_assistant.model_id',
  'feature.translate.model_id'
] as const

/**
 * Stock upstream seeds a Cherry-branded default assistant, a CherryAI provider/model pair and three
 * default-model preferences that point at that model. This fork reaches no Cherry-hosted endpoint,
 * so every one of those references made product features (topic naming, prompt polish, quick
 * assistant, translate) fail with "CherryAI client secret is not configured".
 *
 * The seeder rebrands the assistant, unbinds it and clears the CherryAI default-model preferences.
 * It only touches rows that still carry the stock values, so user choices survive.
 *
 * v2 additionally rebrands the bundled assistant Agent row (`builtin_role: 'assistant'`), whose name
 * and 🍒 avatar are copied into the database once and never refreshed from the bundle afterwards —
 * without this, every existing install kept opening a Cherry-branded Agent.
 */
export class BrandDefaultsSeeder implements ISeeder {
  readonly name = 'brandDefaults'
  readonly version = '2'
  readonly description =
    'Rebrand the stock default assistant and built-in assistant Agent, and clear CherryAI default-model preferences'
  readonly executionPolicy = 'run-on-change' as const

  run(db: DbType): void {
    db.transaction(
      (tx) => {
        // 1. The stock assistant row.
        const assistants = tx
          .select({ id: assistantTable.id, name: assistantTable.name })
          .from(assistantTable)
          .where(and(isNull(assistantTable.deletedAt), inArray(assistantTable.name, STOCK_ASSISTANT_NAMES)))
          .all()

        for (const assistant of assistants) {
          tx.update(assistantTable)
            .set({ name: assistant.name === STOCK_ZH ? '天枢助手' : 'Tianshu Assistant', modelId: null })
            .where(eq(assistantTable.id, assistant.id))
            .run()
        }

        // 2. The bundled assistant Agent row: `ensureBuiltinAgent` returns an existing row as-is, so
        // a stock name/avatar written by an earlier build would otherwise survive forever.
        const agents = tx
          .select({ id: agentTable.id, name: agentTable.name, configuration: agentTable.configuration })
          .from(agentTable)
          .where(isNull(agentTable.deletedAt))
          .all()

        for (const agent of agents) {
          if (agent.configuration?.builtin_role !== 'assistant') continue

          const stockName = STOCK_BUILTIN_AGENT_NAMES.includes(agent.name)
          const stockAvatar = agent.configuration.avatar === STOCK_BUILTIN_AGENT_AVATAR
          if (!stockName && !stockAvatar) continue

          const nextName = stockName
            ? CJK_PATTERN.test(agent.name)
              ? REBRANDED_AGENT_NAME_ZH
              : REBRANDED_AGENT_NAME_EN
            : agent.name

          tx.update(agentTable)
            .set({
              name: nextName,
              configuration: stockAvatar
                ? { ...agent.configuration, avatar: REBRANDED_AGENT_AVATAR }
                : agent.configuration
            })
            .where(eq(agentTable.id, agent.id))
            .run()
        }

        // 3. Any assistant still pinned to the CherryAI default model.
        tx.update(assistantTable)
          .set({ modelId: null })
          .where(and(isNull(assistantTable.deletedAt), eq(assistantTable.modelId, CHERRYAI_DEFAULT_UNIQUE_MODEL_ID)))
          .run()

        // 4. Default-model preferences pointing at the CherryAI model.
        tx.update(preferenceTable)
          .set({ value: null })
          .where(
            and(
              eq(preferenceTable.scope, 'default'),
              inArray(preferenceTable.key, [...DEFAULT_MODEL_PREFERENCE_KEYS]),
              eq(preferenceTable.value, CHERRYAI_DEFAULT_UNIQUE_MODEL_ID)
            )
          )
          .run()
      },
      { behavior: 'immediate' }
    )
  }
}
