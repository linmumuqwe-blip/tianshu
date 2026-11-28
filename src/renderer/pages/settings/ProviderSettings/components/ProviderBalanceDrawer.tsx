import { Plus, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { v4 as uuidv4 } from 'uuid'

import {
  Button,
  HelpTooltip,
  Input,
  InputGroup,
  InputGroupInput,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@cherrystudio/ui'
import { loggerService } from '@logger'
import { useProvider } from '@renderer/hooks/useProvider'
import { toast } from '@renderer/services/toast'
import { cn } from '@renderer/utils/style'
import type { ProviderBalanceApi } from '@shared/data/types/provider'

import ProviderSettingsDrawer from '../primitives/ProviderSettingsDrawer'
import { customHeaderDrawerClasses, drawerClasses } from '../primitives/ProviderSettingsPrimitives'

const logger = loggerService.withContext('ProviderBalanceDrawer')

const CURRENCY_MAX_LENGTH = 12
const MAX_HEADERS = 20

interface ProviderBalanceDrawerProps {
  providerId: string
  open: boolean
  onClose: () => void
}

interface HeaderRow {
  id: string
  name: string
  value: string
}

interface Draft {
  method: ProviderBalanceApi['method']
  url: string
  valuePath: string
  subtractPath: string
  currency: string
  unit: ProviderBalanceApi['unit']
  headers: HeaderRow[]
}

const METHOD_OPTIONS: ProviderBalanceApi['method'][] = ['GET', 'POST']
const UNIT_OPTIONS: ProviderBalanceApi['unit'][] = ['amount', 'token']

function row(name = '', value = ''): HeaderRow {
  return { id: uuidv4(), name, value }
}

function toDraft(api: ProviderBalanceApi | undefined): Draft {
  return {
    method: api?.method ?? 'GET',
    url: api?.url ?? '',
    valuePath: api?.valuePath ?? '',
    subtractPath: api?.subtractPath ?? '',
    currency: api?.currency ?? 'CNY',
    unit: api?.unit ?? 'amount',
    // A fresh draft starts with the header shape almost every balance API uses,
    // so the common case is one paste away from working.
    headers: api
      ? api.headers.map((header) => row(header.name, header.value))
      : [row('Authorization', 'Bearer {{key}}')]
  }
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * Declare the balance endpoint of one provider.
 *
 * Needed where the vendor has no built-in spec — a self-hosted gateway, or a
 * vendor that retired its API. The key is not entered here: the request reuses
 * the key already configured for this provider, substituted into `{{key}}`.
 */
export default function ProviderBalanceDrawer({ providerId, open, onClose }: ProviderBalanceDrawerProps) {
  const { t } = useTranslation()
  const { provider, updateProvider } = useProvider(providerId)

  const saved = provider?.settings?.balance
  const [draft, setDraft] = useState<Draft>(() => toDraft(saved))
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setDraft(toDraft(saved))
  }, [open, saved])

  const urlInvalid = draft.url.trim().length > 0 && !isHttpUrl(draft.url.trim())
  const canSave = draft.url.trim().length > 0 && draft.valuePath.trim().length > 0 && !urlInvalid

  const patch = useCallback((updates: Partial<Draft>) => setDraft((current) => ({ ...current, ...updates })), [])

  const commit = useCallback(
    async (next: ProviderBalanceApi | null) => {
      if (!provider) return
      setSaving(true)
      try {
        // The server merges `providerSettings` only at its top level, so every
        // sibling field has to travel with the patch.
        // `null` is the merge-patch delete form: it drops the declaration so the
        // built-in spec (if the vendor has one) applies again.
        await updateProvider({ providerSettings: { ...provider.settings, balance: next } })
        onClose()
      } catch (error) {
        logger.error('Failed to save the balance endpoint', { providerId, error })
        toast.error(t('settings.provider.save_failed'))
      } finally {
        setSaving(false)
      }
    },
    [onClose, provider, providerId, t, updateProvider]
  )

  const handleSave = useCallback(() => {
    const headers = draft.headers
      .map((header) => ({ name: header.name.trim(), value: header.value }))
      .filter((header) => header.name.length > 0)
      .slice(0, MAX_HEADERS)
    void commit({
      method: draft.method,
      url: draft.url.trim(),
      headers,
      valuePath: draft.valuePath.trim(),
      subtractPath: draft.subtractPath.trim() || undefined,
      currency: draft.currency.trim() || 'CNY',
      unit: draft.unit
    })
  }, [commit, draft])

  const handleReset = useCallback(() => {
    // `null` is the merge-patch delete form, so the built-in spec (if any) applies again.
    void commit(null)
  }, [commit])

  const unitLabel = useMemo(
    () =>
      draft.unit === 'token'
        ? t('settings.provider.balance_drawer.unit_token')
        : t('settings.provider.balance_drawer.unit_amount'),
    [draft.unit, t]
  )

  return (
    <ProviderSettingsDrawer
      open={open}
      onClose={onClose}
      title={t('settings.provider.balance_drawer.title')}
      description={t('settings.provider.balance_drawer.description')}
      footer={
        <div className={drawerClasses.splitFooter}>
          <Button type="button" variant="ghost" className={drawerClasses.footerTextButton} onClick={handleReset}>
            {t('settings.provider.balance_drawer.reset')}
          </Button>
          <div className={drawerClasses.footer}>
            <Button type="button" variant="ghost" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="button" disabled={!canSave || saving} onClick={handleSave}>
              {t('common.save')}
            </Button>
          </div>
        </div>
      }>
      <div className={customHeaderDrawerClasses.bodyScroll}>
        <p className={drawerClasses.sectionDescription}>{t('settings.provider.balance_drawer.key_notice')}</p>

        <div className={customHeaderDrawerClasses.headerRow}>
          <div className={drawerClasses.field}>
            <div className={drawerClasses.fieldTitle}>{t('settings.provider.balance_drawer.method')}</div>
            <Select value={draft.method} onValueChange={(value) => patch({ method: value as Draft['method'] })}>
              <SelectTrigger className={cn(drawerClasses.selectTrigger, 'h-9')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent className={drawerClasses.selectContent}>
                {METHOD_OPTIONS.map((method) => (
                  <SelectItem key={method} value={method}>
                    {method}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className={drawerClasses.field}>
            <div className={drawerClasses.fieldTitle}>{t('settings.provider.balance_drawer.unit')}</div>
            <Select value={draft.unit} onValueChange={(value) => patch({ unit: value as Draft['unit'] })}>
              <SelectTrigger className={cn(drawerClasses.selectTrigger, 'h-9')}>
                <SelectValue placeholder={unitLabel} />
              </SelectTrigger>
              <SelectContent className={drawerClasses.selectContent}>
                {UNIT_OPTIONS.map((unit) => (
                  <SelectItem key={unit} value={unit}>
                    {unit === 'token'
                      ? t('settings.provider.balance_drawer.unit_token')
                      : t('settings.provider.balance_drawer.unit_amount')}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className={drawerClasses.field}>
          <div className={drawerClasses.fieldTitle}>{t('settings.provider.balance_drawer.url')}</div>
          <Input
            value={draft.url}
            onChange={(event) => patch({ url: event.target.value })}
            placeholder="https://api.example.com/v1/balance"
            spellCheck={false}
            autoComplete="off"
            aria-invalid={urlInvalid}
          />
          {urlInvalid ? (
            <p className={drawerClasses.errorText}>{t('settings.provider.balance_drawer.url_invalid')}</p>
          ) : null}
        </div>

        <div className={drawerClasses.field}>
          <div className="flex items-center gap-1.5">
            <span className={drawerClasses.fieldTitle}>{t('settings.provider.balance_drawer.headers')}</span>
            <HelpTooltip content={t('settings.provider.balance_drawer.headers_help')} />
          </div>
          {draft.headers.length > 0 ? (
            <div className={customHeaderDrawerClasses.headerList}>
              {draft.headers.map((header) => (
                <div key={header.id} className={customHeaderDrawerClasses.headerRow}>
                  <InputGroup>
                    <InputGroupInput
                      value={header.name}
                      onChange={(event) => {
                        const name = event.target.value
                        setDraft((current) => ({
                          ...current,
                          headers: current.headers.map((item) => (item.id === header.id ? { ...item, name } : item))
                        }))
                      }}
                      placeholder="Authorization"
                      aria-label={t('settings.provider.copilot.header_field_name')}
                      autoComplete="off"
                    />
                  </InputGroup>
                  <InputGroup>
                    <InputGroupInput
                      value={header.value}
                      onChange={(event) => {
                        const value = event.target.value
                        setDraft((current) => ({
                          ...current,
                          headers: current.headers.map((item) => (item.id === header.id ? { ...item, value } : item))
                        }))
                      }}
                      placeholder="Bearer {{key}}"
                      aria-label={t('settings.provider.copilot.header_field_value')}
                      autoComplete="off"
                    />
                  </InputGroup>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className={customHeaderDrawerClasses.removeIconButton}
                    aria-label={t('settings.provider.balance_drawer.remove_header')}
                    disabled={draft.headers.length <= 1}
                    onClick={() =>
                      setDraft((current) => ({
                        ...current,
                        headers: current.headers.filter((item) => item.id !== header.id)
                      }))
                    }>
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              ))}
            </div>
          ) : null}
          {draft.headers.length < MAX_HEADERS ? (
            <Button
              type="button"
              variant="ghost"
              className={customHeaderDrawerClasses.addRowButton}
              onClick={() => setDraft((current) => ({ ...current, headers: [...current.headers, row()] }))}>
              <Plus aria-hidden />
              {t('settings.provider.balance_drawer.add_header')}
            </Button>
          ) : null}
        </div>

        <div className={customHeaderDrawerClasses.headerRow}>
          <div className={drawerClasses.field}>
            <div className={drawerClasses.fieldTitle}>{t('settings.provider.balance_drawer.value_path')}</div>
            <Input
              value={draft.valuePath}
              onChange={(event) => patch({ valuePath: event.target.value })}
              placeholder="data.available_balance"
              spellCheck={false}
              autoComplete="off"
            />
          </div>
          <div className={drawerClasses.field}>
            <div className={drawerClasses.fieldTitle}>{t('settings.provider.balance_drawer.subtract_path')}</div>
            <Input
              value={draft.subtractPath}
              onChange={(event) => patch({ subtractPath: event.target.value })}
              placeholder="data.total_usage"
              spellCheck={false}
              autoComplete="off"
            />
          </div>
        </div>

        <div className={drawerClasses.field}>
          <div className="flex items-center gap-1.5">
            <span className={drawerClasses.fieldTitle}>{t('settings.provider.balance_drawer.currency')}</span>
            <HelpTooltip content={t('settings.provider.balance_drawer.currency_help')} />
          </div>
          <Input
            value={draft.currency}
            onChange={(event) => patch({ currency: event.target.value })}
            placeholder="CNY"
            maxLength={CURRENCY_MAX_LENGTH}
            spellCheck={false}
            autoComplete="off"
          />
        </div>
      </div>
    </ProviderSettingsDrawer>
  )
}
