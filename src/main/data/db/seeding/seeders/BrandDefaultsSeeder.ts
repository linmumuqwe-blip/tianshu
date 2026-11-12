import { and, eq, inArray, isNull } from 'drizzle-orm'

import { assistantTable } from '@data/db/schemas/assistant'
import { preferenceTable } from '@data/db/schemas/preference'
import { CHERRYAI_DEFAULT_UNIQUE_MODEL_ID } from '@shared/data/presets/cherryai'

import type { DbType, ISeeder } from '../../types'

const STOCK_EN = 'Cherry Assistant'
const STOCK_ZH = 'Cherry 助手'
const STOCK_ASSISTANT_NAMES = [STOCK_EN, STOCK_ZH]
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
 */
export class BrandDefaultsSeeder implements ISeeder {
  readonly name = 'brandDefaults'
  readonly version = '1'
  readonly description = 'Rebrand the stock default assistant and clear CherryAI default-model preferences'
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

        // 2. Any assistant still pinned to the CherryAI default model.
        tx.update(assistantTable)
          .set({ modelId: null })
          .where(and(isNull(assistantTable.deletedAt), eq(assistantTable.modelId, CHERRYAI_DEFAULT_UNIQUE_MODEL_ID)))
          .run()

        // 3. Default-model preferences pointing at the CherryAI model.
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
