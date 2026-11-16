import { and, eq, inArray, isNull, like } from 'drizzle-orm'

import { agentTable } from '@data/db/schemas/agent'
import { assistantTable } from '@data/db/schemas/assistant'
import { knowledgeBaseTable } from '@data/db/schemas/knowledge'
import { preferenceTable } from '@data/db/schemas/preference'
import { userModelTable } from '@data/db/schemas/userModel'
import { userProviderTable } from '@data/db/schemas/userProvider'
import {
  CHERRY_CLOUD_PROVIDER_ID,
  CHERRYAI_DEFAULT_UNIQUE_MODEL_ID,
  CHERRYAI_PROVIDER_ID
} from '@shared/data/presets/cherryai'
import { isUpstreamNetworkDisabled } from '@shared/utils/privateBuild'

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
/** Model ids owned by upstream-managed Cherry providers (see `@shared/data/presets/cherryai`). */
const MANAGED_MODEL_ID_PREFIXES = [`${CHERRYAI_PROVIDER_ID}::`, `${CHERRY_CLOUD_PROVIDER_ID}::`] as const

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
  readonly version = '3'
  readonly description =
    'Rebrand the stock default assistant and built-in assistant Agent, clear CherryAI default-model preferences, and drop managed Cherry providers in private builds'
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

        // 5. Private builds: the fork ships no seeder for the managed Cherry providers or their
        //    default model, but rows written by an upstream-bound build survive an upgrade. They
        //    cannot sign a request here, so every chat that falls back to `cherryai::qwen` dies with
        //    "CherryAI client secret is not configured". Removing the rows also clears agent/assistant
        //    bindings through their `onDelete: set null` foreign keys.
        if (isUpstreamNetworkDisabled()) {
          tx.update(agentTable)
            .set({ model: null })
            .where(like(agentTable.model, `${CHERRYAI_PROVIDER_ID}::%`))
            .run()
          tx.update(agentTable)
            .set({ planModel: null })
            .where(like(agentTable.planModel, `${CHERRYAI_PROVIDER_ID}::%`))
            .run()
          tx.update(agentTable)
            .set({ smallModel: null })
            .where(like(agentTable.smallModel, `${CHERRYAI_PROVIDER_ID}::%`))
            .run()

          // `preference.value` is a JSON column: the driver stores the model id as a *quoted* string
          // ('"cherryai::qwen"'), so a SQL `LIKE 'cherryai%'` never matches. Read and filter instead.
          const stalePreferences = tx
            .select({ key: preferenceTable.key, value: preferenceTable.value })
            .from(preferenceTable)
            .where(
              and(
                eq(preferenceTable.scope, 'default'),
                inArray(preferenceTable.key, [...DEFAULT_MODEL_PREFERENCE_KEYS])
              )
            )
            .all()
          for (const preference of stalePreferences) {
            const current = typeof preference.value === 'string' ? preference.value : null
            if (!current) continue
            if (!MANAGED_MODEL_ID_PREFIXES.some((prefix) => current.startsWith(prefix))) continue
            tx.update(preferenceTable)
              .set({ value: null })
              .where(and(eq(preferenceTable.scope, 'default'), eq(preferenceTable.key, preference.key)))
              .run()
          }

          const managedModelIds = tx
            .select({ id: userModelTable.id })
            .from(userModelTable)
            .where(inArray(userModelTable.providerId, [CHERRYAI_PROVIDER_ID, CHERRY_CLOUD_PROVIDER_ID]))
            .all()
            .map((row) => row.id)

          // `knowledge_base.embedding_model_id` has no ON DELETE action, so a knowledge base pinned to
          // a removed model would abort the delete below with a foreign-key error. `dimensions` must go
          // with it: `knowledge_base_status_error_check` only allows a completed base to have both set
          // or both empty.
          if (managedModelIds.length > 0) {
            tx.update(knowledgeBaseTable)
              .set({ embeddingModelId: null, dimensions: null })
              .where(inArray(knowledgeBaseTable.embeddingModelId, managedModelIds))
              .run()
            tx.update(knowledgeBaseTable)
              .set({ rerankModelId: null })
              .where(inArray(knowledgeBaseTable.rerankModelId, managedModelIds))
              .run()
          }

          tx.delete(userModelTable).where(eq(userModelTable.providerId, CHERRYAI_PROVIDER_ID)).run()
          tx.delete(userModelTable).where(eq(userModelTable.providerId, CHERRY_CLOUD_PROVIDER_ID)).run()
          tx.delete(userProviderTable).where(eq(userProviderTable.providerId, CHERRYAI_PROVIDER_ID)).run()
          tx.delete(userProviderTable).where(eq(userProviderTable.providerId, CHERRY_CLOUD_PROVIDER_ID)).run()
        }
      },
      { behavior: 'immediate' }
    )
  }
}
