import { Terminal } from 'lucide-react'
import type { FC } from 'react'
import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'

import { Tooltip } from '@cherrystudio/ui'
import NavbarIcon from '@renderer/components/NavbarIcon'
import { ipcApi } from '@renderer/ipc'

export interface TraceConsoleButtonProps {
  /**
   * Conversation the console binds to. Raw ids instead of a `Topic` object because the
   * agent page has no `Topic` entity — it derives these from `sessionId` + `traceId`.
   */
  topicId?: string
  /** Container trace id. The console only uses it for the header label. */
  traceId?: string
  /** Human label shown in the console title bar. */
  title?: string
}

/**
 * Opens the floating trace console — a separate, freely draggable desktop window that
 * streams the live AI work output (reasoning + tool calls) as one interleaved log.
 *
 * This is intentionally NOT a `RightPanelShortcut`: that component is bound to the
 * right panel's tab state machine, while this button spawns an independent window.
 */
const TraceConsoleButton: FC<TraceConsoleButtonProps> = ({ topicId, traceId, title }) => {
  const { t } = useTranslation()

  const open = useCallback(() => {
    if (!topicId) return
    // Errors are logged in the main process; the button is fire-and-forget.
    void ipcApi.request('trace_console.open', { topicId, traceId, title }).catch(() => undefined)
  }, [topicId, traceId, title])

  if (!topicId) return null

  return (
    <Tooltip content={t('trace.console.open')} placement="bottom" delay={800}>
      <NavbarIcon
        tone="conversation"
        className="shrink-0 [&_svg]:!size-3.5"
        aria-label={t('trace.console.label')}
        onClick={open}>
        <Terminal className="size-3.5" />
      </NavbarIcon>
    </Tooltip>
  )
}

export default TraceConsoleButton
