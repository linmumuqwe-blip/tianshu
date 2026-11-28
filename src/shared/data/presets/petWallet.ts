/**
 * Built-in balance providers for the desktop pet wallet.
 *
 * A preset is only a *template*: picking one prefills the form in
 * Settings → Desktop Pet → Balance sources. Each source carries its own API key,
 * stored encrypted next to the wallet (see `src/main/services/desktopPet/petWallet.ts`).
 * The wallet never reads the keys configured under Settings → Model Providers, so a
 * build handed to someone else cannot leak the owner's provider keys.
 */

import type { PetWalletSourceInput } from '@shared/ipc/schemas/desktopPet'

/** `custom` means "no template"; the other ids map to a brand below. */
export type PetWalletPresetId = 'moonshot' | 'deepseek' | 'openrouter' | 'custom'

export type PetWalletMethod = 'GET' | 'POST'

/** What the number means: money, or a token allowance. */
export type PetWalletUnit = 'amount' | 'token'

export interface PetWalletHeader {
  name: string
  value: string
}

export interface PetWalletPreset {
  id: Exclude<PetWalletPresetId, 'custom'>
  /** Brand name; deliberately not translated. */
  name: string
  method: PetWalletMethod
  url: string
  headers: PetWalletHeader[]
  /** Dotted path to the remaining balance inside the JSON response. */
  valuePath: string
  /** Optional dotted path subtracted from `valuePath` (e.g. already-spent credits). */
  subtractPath: string
  currency: string
  unit: PetWalletUnit
  /** Example key shape, shown as the API key placeholder. */
  keyPlaceholder: string
}

/** Placeholder replaced with a source's own API key inside a header value. */
export const PET_WALLET_KEY_TOKEN = '{{key}}'

export const PET_WALLET_PRESETS: readonly PetWalletPreset[] = [
  {
    id: 'moonshot',
    name: 'Moonshot',
    method: 'GET',
    url: 'https://api.moonshot.cn/v1/users/me/balance',
    headers: [{ name: 'Authorization', value: 'Bearer {{key}}' }],
    valuePath: 'data.available_balance',
    subtractPath: '',
    currency: 'CNY',
    unit: 'amount',
    keyPlaceholder: 'sk-...'
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    method: 'GET',
    url: 'https://api.deepseek.com/user/balance',
    headers: [{ name: 'Authorization', value: 'Bearer {{key}}' }],
    // `balance_infos` is an array; the first entry is the account currency.
    valuePath: 'balance_infos.0.total_balance',
    subtractPath: '',
    currency: 'CNY',
    unit: 'amount',
    keyPlaceholder: 'sk-...'
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    method: 'GET',
    url: 'https://openrouter.ai/api/v1/credits',
    headers: [{ name: 'Authorization', value: 'Bearer {{key}}' }],
    // Credits are reported as lifetime total plus what was already spent: the
    // remaining balance is the difference, hence `subtractPath`.
    valuePath: 'data.total_credits',
    subtractPath: 'data.total_usage',
    currency: 'USD',
    unit: 'amount',
    keyPlaceholder: 'sk-or-...'
  }
]

/** Currencies offered in the form; free text is still accepted by the service. */
export const PET_WALLET_CURRENCIES = ['CNY', 'USD', 'EUR', 'JPY', 'GBP', 'HKD', 'TWD'] as const

export function findPetWalletPreset(id: PetWalletPresetId | string): PetWalletPreset | null {
  return PET_WALLET_PRESETS.find((preset) => preset.id === id) ?? null
}

/** Header list → the `Name: Value` block edited as one textarea. */
export function formatPetWalletHeaders(headers: readonly PetWalletHeader[]): string {
  return headers.map((header) => `${header.name}: ${header.value}`).join('\n')
}

/**
 * `Name: Value` block → header list. Blank lines are dropped and a line without a
 * colon is kept as a name with an empty value, so a half-typed block survives a save
 * attempt instead of silently losing text.
 */
export function parsePetWalletHeaders(text: string): PetWalletHeader[] {
  return text
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const separator = line.indexOf(':')
      if (separator < 0) return { name: line, value: '' }
      return { name: line.slice(0, separator).trim(), value: line.slice(separator + 1).trim() }
    })
    .filter((header) => header.name.length > 0)
}

/**
 * Form seed for a brand-new source with no template. `{{key}}` is pre-filled
 * because a bearer token is by far the common case.
 */
export function customWalletSourceInput(): PetWalletSourceInput {
  return {
    preset: 'custom',
    name: '',
    method: 'GET',
    url: '',
    headers: [{ name: 'Authorization', value: 'Bearer {{key}}' }],
    valuePath: '',
    subtractPath: '',
    currency: 'CNY',
    unit: 'amount'
  }
}

/** Form seed for one of the built-in brands, or null for an unknown id. */
export function presetWalletSourceInput(presetId: PetWalletPresetId): PetWalletSourceInput | null {
  const preset = findPetWalletPreset(presetId)
  if (!preset) return null
  return {
    preset: preset.id,
    name: preset.name,
    method: preset.method,
    url: preset.url,
    headers: preset.headers.map((header) => ({ ...header })),
    valuePath: preset.valuePath,
    subtractPath: preset.subtractPath,
    currency: preset.currency,
    unit: preset.unit
  }
}
