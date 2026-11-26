import { InfoTooltip, Slider, Switch } from '@cherrystudio/ui'
import { usePreference } from '@data/hooks/usePreference'
import {
  SettingDivider,
  SettingGroup,
  SettingRow,
  SettingRowTitle,
  SettingsContentColumn,
  SettingTitle
} from '@renderer/components/SettingsPrimitives'
import { useTheme } from '@renderer/hooks/useTheme'
import { ipcApi } from '@renderer/ipc'
import type React from 'react'
import { useTranslation } from 'react-i18next'

const DesktopPetSettings: React.FC = () => {
  const { t } = useTranslation()
  const { theme } = useTheme()
  const [enabled, setEnabled] = usePreference('feature.desktop_pet.enabled')
  const [opacity, setOpacity] = usePreference('feature.desktop_pet.opacity')
  const [scale, setScale] = usePreference('feature.desktop_pet.scale')
  const [autoHideFullscreen, setAutoHideFullscreen] = usePreference('feature.desktop_pet.auto_hide_fullscreen')
  const [autoLaunch, setAutoLaunch] = usePreference('feature.desktop_pet.auto_launch')

  const handleEnable = async (value: boolean) => {
    await setEnabled(value)
    if (!value) void ipcApi.request('desktop_pet.close')
  }

  const handleOpacityCommit = async (value: number) => {
    const normalized = value / 100
    await setOpacity(normalized)
    void ipcApi.request('desktop_pet.set_opacity', { opacity: normalized })
  }

  const handleScaleCommit = async (value: number) => {
    const normalized = value / 100
    await setScale(normalized)
    void ipcApi.request('desktop_pet.set_scale', { scale: normalized })
  }

  return (
    <SettingsContentColumn theme={theme}>
      <SettingGroup theme={theme}>
        <SettingTitle>{t('settings.desktopPet.title')}</SettingTitle>
        <SettingDivider />
        <SettingRow id="setting-desktop-pet-enable">
          <SettingRowTitle className="flex items-center gap-1">
            <span>{t('settings.desktopPet.enable')}</span>
            <InfoTooltip content={t('settings.desktopPet.enable_hint')} placement="right" iconProps={{ className: 'cursor-pointer' }} />
          </SettingRowTitle>
          <Switch checked={enabled} onCheckedChange={(value) => void handleEnable(value)} />
        </SettingRow>
        <SettingDivider />
        <SettingRow id="setting-desktop-pet-auto-launch">
          <SettingRowTitle className="flex items-center gap-1">
            <span>{t('settings.desktopPet.auto_launch')}</span>
            <InfoTooltip
              content={t('settings.desktopPet.auto_launch_hint')}
              placement="right"
              iconProps={{ className: 'cursor-pointer' }}
            />
          </SettingRowTitle>
          <Switch checked={autoLaunch} onCheckedChange={(value) => void setAutoLaunch(value)} />
        </SettingRow>
        {enabled && (
          <>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle>{t('settings.desktopPet.opacity')}</SettingRowTitle>
              <div className="mr-4">{Math.round(opacity * 100)}%</div>
              <Slider
                className="w-25"
                min={20}
                max={100}
                value={[Math.round(opacity * 100)]}
                onValueCommit={(value) => void handleOpacityCommit(value[0])}
              />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle>{t('settings.desktopPet.scale')}</SettingRowTitle>
              <div className="mr-4">{Math.round(scale * 100)}%</div>
              <Slider
                className="w-25"
                min={50}
                max={200}
                value={[Math.round(scale * 100)]}
                onValueCommit={(value) => void handleScaleCommit(value[0])}
              />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle>{t('settings.desktopPet.auto_hide_fullscreen')}</SettingRowTitle>
              <Switch checked={autoHideFullscreen} onCheckedChange={(value) => void setAutoHideFullscreen(value)} />
            </SettingRow>
          </>
        )}
      </SettingGroup>
    </SettingsContentColumn>
  )
}

export default DesktopPetSettings
