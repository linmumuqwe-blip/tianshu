import type React from 'react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  InfoTooltip,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Slider,
  Switch
} from '@cherrystudio/ui'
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
import { DEFAULT_EDGE_VOICE, EDGE_VOICES, isEdgeVoiceId } from '@renderer/windows/desktopPet/edgeTts'
import { PET_IDS, PET_MANIFESTS } from '@renderer/windows/desktopPet/petAssets'

import DesktopPetWalletSettings from './DesktopPetWalletSettings'

/** Sentinel for the "follow the default model" choice; Select cannot hold an empty value. */
const DEFAULT_OPTION = '__default__'

/** Screen corners offered by the corner pinning setting. */
const CORNERS = ['none', 'top_left', 'top_right', 'bottom_left', 'bottom_right'] as const

/** Font stacks the pet's bubbles and menus can use. */
const FONT_FAMILIES = ['candy', 'yahei', 'youyuan', 'kaiti', 'simsun', 'comic', 'system'] as const

interface SliderFieldProps {
  value: number
  min: number
  max: number
  step?: number
  onChange: (value: number) => void
  format: (value: number) => string
}

/**
 * Radix sliders are fully controlled: when the stored preference is the only value, the thumb
 * never follows the pointer and `onValueCommit` never fires, so every slider on this page looked
 * frozen. A local draft makes the drag live and only writes the preference when the drag ends.
 */
const SliderField: React.FC<SliderFieldProps> = ({ value, min, max, step = 1, onChange, format }) => {
  const [draft, setDraft] = useState(value)

  useEffect(() => {
    setDraft(value)
  }, [value])

  return (
    <>
      <div className="mr-4">{format(draft)}</div>
      <Slider
        className="w-25"
        min={min}
        max={max}
        step={step}
        value={[draft]}
        onValueChange={(next) => setDraft(next[0] ?? draft)}
        onValueCommit={(next) => {
          const settled = next[0] ?? draft
          setDraft(settled)
          onChange(settled)
        }}
      />
    </>
  )
}

