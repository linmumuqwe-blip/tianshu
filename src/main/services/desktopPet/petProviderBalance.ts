import { providerService } from '@data/services/ProviderService'
import { loggerService } from '@logger'
import { findProviderBalanceSpec, PROVIDER_BALANCE_SPECS } from '@shared/data/presets/providerBalance'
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
 * Look up the account balance behind one provider's configured API key.
 *
 * The key is the one already stored under Settings → Model Providers, so nothing
 * has to be entered twice. Providers without a balance API report
 * `supported: false` and the caller shows their console link instead.
 */
export async function getProviderBalance(
  providerId: string,
  options: { refresh?: boolean } = {}
): Promise<ProviderBalanceView> {
  const spec = findProviderBalanceSpec(providerId)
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
 * Balances for every enabled provider that has an enabled key.
 *
 * One failing lookup never aborts the others; the failure is carried in that
 * entry's `balance` so the UI can show the reason per row.
 */
export async function listProviderBalances(options: { refresh?: boolean } = {}): Promise<ProviderBalanceView[]> {
  const providers = providerService.list({ enabled: true })
  const ids = new Set(providers.map((provider) => provider.id))
  // Keep ordering stable: user-configured providers first (their list order),
  // then any spec whose provider is enabled but absent from the list call.
  const targets = PROVIDER_BALANCE_SPECS.filter((spec) => ids.has(spec.providerId)).map((spec) => spec.providerId)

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
