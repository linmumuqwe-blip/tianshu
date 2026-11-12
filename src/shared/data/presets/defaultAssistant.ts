import { DEFAULT_ASSISTANT_SETTINGS } from '@shared/data/types/assistant'

export const DEFAULT_ASSISTANT_NAME = 'Tianshu Assistant' as const
export const DEFAULT_ASSISTANT_EMOJI = '🧭' as const
export const DEFAULT_ASSISTANT_PROMPT = '' as const

export function getDefaultAssistantNameForLocale(locale?: string | null): string {
  return locale?.toLowerCase().startsWith('zh') ? '天枢助手' : DEFAULT_ASSISTANT_NAME
}

/**
 * The seeded default assistant is branded for this fork and starts without a model: upstream binds
 * it to the CherryAI default model, which only exists to reach a Cherry-hosted endpoint.
 */
export const DEFAULT_ASSISTANT_SEED = {
  name: DEFAULT_ASSISTANT_NAME,
  emoji: DEFAULT_ASSISTANT_EMOJI,
  prompt: DEFAULT_ASSISTANT_PROMPT,
  description: '',
  modelId: null,
  settings: DEFAULT_ASSISTANT_SETTINGS
} as const
