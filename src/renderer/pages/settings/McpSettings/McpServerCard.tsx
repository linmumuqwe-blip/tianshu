import { CircleXIcon, ExternalLink, Plug } from 'lucide-react'
import type React from 'react'
import type { FC } from 'react'
import { useCallback, useEffect, useState } from 'react'
import type { FallbackProps } from 'react-error-boundary'
import { useTranslation } from 'react-i18next'

import { Alert, Badge, Button, Switch, Tooltip } from '@cherrystudio/ui'
import { loggerService } from '@logger'
import { ErrorBoundary } from '@renderer/components/ErrorBoundary'
import DeleteIcon from '@renderer/components/icons/DeleteIcon'
import ContentPopup from '@renderer/components/popups/ContentPopup'
import { useMcpRuntimeStatus } from '@renderer/hooks/useMcpRuntimeStatus'
import { useMcpServerMutations } from '@renderer/hooks/useMcpServer'
import { getMcpTypeLabelKey } from '@renderer/i18n/label'
import { ipcApi } from '@renderer/ipc'
import { popup } from '@renderer/services/popup'
import { toast } from '@renderer/services/toast'
import { openExternalWebsite } from '@renderer/services/website'
import { formatErrorMessage } from '@renderer/utils/error'
import { cn } from '@renderer/utils/style'
import type { UpdateMcpServerDto } from '@shared/data/api/schemas/mcpServers'
import type { McpServer } from '@shared/data/types/mcpServer'

import { resolveBuiltinMcpDisplay } from './builtinMcpDisplay'
import { useMcpServerTrust } from './useMcpServerTrust'

const logger = loggerService.withContext('McpServerCard')

/** Upper bound for an interactive connect, which blocks on the user completing an OAuth consent. */
const VERSION_CONNECT_TIMEOUT_MS = 60_000

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

interface McpServerCardProps {
  server: McpServer
  onEdit: () => void
}

