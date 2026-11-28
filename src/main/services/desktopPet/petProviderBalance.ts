import { providerService } from '@data/services/ProviderService'
import { loggerService } from '@logger'
import {
  findProviderBalanceSpec,
  PROVIDER_BALANCE_SPECS,
  type ProviderBalanceSpec
} from '@shared/data/presets/providerBalance'
import type { ProviderBalanceApi, ProviderSettings } from '@shared/data/types/provider'
import type { PetWalletBalance, PetWalletUnit } from '@shared/ipc/schemas/desktopPet'

import { fetchBalanceAt } from './petBalanceFetch'

const logger = loggerService.withContext('PetProviderBalance')

/** Same freshness window as the wallet sources so both surfaces agree. */
const BALANCE_TTL_MS = 5 * 60_000

export interface ProviderBalanceView {
  providerId: string
  providerName: string
  supported: boolean
  unavailable: boolean
  consoleUrl: string
  currency: string
  unit: PetWalletUnit
  balance: PetWalletBalance | null
}

/** providerId → last answer. Kept in memory only: a balance is a live fact, not user data. */
const cache = new Map<string, PetWalletBalance>()
const inflight = new Map<string, Promise<PetWalletBalance>>()

function isFresh(providerId: string): boolean {
  const cached = cache.get(providerId)
  return Boolean(cached && Date.now() - cached.at <= BALANCE_TTL_MS)
}

/**
 * Turn a user-declared endpoint into the same shape the built-in specs use, so
 * one fetch path serves both. Returns `null` while the declaration is still
 * incomplete (the settings form allows saving a half-filled draft).
 */
function fromUserApi(providerId: string, api: ProviderBalanceApi): ProviderBalanceSpec | null {
  if (!api.url.trim() || !api.valuePath.trim()) return null
  return {
    providerId,
    method: api.method,
    url: api.url,
    headers: api.headers,
    valuePath: api.valuePath,
    subtractPath: api.subtractPath ?? '',
    currency: api.currency,
    unit: api.unit,
    // A self-declared endpoint has no console we could link to; the badge shows
    // the number itself instead of a fallback link.
    consoleUrl: ''
  }
}

/**
 * The endpoint to use for one provider.
 *
 * A user-declared endpoint always wins: vendors retire their APIs (SiliconFlow
 * did in 2026-08) and gateways have private ones, so the declaration is the only
 * thing that can keep the row working.
 */
function specFor(providerId: string): ProviderBalanceSpec | null {
  const declared = declaredApiOf(providerId)
  if (declared) {
    const custom = fromUserApi(providerId, declared)
    if (custom) return custom
  }
  return findProviderBalanceSpec(providerId) ?? null
}

function declaredApiOf(providerId: string): ProviderBalanceApi | null {
  return settingsOf(providerId)?.balance ?? null
}

function settingsOf(providerId: string): ProviderSettings | null {
  try {
    return providerService.list({}).find((provider) => provider.id === providerId)?.settings ?? null
  } catch (error) {
    logger.warn(`cannot read the settings of ${providerId}`, error as Error)
    return null
  }
}

/**
 * Look up the account balance behind one provider's configured API key.
 *
 * The key is the one already stored under Settings → Model Providers, so nothing
 * has to be entered twice. Providers without a usable balance API report
 * `supported: false` and the caller shows their console link instead.
 */
export async function getProviderBalance(
  providerId: string,
  options: { refresh?: boolean } = {}
): Promise<ProviderBalanceView> {
  const spec = specFor(providerId)
  if (!spec || spec.unavailable) {
    return {
      providerId,
      providerName: providerNameOf(providerId),
      supported: false,
      unavailable: Boolean(spec?.unavailable),
      consoleUrl: spec?.consoleUrl ?? '',
      currency: spec?.currency ?? 'CNY',
      unit: spec?.unit ?? 'amount',
      balance: null
    }
  }

  if (!options.refresh && isFresh(providerId)) {
    return { ...base(spec, providerId), balance: cache.get(providerId) ?? null }
  }

  const running = inflight.get(providerId)
  if (running) return { ...base(spec, providerId), balance: await running }

  const task = (async () => {
    const key = readApiKey(providerId)
    const balance = await fetchBalanceAt(spec, key)
    cache.set(providerId, balance)
    if (!balance.ok) logger.info(`balance lookup for ${providerId} failed: ${balance.code}`)
    return balance
  })()

  inflight.set(providerId, task)
  try {
    return { ...base(spec, providerId), balance: await task }
  } finally {
    inflight.delete(providerId)
  }
}

/**
 * Balances for every enabled provider that can answer one.
 *
 * That is the built-in specs plus any provider carrying a user-declared
 * endpoint. One failing lookup never aborts the others; the failure is carried
 * in that entry's `balance` so the UI can show the reason per row.
 */
export async function listProviderBalances(options: { refresh?: boolean } = {}): Promise<ProviderBalanceView[]> {
  const providers = providerService.list({ enabled: true })
  const ids = new Set(providers.map((provider) => provider.id))
  // Stable order: the built-in catalog first, then user-declared providers in
  // the order the provider list returns them.
  const targets = PROVIDER_BALANCE_SPECS.filter((spec) => ids.has(spec.providerId)).map((spec) => spec.providerId)
  for (const provider of providers) {
    if (targets.includes(provider.id)) continue
    if (provider.settings?.balance) targets.push(provider.id)
  }

  const results = await Promise.allSettled(targets.map((providerId) => getProviderBalance(providerId, options)))
  const entries: ProviderBalanceView[] = []
  results.forEach((result, index) => {
    const providerId = targets[index]
    if (result.status === 'fulfilled') {
      entries.push(result.value)
      return
    }
    logger.warn(`balance list dropped ${providerId}`, result.reason as Error)
  })
  return entries
}

function base(spec: { consoleUrl: string; currency: string; unit: PetWalletUnit }, providerId: string) {
  return {
    providerId,
    providerName: providerNameOf(providerId),
    supported: true,
    unavailable: false,
    consoleUrl: spec.consoleUrl,
    currency: spec.currency,
    unit: spec.unit
  }
}

function readApiKey(providerId: string): string | null {
  try {
    return providerService.getApiKeys(providerId, { enabled: true })[0]?.key ?? null
  } catch (error) {
    logger.warn(`cannot read the API key of ${providerId}`, error as Error)
    return null
  }
}

function providerNameOf(providerId: string): string {
  try {
    return providerService.list({}).find((provider) => provider.id === providerId)?.name ?? providerId
  } catch {
    return providerId
  }
}
