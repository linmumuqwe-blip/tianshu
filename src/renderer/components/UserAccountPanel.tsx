import { Settings } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, ColFlex } from '@cherrystudio/ui'
import { CommandShortcut } from '@renderer/components/command'
import { openSettingsTab } from '@renderer/services/mainWindowNavigation'

import { AppearanceMenu } from './layout/AppearanceMenu'
import { NotificationCenterButton } from './NotificationCenter'

/**
 * The account panel holds the local entries this fork actually ships: notifications, appearance,
 * help (passed as children) and settings. There is no Cherry-hosted account, identity editor,
 * subscription or quota entry.
 */
export function UserAccountPanel({
  onRequestClose,
  onNotificationsOpen,
  children
}: {
  onRequestClose?: () => void
  onNotificationsOpen?: () => void
  children?: ReactNode
}) {
  const { t } = useTranslation()

  const handleOpenSettings = () => {
    onRequestClose?.()
    openSettingsTab()
  }

  return (
    <ColFlex className="w-56 p-1.5">
      <ColFlex className="border-border-subtle gap-0.5 border-b py-1">
        <NotificationCenterButton
          onRequestClose={() => {
            onNotificationsOpen?.()
            onRequestClose?.()
          }}
        />
        <AppearanceMenu onRequestClose={onRequestClose} />
        {children}
      </ColFlex>
      <ColFlex className="pt-1">
        <Button
          className="h-8 min-h-8 w-full justify-start gap-2 rounded-md bg-transparent px-2 py-0 text-[13px] text-foreground leading-5"
          onClick={handleOpenSettings}
          size="sm"
          variant="ghost">
          <Settings className="!text-muted-foreground size-4" aria-hidden />
          <span className="min-w-0 flex-1 text-left">{t('common.settings')}</span>
          <CommandShortcut
            command="app.settings.open"
            className="ml-auto h-auto min-w-0 rounded-none bg-transparent p-0 text-[13px] shadow-none"
          />
        </Button>
      </ColFlex>
    </ColFlex>
  )
}
