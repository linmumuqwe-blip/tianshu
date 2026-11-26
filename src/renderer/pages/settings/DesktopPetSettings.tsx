import { InfoTooltip, Input, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Slider, Switch } from '@cherrystudio/ui'
import { usePreference } from '@data/hooks/usePreference'
import {
  SettingDivider,
  SettingGroup,
  SettingRow,
  SettingRowTitle,
  SettingsContentColumn,
  SettingTitle
} from '@renderer/components/SettingsPrimitives'
import { useModels } from '@renderer/hooks/useModel'
import { useTheme } from '@renderer/hooks/useTheme'
import { ipcApi } from '@renderer/ipc'
import type React from 'react'
import { useTranslation } from 'react-i18next'

/** Sentinel for the "follow the default model" choice; Select cannot hold an empty value. */
const DEFAULT_OPTION = '__default__'

const DesktopPetSettings: React.FC = () => {
  const { t } = useTranslation()
  const { theme } = useTheme()
  const [enabled, setEnabled] = usePreference('feature.desktop_pet.enabled')
  const [opacity, setOpacity] = usePreference('feature.desktop_pet.opacity')
  const [scale, setScale] = usePreference('feature.desktop_pet.scale')
  const [autoHideFullscreen, setAutoHideFullscreen] = usePreference('feature.desktop_pet.auto_hide_fullscreen')
  const [autoLaunch, setAutoLaunch] = usePreference('feature.desktop_pet.auto_launch')
  const [physicsEnabled, setPhysicsEnabled] = usePreference('feature.desktop_pet.physics_enabled')
  const [sleepEnabled, setSleepEnabled] = usePreference('feature.desktop_pet.sleep_enabled')
  const [sleepIdleMinutes, setSleepIdleMinutes] = usePreference('feature.desktop_pet.sleep_idle_minutes')
  const [whisperEnabled, setWhisperEnabled] = usePreference('feature.desktop_pet.whisper_enabled')
  const [whisperInterval, setWhisperInterval] = usePreference('feature.desktop_pet.whisper_interval_minutes')
  const [whisperPrompt, setWhisperPrompt] = usePreference('feature.desktop_pet.whisper_prompt')
  const [chatModelId, setChatModelId] = usePreference('feature.desktop_pet.chat_model_id')
  const [chatMemoryRounds, setChatMemoryRounds] = usePreference('feature.desktop_pet.chat_memory_rounds')
  const [clickSound, setClickSound] = usePreference('feature.desktop_pet.click_sound')
  const [notifyEnabled, setNotifyEnabled] = usePreference('feature.desktop_pet.notify_enabled')
  const [ttsEnabled, setTtsEnabled] = usePreference('feature.desktop_pet.tts_enabled')
  const [weatherCity, setWeatherCity] = usePreference('feature.desktop_pet.weather_city')
  const { models } = useModels({ enabled: true })
  const selectedModel = models.find((model) => model.id === chatModelId) ?? null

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
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.physics_enabled')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.physics_enabled_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch checked={physicsEnabled} onCheckedChange={(value) => void setPhysicsEnabled(value)} />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle>{t('settings.desktopPet.sleep_enabled')}</SettingRowTitle>
              <Switch checked={sleepEnabled} onCheckedChange={(value) => void setSleepEnabled(value)} />
            </SettingRow>
            {sleepEnabled && (
              <>
                <SettingDivider />
                <SettingRow>
                  <SettingRowTitle>{t('settings.desktopPet.sleep_idle_minutes')}</SettingRowTitle>
                  <div className="mr-4">{Math.round(sleepIdleMinutes)}</div>
                  <Slider
                    className="w-25"
                    min={1}
                    max={60}
                    step={1}
                    value={[Math.round(sleepIdleMinutes)]}
                    onValueCommit={(value) => void setSleepIdleMinutes(value[0])}
                  />
                </SettingRow>
              </>
            )}
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.whisper_enabled')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.whisper_enabled_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch checked={whisperEnabled} onCheckedChange={(value) => void setWhisperEnabled(value)} />
            </SettingRow>
            {whisperEnabled && (
              <>
                <SettingDivider />
                <SettingRow>
                  <SettingRowTitle>{t('settings.desktopPet.whisper_interval_minutes')}</SettingRowTitle>
                  <div className="mr-4">{Math.round(whisperInterval)}</div>
                  <Slider
                    className="w-25"
                    min={1}
                    max={120}
                    step={1}
                    value={[Math.round(whisperInterval)]}
                    onValueCommit={(value) => void setWhisperInterval(value[0])}
                  />
                </SettingRow>
                <SettingDivider />
                <div className="flex flex-col gap-1 px-4 py-2">
                  <SettingRowTitle>{t('settings.desktopPet.whisper_prompt')}</SettingRowTitle>
                  <textarea
                    className="min-h-20 w-full resize-y rounded-md border border-border bg-transparent p-2 text-xs outline-none focus:border-foreground/40"
                    value={whisperPrompt}
                    placeholder={t('settings.desktopPet.whisper_prompt_placeholder')}
                    onChange={(event) => setWhisperPrompt(event.target.value)}
                  />
                  <span className="text-muted-foreground text-xs">
                    {t('settings.desktopPet.whisper_prompt_hint')}
                  </span>
                </div>
              </>
            )}
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.chat_model')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.chat_model_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Select
                value={chatModelId || DEFAULT_OPTION}
                onValueChange={(value) => void setChatModelId(value === DEFAULT_OPTION ? '' : value)}>
                <SelectTrigger className="w-auto max-w-60 shrink-0 rounded-lg" aria-label={t('settings.desktopPet.chat_model')}>
                  <SelectValue>{selectedModel?.name ?? t('settings.desktopPet.chat_model_default')}</SelectValue>
                </SelectTrigger>
                <SelectContent align="end" position="popper">
                  <SelectItem value={DEFAULT_OPTION}>{t('settings.desktopPet.chat_model_default')}</SelectItem>
                  {models.map((model) => (
                    <SelectItem key={model.id} value={model.id}>
                      {model.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.chat_memory_rounds')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.chat_memory_rounds_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <div className="mr-4">{Math.round(chatMemoryRounds)}</div>
              <Slider
                className="w-25"
                min={0}
                max={20}
                step={1}
                value={[Math.round(chatMemoryRounds)]}
                onValueCommit={(value) => void setChatMemoryRounds(value[0])}
              />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle>{t('settings.desktopPet.click_sound')}</SettingRowTitle>
              <Switch checked={clickSound} onCheckedChange={(value) => void setClickSound(value)} />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.notify_enabled')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.notify_enabled_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch checked={notifyEnabled} onCheckedChange={(value) => void setNotifyEnabled(value)} />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.tts_enabled')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.tts_enabled_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch checked={ttsEnabled} onCheckedChange={(value) => void setTtsEnabled(value)} />
            </SettingRow>
            <SettingDivider />
            <div className="flex flex-col gap-1 px-4 py-2">
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.weather_city')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.weather_city_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Input
                value={weatherCity}
                placeholder={t('settings.desktopPet.weather_city_placeholder')}
                onChange={(event) => void setWeatherCity(event.target.value)}
              />
            </div>
          </>
        )}
      </SettingGroup>
    </SettingsContentColumn>
  )
}

export default DesktopPetSettings
