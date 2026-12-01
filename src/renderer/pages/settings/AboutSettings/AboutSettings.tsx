// i18n-ignore-file: brand copy below (product name, vendor signature, intro) is deliberately
// single-language — the same string in all 15 locales would be a translation that never varies.
import { useLocation, useNavigate, useSearch } from '@tanstack/react-router'
import { Bug } from 'lucide-react'
import type { FC } from 'react'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Badge, Button, Divider } from '@cherrystudio/ui'
import AppLogo from '@renderer/assets/images/logo.png'
import { DoctorPopup } from '@renderer/components/doctor'
import LogoAvatar from '@renderer/components/icons/LogoAvatar'
import SandboxDialog from '@renderer/components/sandbox/SandboxDialog'
import {
  SettingGroup,
  SettingRow,
  SettingRowTitle,
  SettingsContentColumn,
  SettingTitle
} from '@renderer/components/SettingsPrimitives'
import { useTheme } from '@renderer/hooks/useTheme'
import { ipcApi } from '@renderer/ipc'
import { DOCTOR_OPEN_QUERY_PARAM, type DoctorPanel } from '@shared/utils/doctor'

const ABOUT_INTRO =
  '天枢AI是一款集多模型对话、智能体、知识库管理、AI 绘画、翻译等功能于一体的全能 AI 工作台。天枢AI高度自定义的设计、强大的扩展能力和友好的用户体验，使其成为专业用户和 AI 爱好者的理想选择。无论是零基础用户还是开发者，都能在天枢AI中找到适合自己的 AI 功能，提升工作效率和创造力。'

const AboutSettings: FC = () => {
  const [version, setVersion] = useState('')
  const [sandboxOpen, setSandboxOpen] = useState(false)
  const { t } = useTranslation()
  const { theme } = useTheme()
  const location = useLocation()
  const navigate = useNavigate()
  const search: Partial<Record<typeof DOCTOR_OPEN_QUERY_PARAM, DoctorPanel>> = useSearch({ strict: false })
  const consumedDoctorPanelRef = useRef<DoctorPanel | undefined>(undefined)

  useEffect(() => {
    const initialPanel = search[DOCTOR_OPEN_QUERY_PARAM]
    if (!initialPanel) {
      consumedDoctorPanelRef.current = undefined
      return
    }
    if (consumedDoctorPanelRef.current === initialPanel) return
    consumedDoctorPanelRef.current = initialPanel

    void navigate({
      to: location.pathname,
      search: (previous: Record<string, unknown>) => {
        const remaining = { ...previous }
        delete remaining[DOCTOR_OPEN_QUERY_PARAM]
        return remaining
      },
      replace: true
    })
    void DoctorPopup.show({ initialPanel })
  }, [location.pathname, navigate, search])

  useEffect(() => {
    void (async () => {
      const appInfo = await ipcApi.request('app.get_info')
      setVersion(appInfo.version)
    })()
  }, [])

  return (
    <SettingsContentColumn theme={theme}>
      <SettingGroup theme={theme}>
        <SettingTitle className="gap-2">
          <span className="text-[15px] font-semibold">{t('settings.about.title')}</span>
        </SettingTitle>

        <Divider className="my-1.5" />

        <div className="flex flex-wrap items-center justify-between gap-3 py-1">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <LogoAvatar logo={AppLogo} size={72} className="rounded-full" alt="" />
            <div className="flex min-h-18 flex-col items-start justify-center">
              <div className="mb-1 text-lg font-bold text-foreground">天枢</div>
              <div className="text-muted-foreground text-sm">{t('settings.about.description')}</div>
              <div className="mt-1.5">
                <Badge className="rounded-md border-primary/20 bg-primary/10 px-1.5 py-0 text-[11px] leading-4 text-primary">
                  v{version}
                </Badge>
              </div>
            </div>
          </div>
        </div>
      </SettingGroup>

      <SettingGroup theme={theme}>
        <p className="text-muted-foreground text-sm leading-relaxed indent-[2em]">{ABOUT_INTRO}</p>
        <div className="mt-6 text-right text-muted-foreground text-xs">夜华网络出品</div>
      </SettingGroup>

      {/* Upstream 2.2.6 entry point for the MXC sandbox runtime diagnostics; the dialog is
          otherwise unreachable in this build. */}
      <SettingGroup theme={theme}>
        <SettingRow id="setting-about-sandbox" className="scroll-mt-6 gap-3">
          <SettingRowTitle className="gap-2.5">
            <Bug className="size-4.5" />
            {t('settings.about.sandbox.title')}
          </SettingRowTitle>
          <Button size="sm" variant="outline" onClick={() => setSandboxOpen(true)}>
            {t('common.open')}
          </Button>
        </SettingRow>
      </SettingGroup>

      <SandboxDialog open={sandboxOpen} onOpenChange={setSandboxOpen} />
    </SettingsContentColumn>
  )
}

export default AboutSettings