const DesktopPetSettings: React.FC = () => {
  const { t } = useTranslation()
  const { theme } = useTheme()
  const [enabled, setEnabled] = usePreference('feature.desktop_pet.enabled')
  const [opacity, setOpacity] = usePreference('feature.desktop_pet.opacity')
  const [scale, setScale] = usePreference('feature.desktop_pet.scale')
  const [autoHideFullscreen, setAutoHideFullscreen] = usePreference('feature.desktop_pet.auto_hide_fullscreen')
  const [autoLaunch, setAutoLaunch] = usePreference('feature.desktop_pet.auto_launch')
  const [bubbleFontSize, setBubbleFontSize] = usePreference('feature.desktop_pet.bubble_font_size')
  const [cornerPosition, setCornerPosition] = usePreference('feature.desktop_pet.corner_position')
  const [idleActions, setIdleActions] = usePreference('feature.desktop_pet.idle_actions')
  const [petId, setPetId] = usePreference('feature.desktop_pet.pet_id')
  const [petName, setPetName] = usePreference('feature.desktop_pet.pet_name')
  const [fontFamily, setFontFamily] = usePreference('feature.desktop_pet.font_family')
  const [fontFollowScale, setFontFollowScale] = usePreference('feature.desktop_pet.font_follow_scale')
  const [autonomyEnabled, setAutonomyEnabled] = usePreference('feature.desktop_pet.autonomy_enabled')
  const [autoWander, setAutoWander] = usePreference('feature.desktop_pet.auto_wander')
  const [autonomyInterval, setAutonomyInterval] = usePreference('feature.desktop_pet.autonomy_interval_minutes')
  const [interactiveEnabled, setInteractiveEnabled] = usePreference('feature.desktop_pet.interactive_enabled')
  const [followMouse, setFollowMouse] = usePreference('feature.desktop_pet.follow_mouse')
  const [hideAndSeek, setHideAndSeek] = usePreference('feature.desktop_pet.hide_and_seek')

  const [physicsEnabled, setPhysicsEnabled] = usePreference('feature.desktop_pet.physics_enabled')
  const [physicsGravity, setPhysicsGravity] = usePreference('feature.desktop_pet.physics_gravity')
  const [physicsRestitution, setPhysicsRestitution] = usePreference('feature.desktop_pet.physics_restitution')
  const [physicsFriction, setPhysicsFriction] = usePreference('feature.desktop_pet.physics_friction')
  const [throwPower, setThrowPower] = usePreference('feature.desktop_pet.physics_throw_power')
  const [ceilingBounce, setCeilingBounce] = usePreference('feature.desktop_pet.physics_ceiling_bounce')
  const [confineToScreen, setConfineToScreen] = usePreference('feature.desktop_pet.confine_to_screen')

  const [sleepEnabled, setSleepEnabled] = usePreference('feature.desktop_pet.sleep_enabled')
  const [sleepIdleMinutes, setSleepIdleMinutes] = usePreference('feature.desktop_pet.sleep_idle_minutes')
  const [sleepTalkEnabled, setSleepTalkEnabled] = usePreference('feature.desktop_pet.sleep_talk_enabled')
  const [sleepTalkInterval, setSleepTalkInterval] = usePreference('feature.desktop_pet.sleep_talk_interval_minutes')

  const [whisperEnabled, setWhisperEnabled] = usePreference('feature.desktop_pet.whisper_enabled')
  const [whisperInterval, setWhisperInterval] = usePreference('feature.desktop_pet.whisper_interval_minutes')
  const [whisperPrompt, setWhisperPrompt] = usePreference('feature.desktop_pet.whisper_prompt')
  const [chatModelId, setChatModelId] = usePreference('feature.desktop_pet.chat_model_id')
  const [whisperModelId, setWhisperModelId] = usePreference('feature.desktop_pet.whisper_model_id')
  const [chatMemoryRounds, setChatMemoryRounds] = usePreference('feature.desktop_pet.chat_memory_rounds')
  const [chatAnimationEnabled, setChatAnimationEnabled] = usePreference('feature.desktop_pet.chat_animation_enabled')
  const [chatImageEnabled, setChatImageEnabled] = usePreference('feature.desktop_pet.chat_image_enabled')
  const [whisperImageEnabled, setWhisperImageEnabled] = usePreference('feature.desktop_pet.whisper_image_enabled')

  const [ttsEnabled, setTtsEnabled] = usePreference('feature.desktop_pet.tts_enabled')
  const [voiceEngine, setVoiceEngine] = usePreference('feature.desktop_pet.voice_engine')
  const [edgeVoiceId, setEdgeVoiceId] = usePreference('feature.desktop_pet.voice_id')
  const [ttsVolume, setTtsVolume] = usePreference('feature.desktop_pet.tts_volume')
  const [speakWhispers, setSpeakWhispers] = usePreference('feature.desktop_pet.speak_whispers')
  const [speakReplies, setSpeakReplies] = usePreference('feature.desktop_pet.speak_replies')
  const [speakStatus, setSpeakStatus] = usePreference('feature.desktop_pet.speak_status')
  const [workStatusEnabled, setWorkStatusEnabled] = usePreference('feature.desktop_pet.work_status_enabled')

  const [clickSound, setClickSound] = usePreference('feature.desktop_pet.click_sound')
  const [notifyEnabled, setNotifyEnabled] = usePreference('feature.desktop_pet.notify_enabled')
  const [notifyWhenFocused, setNotifyWhenFocused] = usePreference('feature.desktop_pet.notify_when_focused')
  const [weatherCity, setWeatherCity] = usePreference('feature.desktop_pet.weather_city')
  const [weatherProbe, setWeatherProbe] = useState<string | null>(null)
  const [weatherBusy, setWeatherBusy] = useState(false)

  const { models } = useModels({ enabled: true })
  const selectedChatModel = models.find((model) => model.id === chatModelId) ?? null
  const selectedWhisperModel = models.find((model) => model.id === whisperModelId) ?? null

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

  /** Try the weather lookup right away, so a mistyped city is obvious. */
  const handleWeatherProbe = async () => {
    setWeatherBusy(true)
    try {
      const result = await ipcApi.request('desktop_pet.weather', { city: weatherCity })
      const condition = t(`pet.weather.${result.condition}`)
      setWeatherProbe(`${result.city} ${Math.round(result.temperature)}℃ ${condition}`)
    } catch (error) {
      setWeatherProbe(error instanceof Error ? error.message : String(error))
    } finally {
      setWeatherBusy(false)
    }
  }

  /**
   * Shared model picker for the chat model and the (optional) whisper model. The
   * "follow" label differs: the chat model falls back to the app default, the whisper
   * model falls back to the chat model first.
   */
  const renderModelPicker = (
    key: string,
    value: string,
    onChange: (next: string) => void,
    selectedName: string | null,
    fallbackLabelKey: string = 'settings.desktopPet.chat_model_default'
  ) => (
    <Select value={value || DEFAULT_OPTION} onValueChange={(next) => onChange(next === DEFAULT_OPTION ? '' : next)}>
      <SelectTrigger className="w-auto max-w-60 shrink-0 rounded-lg" aria-label={t(key)}>
        <SelectValue>{selectedName ?? t(fallbackLabelKey)}</SelectValue>
      </SelectTrigger>
      <SelectContent align="end" position="popper">
        <SelectItem value={DEFAULT_OPTION}>{t(fallbackLabelKey)}</SelectItem>
        {models.map((model) => (
          <SelectItem key={model.id} value={model.id}>
            {model.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
  return (
    <SettingsContentColumn theme={theme}>
      <SettingGroup theme={theme}>
        <SettingTitle>{t('settings.desktopPet.title')}</SettingTitle>
        <SettingDivider />
        <SettingRow id="setting-desktop-pet-enable">
          <SettingRowTitle className="flex items-center gap-1">
            <span>{t('settings.desktopPet.enable')}</span>
            <InfoTooltip
              content={t('settings.desktopPet.enable_hint')}
              placement="right"
              iconProps={{ className: 'cursor-pointer' }}
            />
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
      </SettingGroup>

      {enabled && (
        <>
          <SettingGroup theme={theme}>
            <SettingTitle>{t('settings.desktopPet.group_display')}</SettingTitle>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle>{t('settings.desktopPet.opacity')}</SettingRowTitle>
              <SliderField
                value={Math.round(opacity * 100)}
                min={20}
                max={100}
                onChange={(value) => void handleOpacityCommit(value)}
                format={(value) => `${value}%`}
              />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle>{t('settings.desktopPet.scale')}</SettingRowTitle>
              <SliderField
                value={Math.round(scale * 100)}
                min={50}
                max={200}
                onChange={(value) => void handleScaleCommit(value)}
                format={(value) => `${value}%`}
              />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.bubble_font_size')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.bubble_font_size_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <SliderField
                value={Math.round(bubbleFontSize)}
                min={9}
                max={20}
                step={1}
                onChange={(value) => void setBubbleFontSize(value)}
                format={(value) => `${value}px`}
              />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.pet_id')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.pet_id_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Select value={PET_MANIFESTS[petId] ? petId : 'whale'} onValueChange={(value) => void setPetId(value)}>
                <SelectTrigger
                  className="w-auto max-w-60 shrink-0 rounded-lg"
                  aria-label={t('settings.desktopPet.pet_id')}>
                  <SelectValue>{PET_MANIFESTS[petId]?.name ?? t('settings.desktopPet.pet_whale')}</SelectValue>
                </SelectTrigger>
                <SelectContent align="end" position="popper">
                  {PET_IDS.map((id) => (
                    <SelectItem key={id} value={id}>
                      {PET_MANIFESTS[id]?.name ?? t('settings.desktopPet.pet_whale')}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.pet_name')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.pet_name_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <div className="w-44">
                <Input
                  value={petName}
                  placeholder={t('settings.desktopPet.pet_name_placeholder')}
                  onChange={(event) => void setPetName(event.target.value)}
                />
              </div>
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.font_family')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.font_family_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Select value={fontFamily} onValueChange={(value) => void setFontFamily(value)}>
                <SelectTrigger
                  className="w-auto max-w-60 shrink-0 rounded-lg"
                  aria-label={t('settings.desktopPet.font_family')}>
                  <SelectValue>{t(`settings.desktopPet.font_${fontFamily}`)}</SelectValue>
                </SelectTrigger>
                <SelectContent align="end" position="popper">
                  {FONT_FAMILIES.map((family) => (
                    <SelectItem key={family} value={family}>
                      {t(`settings.desktopPet.font_${family}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.font_follow_scale')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.font_follow_scale_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch checked={fontFollowScale} onCheckedChange={(value) => void setFontFollowScale(value)} />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.corner_position')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.corner_position_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Select value={cornerPosition} onValueChange={(value) => void setCornerPosition(value)}>
                <SelectTrigger
                  className="w-auto max-w-60 shrink-0 rounded-lg"
                  aria-label={t('settings.desktopPet.corner_position')}>
                  <SelectValue>{t(`settings.desktopPet.corner_${cornerPosition}`)}</SelectValue>
                </SelectTrigger>
                <SelectContent align="end" position="popper">
                  {CORNERS.map((corner) => (
                    <SelectItem key={corner} value={corner}>
                      {t(`settings.desktopPet.corner_${corner}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.idle_actions')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.idle_actions_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch checked={idleActions} onCheckedChange={(value) => void setIdleActions(value)} />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle>{t('settings.desktopPet.auto_hide_fullscreen')}</SettingRowTitle>
              <Switch checked={autoHideFullscreen} onCheckedChange={(value) => void setAutoHideFullscreen(value)} />
            </SettingRow>
          </SettingGroup>

          <SettingGroup theme={theme}>
            <SettingTitle>{t('settings.desktopPet.group_autonomy')}</SettingTitle>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.autonomy_enabled')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.autonomy_enabled_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch checked={autonomyEnabled} onCheckedChange={(value) => void setAutonomyEnabled(value)} />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.auto_wander')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.auto_wander_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch
                checked={autoWander}
                disabled={!autonomyEnabled}
                onCheckedChange={(value) => void setAutoWander(value)}
              />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.autonomy_interval_minutes')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.autonomy_interval_minutes_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <SliderField
                value={Math.round(autonomyInterval)}
                min={1}
                max={30}
                step={1}
                onChange={(value) => void setAutonomyInterval(value)}
                format={(value) => t('settings.desktopPet.autonomy_interval_format', { count: value })}
              />
            </SettingRow>
          </SettingGroup>

          <SettingGroup theme={theme}>
            <SettingTitle>{t('settings.desktopPet.group_interactive')}</SettingTitle>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.interactive_enabled')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.interactive_enabled_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch checked={interactiveEnabled} onCheckedChange={(value) => void setInteractiveEnabled(value)} />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.follow_mouse')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.follow_mouse_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch
                checked={followMouse}
                disabled={!interactiveEnabled}
                onCheckedChange={(value) => void setFollowMouse(value)}
              />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.hide_and_seek')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.hide_and_seek_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch
                checked={hideAndSeek}
                disabled={!interactiveEnabled}
                onCheckedChange={(value) => void setHideAndSeek(value)}
              />
            </SettingRow>
          </SettingGroup>

          <SettingGroup theme={theme}>
            <SettingTitle>{t('settings.desktopPet.group_physics')}</SettingTitle>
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
            {physicsEnabled && (
              <>
                <SettingDivider />
                <SettingRow>
                  <SettingRowTitle className="flex items-center gap-1">
                    <span>{t('settings.desktopPet.physics_throw_power')}</span>
                    <InfoTooltip
                      content={t('settings.desktopPet.physics_throw_power_hint')}
                      placement="right"
                      iconProps={{ className: 'cursor-pointer' }}
                    />
                  </SettingRowTitle>
                  <SliderField
                    value={Math.round(throwPower * 10)}
                    min={2}
                    max={30}
                    step={1}
                    onChange={(value) => void setThrowPower(value / 10)}
                    format={(value) => `${(value / 10).toFixed(1)}x`}
                  />
                </SettingRow>
                <SettingDivider />
                <SettingRow>
                  <SettingRowTitle className="flex items-center gap-1">
                    <span>{t('settings.desktopPet.physics_gravity')}</span>
                    <InfoTooltip
                      content={t('settings.desktopPet.physics_gravity_hint')}
                      placement="right"
                      iconProps={{ className: 'cursor-pointer' }}
                    />
                  </SettingRowTitle>
                  <SliderField
                    value={Math.round(physicsGravity)}
                    min={200}
                    max={3200}
                    step={100}
                    onChange={(value) => void setPhysicsGravity(value)}
                    format={(value) => String(value)}
                  />
                </SettingRow>
                <SettingDivider />
                <SettingRow>
                  <SettingRowTitle className="flex items-center gap-1">
                    <span>{t('settings.desktopPet.physics_restitution')}</span>
                    <InfoTooltip
                      content={t('settings.desktopPet.physics_restitution_hint')}
                      placement="right"
                      iconProps={{ className: 'cursor-pointer' }}
                    />
                  </SettingRowTitle>
                  <SliderField
                    value={Math.round(physicsRestitution * 100)}
                    min={0}
                    max={100}
                    step={5}
                    onChange={(value) => void setPhysicsRestitution(value / 100)}
                    format={(value) => `${value}%`}
                  />
                </SettingRow>
                <SettingDivider />
                <SettingRow>
                  <SettingRowTitle className="flex items-center gap-1">
                    <span>{t('settings.desktopPet.physics_friction')}</span>
                    <InfoTooltip
                      content={t('settings.desktopPet.physics_friction_hint')}
                      placement="right"
                      iconProps={{ className: 'cursor-pointer' }}
                    />
                  </SettingRowTitle>
                  <SliderField
                    value={Math.round(physicsFriction * 10)}
                    min={0}
                    max={100}
                    step={1}
                    onChange={(value) => void setPhysicsFriction(value / 10)}
                    format={(value) => `${(value / 10).toFixed(1)}`}
                  />
                </SettingRow>
                <SettingDivider />
                <SettingRow>
                  <SettingRowTitle className="flex items-center gap-1">
                    <span>{t('settings.desktopPet.physics_ceiling_bounce')}</span>
                    <InfoTooltip
                      content={t('settings.desktopPet.physics_ceiling_bounce_hint')}
                      placement="right"
                      iconProps={{ className: 'cursor-pointer' }}
                    />
                  </SettingRowTitle>
                  <Switch checked={ceilingBounce} onCheckedChange={(value) => void setCeilingBounce(value)} />
                </SettingRow>
              </>
            )}
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.confine_to_screen')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.confine_to_screen_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch checked={confineToScreen} onCheckedChange={(value) => void setConfineToScreen(value)} />
            </SettingRow>
          </SettingGroup>

          <SettingGroup theme={theme}>
            <SettingTitle>{t('settings.desktopPet.group_sleep')}</SettingTitle>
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
                  <SliderField
                    value={Math.round(sleepIdleMinutes)}
                    min={1}
                    max={60}
                    step={1}
                    onChange={(value) => void setSleepIdleMinutes(value)}
                    format={(value) => String(value)}
                  />
                </SettingRow>
                <SettingDivider />
                <SettingRow>
                  <SettingRowTitle className="flex items-center gap-1">
                    <span>{t('settings.desktopPet.sleep_talk_enabled')}</span>
                    <InfoTooltip
                      content={t('settings.desktopPet.sleep_talk_enabled_hint')}
                      placement="right"
                      iconProps={{ className: 'cursor-pointer' }}
                    />
                  </SettingRowTitle>
                  <Switch checked={sleepTalkEnabled} onCheckedChange={(value) => void setSleepTalkEnabled(value)} />
                </SettingRow>
                {sleepTalkEnabled && (
                  <>
                    <SettingDivider />
                    <SettingRow>
                      <SettingRowTitle>{t('settings.desktopPet.sleep_talk_interval_minutes')}</SettingRowTitle>
                      <SliderField
                        value={Math.round(sleepTalkInterval)}
                        min={1}
                        max={30}
                        step={1}
                        onChange={(value) => void setSleepTalkInterval(value)}
                        format={(value) => String(value)}
                      />
                    </SettingRow>
                  </>
                )}
              </>
            )}
          </SettingGroup>

          <SettingGroup theme={theme}>
            <SettingTitle>{t('settings.desktopPet.group_voice')}</SettingTitle>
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
                  <SliderField
                    value={Math.round(whisperInterval)}
                    min={1}
                    max={120}
                    step={1}
                    onChange={(value) => void setWhisperInterval(value)}
                    format={(value) => String(value)}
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
                  <span className="text-xs text-muted-foreground">{t('settings.desktopPet.whisper_prompt_hint')}</span>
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
              {renderModelPicker(
                'settings.desktopPet.chat_model',
                chatModelId,
                (next) => void setChatModelId(next),
                selectedChatModel?.name ?? null
              )}
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.whisper_model')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.whisper_model_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              {renderModelPicker(
                'settings.desktopPet.whisper_model',
                whisperModelId,
                (next) => void setWhisperModelId(next),
                selectedWhisperModel?.name ?? null,
                'settings.desktopPet.whisper_model_default'
              )}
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
              <SliderField
                value={Math.round(chatMemoryRounds)}
                min={0}
                max={20}
                step={1}
                onChange={(value) => void setChatMemoryRounds(value)}
                format={(value) => String(value)}
              />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.chat_animation_enabled')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.chat_animation_enabled_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch checked={chatAnimationEnabled} onCheckedChange={(value) => void setChatAnimationEnabled(value)} />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.chat_image_enabled')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.chat_image_enabled_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch checked={chatImageEnabled} onCheckedChange={(value) => void setChatImageEnabled(value)} />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.whisper_image_enabled')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.whisper_image_enabled_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch checked={whisperImageEnabled} onCheckedChange={(value) => void setWhisperImageEnabled(value)} />
            </SettingRow>
            <SettingDivider />
            <SettingRow>
              <SettingRowTitle className="flex items-center gap-1">
                <span>{t('settings.desktopPet.work_status_enabled')}</span>
                <InfoTooltip
                  content={t('settings.desktopPet.work_status_enabled_hint')}
                  placement="right"
                  iconProps={{ className: 'cursor-pointer' }}
                />
              </SettingRowTitle>
              <Switch checked={workStatusEnabled} onCheckedChange={(value) => void setWorkStatusEnabled(value)} />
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
            {ttsEnabled && (
              <>
                <SettingDivider />
                <SettingRow>
                  <SettingRowTitle>{t('settings.desktopPet.tts_volume')}</SettingRowTitle>
                  <SliderField
                    value={Math.round(ttsVolume * 100)}
                    min={0}
                    max={100}
                    step={5}
                    onChange={(value) => void setTtsVolume(value / 100)}
                    format={(value) => `${value}%`}
                  />
                </SettingRow>
                <SettingDivider />
                <SettingRow>
                  <SettingRowTitle className="flex items-center gap-1">
                    <span>{t('settings.desktopPet.voice_engine')}</span>
                    <InfoTooltip
                      content={t('settings.desktopPet.voice_engine_hint')}
                      placement="right"
                      iconProps={{ className: 'cursor-pointer' }}
                    />
                  </SettingRowTitle>
                  <Select
                    value={voiceEngine === 'system' ? 'system' : 'edge'}
                    onValueChange={(value) => void setVoiceEngine(value)}>
                    <SelectTrigger
                      className="w-auto max-w-60 shrink-0 rounded-lg"
                      aria-label={t('settings.desktopPet.voice_engine')}>
                      <SelectValue>
                        {voiceEngine === 'system'
                          ? t('settings.desktopPet.voice_engine_system')
                          : t('settings.desktopPet.voice_engine_edge')}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent align="end" position="popper">
                      <SelectItem value="edge">{t('settings.desktopPet.voice_engine_edge')}</SelectItem>
                      <SelectItem value="system">{t('settings.desktopPet.voice_engine_system')}</SelectItem>
                    </SelectContent>
                  </Select>
                </SettingRow>
                {voiceEngine !== 'system' && (
                  <>
                    <SettingDivider />
                    <SettingRow>
                      <SettingRowTitle>{t('settings.desktopPet.voice_id')}</SettingRowTitle>
                      <Select
                        value={isEdgeVoiceId(edgeVoiceId) ? edgeVoiceId : DEFAULT_EDGE_VOICE}
                        onValueChange={(value) => void setEdgeVoiceId(value)}>
                        <SelectTrigger
                          className="w-auto max-w-60 shrink-0 rounded-lg"
                          aria-label={t('settings.desktopPet.voice_id')}>
                          <SelectValue>
                            {EDGE_VOICES.find((voice) => voice.id === edgeVoiceId)?.name ?? EDGE_VOICES[0].name}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent align="end" position="popper">
                          {EDGE_VOICES.map((voice) => (
                            <SelectItem key={voice.id} value={voice.id}>
                              {`${voice.name} · ${voice.tag}`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </SettingRow>
                  </>
                )}
                <SettingDivider />
                <SettingRow>
                  <SettingRowTitle>{t('settings.desktopPet.speak_whispers')}</SettingRowTitle>
                  <Switch checked={speakWhispers} onCheckedChange={(value) => void setSpeakWhispers(value)} />
                </SettingRow>
                <SettingDivider />
                <SettingRow>
                  <SettingRowTitle>{t('settings.desktopPet.speak_replies')}</SettingRowTitle>
                  <Switch checked={speakReplies} onCheckedChange={(value) => void setSpeakReplies(value)} />
                </SettingRow>
                <SettingDivider />
                <SettingRow>
                  <SettingRowTitle className="flex items-center gap-1">
                    <span>{t('settings.desktopPet.speak_status')}</span>
                    <InfoTooltip
                      content={t('settings.desktopPet.speak_status_hint')}
                      placement="right"
                      iconProps={{ className: 'cursor-pointer' }}
                    />
                  </SettingRowTitle>
                  <Switch checked={speakStatus} onCheckedChange={(value) => void setSpeakStatus(value)} />
                </SettingRow>
              </>
            )}
          </SettingGroup>

          <SettingGroup theme={theme}>
            <SettingTitle>{t('settings.desktopPet.group_alerts')}</SettingTitle>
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
            {notifyEnabled && (
              <>
                <SettingDivider />
                <SettingRow>
                  <SettingRowTitle className="flex items-center gap-1">
                    <span>{t('settings.desktopPet.notify_when_focused')}</span>
                    <InfoTooltip
                      content={t('settings.desktopPet.notify_when_focused_hint')}
                      placement="right"
                      iconProps={{ className: 'cursor-pointer' }}
                    />
                  </SettingRowTitle>
                  <Switch checked={notifyWhenFocused} onCheckedChange={(value) => void setNotifyWhenFocused(value)} />
                </SettingRow>
              </>
            )}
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
              <div className="flex items-center gap-2">
                <Input
                  value={weatherCity}
                  placeholder={t('settings.desktopPet.weather_city_placeholder')}
                  onChange={(event) => {
                    // A stale result under a new city name is worse than no result.
                    setWeatherProbe(null)
                    void setWeatherCity(event.target.value)
                  }}
                />
                <button
                  type="button"
                  className="shrink-0 rounded-md border border-border px-3 py-1 text-xs hover:bg-accent disabled:opacity-50"
                  disabled={weatherBusy}
                  onClick={() => void handleWeatherProbe()}>
                  {t('settings.desktopPet.weather_city_test')}
                </button>
              </div>
              {weatherProbe && <span className="text-xs text-muted-foreground">{weatherProbe}</span>}
            </div>
          </SettingGroup>

          <DesktopPetWalletSettings theme={theme} />
        </>
      )}
    </SettingsContentColumn>
  )
}

export default DesktopPetSettings
