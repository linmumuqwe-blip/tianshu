import type React from 'react'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { InfoTooltip, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@cherrystudio/ui'
import { SettingDivider, SettingGroup, SettingRowTitle, SettingTitle } from '@renderer/components/SettingsPrimitives'
import { ipcApi } from '@renderer/ipc'
import type { ThemeMode } from '@shared/data/preference/preferenceTypes'
import {
  customWalletSourceInput,
  formatPetWalletHeaders,
  PET_WALLET_CURRENCIES,
  PET_WALLET_PRESETS,
  parsePetWalletHeaders,
  presetWalletSourceInput
} from '@shared/data/presets/petWallet'
import type {
  PetWalletBalance,
  PetWalletMethod,
  PetWalletPresetId,
  PetWalletSourceInput,
  PetWalletSourceView,
  PetWalletUnit
} from '@shared/ipc/schemas/desktopPet'

/** Editable copy of one source. Headers stay a text block so the form is one field per concept. */
type WalletDraft = PetWalletSourceInput & { headersText: string; hasKey: boolean }

const EMPTY_DRAFT: WalletDraft = {
  ...customWalletSourceInput(),
  headersText: 'Authorization: Bearer {{key}}',
  hasKey: false
}

function toDraft(source: PetWalletSourceView): WalletDraft {
  return {
    id: source.id,
    preset: source.preset,
    name: source.name,
    method: source.method,
    url: source.url,
    headers: source.headers,
    headersText: formatPetWalletHeaders(source.headers),
    valuePath: source.valuePath,
    subtractPath: source.subtractPath,
    currency: source.currency,
    unit: source.unit,
    hasKey: source.hasKey,
    apiKey: ''
  }
}

/** Failure reasons, spelled out so the i18n unused-key check sees every literal. */
const WALLET_ERROR_KEYS: Record<string, string> = {
  no_key: 'pet.wallet.error.no_key',
  network: 'pet.wallet.error.network',
  http: 'pet.wallet.error.http',
  path: 'pet.wallet.error.path',
  value: 'pet.wallet.error.value',
  unknown: 'pet.wallet.error.unknown'
}

interface Props {
  theme: ThemeMode
}

/**
 * Wallet section of Settings → Desktop Pet: the list of balance sources plus an
 * editor. Each source keeps its own API key (encrypted in the main process), and
 * nothing here reads the keys configured under Model Providers.
 */
const DesktopPetWalletSettings: React.FC<Props> = ({ theme }) => {
  const { t, i18n } = useTranslation()
  const [sources, setSources] = useState<PetWalletSourceView[]>([])
  const [draft, setDraft] = useState<WalletDraft | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  const reload = useCallback(async () => {
    try {
      const listed = await ipcApi.request('desktop_pet.wallet_list')
      setSources(listed.sources)
    } catch {
      setMessage({ tone: 'error', text: t('settings.desktopPet.wallet_save_failed') })
    }
  }, [t])

  useEffect(() => {
    void reload()
  }, [reload])

  const patch = (changes: Partial<WalletDraft>) => {
    setDraft((current) => (current ? { ...current, ...changes } : current))
  }

  /** Picking a template replaces the technical fields; the name stays editable. */
  const applyPreset = (preset: PetWalletPresetId) => {
    if (preset === 'custom') {
      setDraft((current) => ({
        ...(current ?? EMPTY_DRAFT),
        preset: 'custom',
        method: 'GET',
        url: '',
        headers: [{ name: 'Authorization', value: 'Bearer {{key}}' }],
        headersText: 'Authorization: Bearer {{key}}',
        valuePath: '',
        subtractPath: ''
      }))
      return
    }
    const presetInput = presetWalletSourceInput(preset)
    if (!presetInput) return
    setDraft((current) => ({
      ...(current ?? EMPTY_DRAFT),
      ...presetInput,
      id: current?.id,
      hasKey: current?.hasKey ?? false,
      apiKey: current?.apiKey ?? '',
      headersText: formatPetWalletHeaders(presetInput.headers)
    }))
  }

  const handleSave = async () => {
    if (!draft) return
    const payload: PetWalletSourceInput = {
      id: draft.id,
      preset: draft.preset,
      name: draft.name,
      method: draft.method,
      url: draft.url,
      headers: parsePetWalletHeaders(draft.headersText),
      valuePath: draft.valuePath,
      subtractPath: draft.subtractPath,
      currency: draft.currency,
      unit: draft.unit,
      apiKey: draft.apiKey?.trim() ? draft.apiKey.trim() : undefined
    }
    try {
      const { source } = await ipcApi.request('desktop_pet.wallet_save', payload)
      setSources((current) => {
        const others = current.filter((item) => item.id !== source.id)
        return [...others, source]
      })
      setDraft(null)
      setMessage({ tone: 'ok', text: t('settings.desktopPet.wallet_saved') })
    } catch (error) {
      const reason = error instanceof Error ? error.message : ''
      setMessage({
        tone: 'error',
        text: reason.includes('encryption_unavailable')
          ? t('settings.desktopPet.wallet_encryption_unavailable')
          : t('settings.desktopPet.wallet_save_failed')
      })
    }
  }

  const handleDelete = async (id: string) => {
    try {
      await ipcApi.request('desktop_pet.wallet_delete', { id })
      setSources((current) => current.filter((item) => item.id !== id))
      if (draft?.id === id) setDraft(null)
    } catch {
      setMessage({ tone: 'error', text: t('settings.desktopPet.wallet_save_failed') })
    }
  }

  const handleRefresh = async (id: string) => {
    setBusyId(id)
    try {
      const { source } = await ipcApi.request('desktop_pet.wallet_refresh', { id })
      setSources((current) => current.map((item) => (item.id === id ? source : item)))
    } catch {
      setMessage({ tone: 'error', text: t('settings.desktopPet.wallet_save_failed') })
    } finally {
      setBusyId(null)
    }
  }

  const balanceText = (balance: PetWalletBalance | null, source: PetWalletSourceView): string => {
    if (!balance) return t('settings.desktopPet.wallet_no_key')
    if (!balance.ok) return t(WALLET_ERROR_KEYS[balance.code] ?? WALLET_ERROR_KEYS.unknown)
    const formatted =
      source.unit === 'token'
        ? `${new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 0 }).format(balance.value)} ${t('pet.wallet.token_suffix')}`
        : formatCurrency(balance.value, source.currency, i18n.language)
    return `${formatted} · ${new Date(balance.at).toLocaleTimeString(i18n.language)}`
  }

  const presetOptions: { value: PetWalletPresetId; label: string }[] = [
    ...PET_WALLET_PRESETS.map((preset) => ({ value: preset.id as PetWalletPresetId, label: preset.name })),
    { value: 'custom', label: t('settings.desktopPet.wallet_preset_custom') }
  ]

  return (
    <SettingGroup theme={theme}>
      <SettingTitle>{t('settings.desktopPet.wallet_title')}</SettingTitle>
      <SettingDivider />
      <div className="flex flex-col gap-2 px-4 py-2">
        <span className="text-xs text-muted-foreground">{t('settings.desktopPet.wallet_provider_hint')}</span>
        <SettingRowTitle className="flex items-center gap-1">
          <span>{t('settings.desktopPet.wallet_hint')}</span>
          <InfoTooltip
            content={t('settings.desktopPet.wallet_key_hint')}
            placement="right"
            iconProps={{ className: 'cursor-pointer' }}
          />
        </SettingRowTitle>

        {sources.length === 0 && (
          <span className="text-xs text-muted-foreground">{t('settings.desktopPet.wallet_empty')}</span>
        )}

        {sources.map((source) => (
          <div
            key={source.id}
            className="flex items-center justify-between gap-2 rounded-md border border-border px-3 py-2">
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-sm">{source.name}</span>
              <span className="truncate text-xs text-muted-foreground">
                {source.hasKey ? balanceText(source.last, source) : t('settings.desktopPet.wallet_no_key')}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                className="rounded-md border border-border px-2 py-1 text-xs hover:bg-accent disabled:opacity-50"
                disabled={busyId === source.id}
                onClick={() => void handleRefresh(source.id)}>
                {t('settings.desktopPet.wallet_refresh')}
              </button>
              <button
                type="button"
                className="rounded-md border border-border px-2 py-1 text-xs hover:bg-accent"
                onClick={() => setDraft(toDraft(source))}>
                {t('settings.desktopPet.wallet_edit')}
              </button>
              <button
                type="button"
                className="rounded-md border border-border px-2 py-1 text-xs hover:bg-accent"
                onClick={() => void handleDelete(source.id)}>
                {t('settings.desktopPet.wallet_delete')}
              </button>
            </div>
          </div>
        ))}

        {!draft && (
          <div>
            <button
              type="button"
              className="rounded-md border border-border px-3 py-1 text-xs hover:bg-accent"
              onClick={() => setDraft({ ...EMPTY_DRAFT })}>
              {t('settings.desktopPet.wallet_add')}
            </button>
          </div>
        )}

        {draft && (
          <div className="flex flex-col gap-2 rounded-md border border-border p-3">
            <label className="flex flex-col gap-1 text-xs">
              {t('settings.desktopPet.wallet_preset')}
              <Select value={draft.preset} onValueChange={(next) => applyPreset(next as PetWalletPresetId)}>
                <SelectTrigger className="w-full rounded-lg" aria-label={t('settings.desktopPet.wallet_preset')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start" position="popper">
                  {presetOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>

            <label className="flex flex-col gap-1 text-xs">
              {t('settings.desktopPet.wallet_name')}
              <Input value={draft.name} onChange={(event) => patch({ name: event.target.value })} />
            </label>

            <label className="flex flex-col gap-1 text-xs">
              {t('settings.desktopPet.wallet_url')}
              <Input
                value={draft.url}
                placeholder="https://"
                onChange={(event) => patch({ url: event.target.value })}
              />
            </label>

            <div className="flex gap-2">
              <label className="flex w-24 flex-col gap-1 text-xs">
                {t('settings.desktopPet.wallet_method')}
                <Select value={draft.method} onValueChange={(next) => patch({ method: next as PetWalletMethod })}>
                  <SelectTrigger className="w-full rounded-lg" aria-label={t('settings.desktopPet.wallet_method')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="start" position="popper">
                    <SelectItem value="GET">GET</SelectItem>
                    <SelectItem value="POST">POST</SelectItem>
                  </SelectContent>
                </Select>
              </label>
              <label className="flex flex-1 flex-col gap-1 text-xs">
                {t('settings.desktopPet.wallet_value_path')}
                <Input
                  value={draft.valuePath}
                  placeholder="data.available_balance"
                  onChange={(event) => patch({ valuePath: event.target.value })}
                />
              </label>
              <label className="flex flex-1 flex-col gap-1 text-xs">
                {t('settings.desktopPet.wallet_subtract_path')}
                <Input
                  value={draft.subtractPath}
                  placeholder="—"
                  onChange={(event) => patch({ subtractPath: event.target.value })}
                />
              </label>
            </div>
            <span className="text-xs text-muted-foreground">{t('settings.desktopPet.wallet_value_path_hint')}</span>

            <label className="flex flex-col gap-1 text-xs">
              {t('settings.desktopPet.wallet_headers')}
              <textarea
                className="min-h-16 w-full rounded-md border border-border bg-transparent px-2 py-1 font-mono text-xs"
                value={draft.headersText}
                onChange={(event) => patch({ headersText: event.target.value })}
              />
            </label>
            <span className="text-xs text-muted-foreground">{t('settings.desktopPet.wallet_headers_hint')}</span>

            <div className="flex gap-2">
              <label className="flex w-28 flex-col gap-1 text-xs">
                {t('settings.desktopPet.wallet_currency')}
                <Select value={draft.currency} onValueChange={(next) => patch({ currency: next })}>
                  <SelectTrigger className="w-full rounded-lg" aria-label={t('settings.desktopPet.wallet_currency')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="start" position="popper">
                    {PET_WALLET_CURRENCIES.map((code) => (
                      <SelectItem key={code} value={code}>
                        {code}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="flex w-32 flex-col gap-1 text-xs">
                {t('settings.desktopPet.wallet_unit')}
                <Select value={draft.unit} onValueChange={(next) => patch({ unit: next as PetWalletUnit })}>
                  <SelectTrigger className="w-full rounded-lg" aria-label={t('settings.desktopPet.wallet_unit')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="start" position="popper">
                    <SelectItem value="amount">{t('settings.desktopPet.wallet_unit_amount')}</SelectItem>
                    <SelectItem value="token">{t('settings.desktopPet.wallet_unit_token')}</SelectItem>
                  </SelectContent>
                </Select>
              </label>
              <label className="flex flex-1 flex-col gap-1 text-xs">
                {t('settings.desktopPet.wallet_key')}
                <Input
                  type="password"
                  value={draft.apiKey ?? ''}
                  placeholder={draft.hasKey ? t('settings.desktopPet.wallet_key_saved') : 'sk-...'}
                  onChange={(event) => patch({ apiKey: event.target.value })}
                />
              </label>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                className="rounded-md border border-border px-3 py-1 text-xs hover:bg-accent"
                onClick={() => void handleSave()}>
                {t('settings.desktopPet.wallet_save')}
              </button>
              <button
                type="button"
                className="rounded-md border border-border px-3 py-1 text-xs hover:bg-accent"
                onClick={() => setDraft(null)}>
                {t('settings.desktopPet.wallet_cancel')}
              </button>
              {message && (
                <span className={message.tone === 'error' ? 'text-xs text-red-500' : 'text-xs text-muted-foreground'}>
                  {message.text}
                </span>
              )}
            </div>
          </div>
        )}

        {!draft && message && (
          <span className={message.tone === 'error' ? 'text-xs text-red-500' : 'text-xs text-muted-foreground'}>
            {message.text}
          </span>
        )}
      </div>
    </SettingGroup>
  )
}

/** Money in the source's own currency; an unknown ISO code must not blank the row. */
function formatCurrency(value: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 2 }).format(value)
  } catch {
    return `${value.toFixed(2)} ${currency}`
  }
}

export default DesktopPetWalletSettings
