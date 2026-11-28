import { RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Tooltip } from '@cherrystudio/ui'
import { useProvider } from '@renderer/hooks/useProvider'
import { ipcApi } from '@renderer/ipc'
import type { PetWalletBalance } from '@shared/ipc/schemas/desktopPet'

/**
 * Failure reasons are written out one by one: the i18n unused-key check reads
 * literal dotted keys from the source, so a template-built key would look unused.
 */
const BALANCE_ERROR_KEYS: Record<string, string> = {
  no_key: 'settings.provider.balance.error.no_key',
  network: 'settings.provider.balance.error.network',
  http: 'settings.provider.balance.error.http',
  path: 'settings.provider.balance.error.path',
  value: 'settings.provider.balance.error.value',
  unknown: 'settings.provider.balance.error.unknown'
}

interface BalanceState {
  supported: boolean
  unavailable: boolean
  consoleUrl: string
  currency: string
  unit: 'amount' | 'token'
  balance: PetWalletBalance | null
}

/**
 * Account balance for the provider's configured key, shown next to its name in
 * Settings → Model Providers.
 *
 * The number is read from the vendor's own balance endpoint using the API key the
 * user already entered here — nothing has to be configured twice, and no key is
 * copied anywhere else. Clicking re-queries; providers without a balance API show
 * a console link instead of an invented number.
 */
export default function ProviderBalanceBadge({
  providerId,
  onConfigure
}: {
  providerId: string
  /** Opens the endpoint editor; without it an unsupported provider stays a plain label. */
  onConfigure?: () => void
}) {
  const { t, i18n } = useTranslation()
  const { provider } = useProvider(providerId)
  const [state, setState] = useState<BalanceState | null>(null)
  const [busy, setBusy] = useState(false)

  /**
   * The endpoint the row should query. Serialised so the effect below reacts to
   * an edit in the drawer — `settings` is rebuilt on every provider refresh, so
   * comparing the object itself would re-query on unrelated changes.
   */
  const declaration = JSON.stringify(provider?.settings?.balance ?? null)
  const loadedDeclaration = useRef<string | null>(null)

  const load = useCallback(
    async (refresh: boolean) => {
      setBusy(true)
      try {
        const next = await ipcApi.request(
          'provider.balance_get',
          refresh ? { providerId, refresh: true } : { providerId }
        )
        setState(next)
      } catch {
        setState(null)
      } finally {
        setBusy(false)
      }
    },
    [providerId]
  )

  useEffect(() => {
    // Saving the endpoint must show its result right away: the main process
    // caches an answer for five minutes, so a stale entry would otherwise keep
    // the old row (or the old failure) on screen.
    const changed = loadedDeclaration.current !== null && loadedDeclaration.current !== declaration
    loadedDeclaration.current = declaration
    void load(changed)
  }, [declaration, load])

  if (!state) return null

  if (!state.supported) {
    if (onConfigure && !state.unavailable) {
      // No usable API — offer the one thing that can make this row work instead
      // of leaving the user with a dead label.
      return (
        <Tooltip content={t('settings.provider.balance.configure_hint')}>
          <button
            type="button"
            onClick={onConfigure}
            className="shrink-0 rounded-md px-1.5 py-0.5 text-[11px] text-muted-foreground underline-offset-2 hover:bg-accent/40 hover:underline">
            {t('settings.provider.balance.configure')}
          </button>
        </Tooltip>
      )
    }
    if (state.consoleUrl) {
      return (
        <a
          href={state.consoleUrl}
          target="_blank"
          rel="noreferrer"
          className="shrink-0 text-[11px] text-muted-foreground underline-offset-2 hover:underline"
          title={t(state.unavailable ? 'settings.provider.balance.retired' : 'settings.provider.balance.unsupported')}>
          {t(
            state.unavailable
              ? 'settings.provider.balance.retired_short'
              : 'settings.provider.balance.unsupported_short'
          )}
        </a>
      )
    }
    return (
      <span className="shrink-0 text-[11px] text-muted-foreground" title={t('settings.provider.balance.unsupported')}>
        {t('settings.provider.balance.unsupported_short')}
      </span>
    )
  }

  const text = describeBalance(state, t, i18n.language)
  const failed = state.balance?.ok === false

  return (
    <Tooltip content={tooltipFor(state, t)}>
      <button
        type="button"
        onClick={() => void load(true)}
        className={`flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] tabular-nums hover:bg-accent/40 ${
          failed ? 'text-muted-foreground' : 'text-foreground'
        }`}>
        <span>{text}</span>
        <RefreshCw className={`size-3 opacity-50 ${busy ? 'animate-spin' : ''}`} aria-hidden />
      </button>
    </Tooltip>
  )
}

function describeBalance(state: BalanceState, t: (key: string) => string, locale: string): string {
  const balance = state.balance
  if (!balance) return t('settings.provider.balance.idle')
  if (!balance.ok) return t(BALANCE_ERROR_KEYS[balance.code] ?? BALANCE_ERROR_KEYS.unknown)
  if (state.unit === 'token') {
    return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(balance.value)} ${t('pet.wallet.token_suffix')}`
  }
  return formatCurrency(balance.value, state.currency, locale)
}

function tooltipFor(state: BalanceState, t: (key: string) => string): string {
  const balance = state.balance
  if (balance && !balance.ok) {
    const reason = t(BALANCE_ERROR_KEYS[balance.code] ?? BALANCE_ERROR_KEYS.unknown)
    return balance.detail ? `${reason}: ${balance.detail}` : reason
  }
  return t('settings.provider.balance.hint')
}

/** Money in the provider's own currency; an unknown ISO code must not blank the badge. */
function formatCurrency(value: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 2 }).format(value)
  } catch {
    return `${value.toFixed(2)} ${currency}`
  }
}