const McpServerCard: FC<McpServerCardProps> = ({ server, onEdit }) => {
  const { updateMcpServer, removeMcpServer } = useMcpServerMutations(server.id)
  const [loading, setLoading] = useState(false)
  const [version, setVersion] = useState<string | null>(null)
  const runtimeStatus = useMcpRuntimeStatus(server.id, server.isActive)

  const updateServerBody = useCallback((body: UpdateMcpServerDto) => updateMcpServer({ body }), [updateMcpServer])

  const { ensureServerTrusted } = useMcpServerTrust(updateServerBody)
  const { t } = useTranslation()

  // The list only reads existing connections; connecting here would start OAuth for every card.
  const fetchServerVersion = useCallback(async (s: McpServer, connect = false) => {
    if (!s.isActive) return
    try {
      // An interactive connect waits for the user to finish the OAuth consent screen, which can take
      // arbitrarily long. Bound the wait so the card's toggle cannot stay disabled forever.
      const request = ipcApi.request('mcp.server.get_version', { serverId: s.id, connect })
      const v = connect ? await withTimeout(request, VERSION_CONNECT_TIMEOUT_MS) : await request
      setVersion(v)
    } catch {
      setVersion(null)
    }
  }, [])

  useEffect(() => {
    if (server.isActive) {
      void fetchServerVersion(server)
    } else {
      setVersion(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server.isActive, server.id, runtimeStatus.state, fetchServerVersion])

  const handleToggleActive = useCallback(
    async (active: boolean) => {
      let serverForUpdate = server
      if (active) {
        const trustedServer = await ensureServerTrusted(server)
        if (!trustedServer) return
        serverForUpdate = trustedServer
      }

      setLoading(true)
      logger.debug('toggle activate', { serverId: serverForUpdate.id, active })
      try {
        if (active) {
          await updateMcpServer({ body: { isActive: true } })
          try {
            await fetchServerVersion({ ...serverForUpdate, isActive: true }, true)
            await ipcApi.request('mcp.server.refresh_tools', { serverId: serverForUpdate.id })
          } catch (error: any) {
            toast.errorFromException(error, { category: 'mcp', mcpServer: server })
          }
        } else {
          await updateMcpServer({ body: { isActive: false } })
          await ipcApi.request('mcp.server.stop', { serverId: serverForUpdate.id })
          setVersion(null)
        }
      } catch (error: any) {
        toast.errorFromException(error, { category: 'mcp', mcpServer: server })
      } finally {
        setLoading(false)
      }
    },
    [server, ensureServerTrusted, fetchServerVersion, updateMcpServer]
  )

  const handleDelete = useCallback(async () => {
    try {
      const confirmed = await popup.confirm({
        title: t('settings.mcp.deleteServer'),
        content: t('settings.mcp.deleteServerConfirm'),
        centered: true
      })
      if (!confirmed) return

      await removeMcpServer()
      toast.success(t('settings.mcp.deleteSuccess'))
    } catch (error: any) {
      toast.error(`${t('settings.mcp.deleteError')}: ${error.message}`)
    }
  }, [removeMcpServer, t])

  const handleOpenUrl = useCallback(
    (event: React.MouseEvent) => {
      event.stopPropagation()

      if (server.providerUrl) {
        void openExternalWebsite(server.providerUrl)
      }
    },
    [server.providerUrl]
  )

  const typeLabel = t(getMcpTypeLabelKey(server.type ?? 'stdio'))

  const getTypeBadgeClass = () => {
    switch (server.type) {
      case 'sse':
        return 'border-success-border bg-success-subtle text-success-subtle-foreground'
      case 'streamableHttp':
        return 'border-info-border bg-info-subtle text-info-subtle-foreground'
      default:
        return 'bg-muted text-muted-foreground'
    }
  }

  const handleRowClick = useCallback(() => {
    onEdit()
  }, [onEdit])

  const handleToolbarClick = useCallback((event: React.MouseEvent) => {
    event.stopPropagation()
  }, [])

  const handleDeleteClick = useCallback(
    (event: React.MouseEvent) => {
      event.stopPropagation()
      void handleDelete()
    },
    [handleDelete]
  )

  const display = resolveBuiltinMcpDisplay(server.name)
  const DisplayIcon = display?.icon
  const versionLabel = version && version.length <= 20 && !version.includes('/') ? version : null
  const detail = server.description || display?.description || server.command || server.baseUrl
  const isLoading = loading

  const Fallback = useCallback(
    (props: FallbackProps) => {
      const { error } = props
      const errorDetails = formatErrorMessage(error)

      const onClickDetails = () => {
        void ContentPopup.show({
          content: (
            <div
              style={{
                padding: 8,
                textWrap: 'pretty',
                fontFamily: 'monospace',
                userSelect: 'text',
                marginRight: 20,
                color: 'var(--error)'
              }}>
              {errorDetails}
            </div>
          )
        })
      }

      return (
        <Alert
          message={t('error.boundary.mcp.invalid')}
          showIcon
          type="error"
          style={{ height: 125, alignItems: 'flex-start', padding: 12, borderRadius: 'var(--radius-lg)' }}
          description={<div className="line-clamp-3 text-xs leading-5 text-error">{errorDetails}</div>}
          onClick={onClickDetails}
          action={
            <div className="flex items-center gap-1">
              <Button variant="destructive" size="sm" onClick={onClickDetails}>
                <Tooltip content={t('error.boundary.details')}>
                  <CircleXIcon size={16} />
                </Tooltip>
              </Button>
              <Button variant="destructive" size="sm" onClick={handleDeleteClick}>
                <Tooltip content={t('common.delete')}>
                  <DeleteIcon size={16} />
                </Tooltip>
              </Button>
            </div>
          }
        />
      )
    },
    [handleDeleteClick, t]
  )

  return (
    <ErrorBoundary fallbackComponent={Fallback}>
      <CardContainer onClick={handleRowClick} data-slot="mcp-server-row" className="flex-col items-stretch">
        <div className="flex items-start gap-3">
          <div className="text-secondary-foreground flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-secondary">
            {server.logoUrl ? (
              <ServerLogo src={server.logoUrl} alt={`${server.name} logo`} />
            ) : DisplayIcon ? (
              <DisplayIcon size={20} aria-hidden />
            ) : (
              <Plug size={20} aria-hidden />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              {runtimeStatus.state === 'error' && server.isActive ? (
                <Tooltip content={runtimeStatus.lastError || t('settings.mcp.runtimeStatus.error', 'Error')}>
                  <ActiveDot $state="error" />
                </Tooltip>
              ) : (
                <ActiveDot $state={server.isActive ? runtimeStatus.state : 'disabled'} />
              )}
              <ServerNameText
                title={server.name}
                className={server.isActive ? 'text-foreground' : 'text-muted-foreground'}>
                {display?.label ?? server.name}
              </ServerNameText>
              {versionLabel ? (
                <Tooltip content={version}>
                  <Badge
                    variant="secondary"
                    className="text-muted-foreground max-w-28 min-w-0 border-0 bg-secondary px-1.5 py-px text-xs font-normal text-ellipsis">
                    {versionLabel}
                  </Badge>
                </Tooltip>
              ) : null}
              <MetaBadge className={getTypeBadgeClass()}>{typeLabel}</MetaBadge>
            </div>
          </div>
          <ToolbarWrapper onClick={handleToolbarClick}>
            <Switch
              checked={server.isActive}
              key={server.id}
              disabled={isLoading}
              size="xs"
              className="shadow-none data-[state=checked]:bg-success"
              onCheckedChange={handleToggleActive}
            />
          </ToolbarWrapper>
        </div>
        {detail ? <p className="text-muted-foreground mt-2 line-clamp-2 text-xs leading-4">{detail}</p> : null}
        {server.providerUrl ? (
          <div className="mt-3 flex items-center justify-end" onClick={handleToolbarClick}>
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground size-7 rounded-md shadow-none hover:text-foreground"
              onClick={handleOpenUrl}>
              <ExternalLink size={13} />
            </Button>
          </div>
        ) : null}
      </CardContainer>
    </ErrorBoundary>
  )
}

const CardContainer = ({ className, ...props }: React.ComponentPropsWithoutRef<'div'>) => (
  <div
    className={cn(
      'mb-2 flex min-h-14 w-full min-w-0 cursor-pointer items-center gap-3 overflow-hidden rounded-xl border border-border-subtle bg-card px-3.5 py-2.5 text-sm transition-[border-color,box-shadow] hover:border-border-strong hover:shadow-sm',
      className
    )}
    {...props}
  />
)

const ServerNameText = ({ className, ...props }: React.ComponentPropsWithoutRef<'span'>) => (
  <span className={cn('min-w-0 truncate text-[14px] leading-5', className)} {...props} />
)

const ServerLogo = ({ className, ...props }: React.ComponentPropsWithoutRef<'img'>) => (
  <img className={cn('size-8 shrink-0 rounded-lg object-cover', className)} {...props} />
)

const ToolbarWrapper = ({ className, ...props }: React.ComponentPropsWithoutRef<'div'>) => (
  <div className={cn('ml-auto flex shrink-0 items-center justify-end gap-2', className)} {...props} />
)

const ActiveDot = ({
  $state,
  className,
  ...props
}: React.ComponentPropsWithoutRef<'div'> & { $state: 'disabled' | 'connecting' | 'connected' | 'error' }) => (
  <div
    className={cn(
      'size-1.5 shrink-0 rounded-full',
      $state === 'connected' && 'bg-success',
      $state === 'connecting' && 'bg-warning',
      $state === 'error' && 'bg-error',
      $state === 'disabled' && 'bg-muted-foreground/30',
      className
    )}
    {...props}
  />
)

const MetaBadge = ({ className, ...props }: React.ComponentPropsWithoutRef<typeof Badge>) => (
  <Badge
    variant="secondary"
    className={cn('h-5 max-w-full rounded-md border-transparent px-2 text-[11px] leading-none', className)}
    {...props}
  />
)

export default McpServerCard
