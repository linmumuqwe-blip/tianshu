import '@renderer/assets/styles/index.css'
import { createRoot } from 'react-dom/client'

import { prepareWindow } from '@renderer/windows/prepareWindow'

import './desktopPet.css'
import DesktopPetApp from './DesktopPetApp'

await prepareWindow({
  preference: [
    'app.language',
    'feature.desktop_pet.opacity',
    'feature.desktop_pet.scale',
    'feature.desktop_pet.auto_hide_fullscreen',
    // Behaviour prefs read by the pet window itself. Anything read with
    // usePreference must be listed here, otherwise the first render sees the default.
    'feature.desktop_pet.work_status_enabled',
    'feature.desktop_pet.sleep_enabled',
    'feature.desktop_pet.sleep_idle_minutes',
    'feature.desktop_pet.whisper_enabled',
    'feature.desktop_pet.whisper_interval_minutes',
    'feature.desktop_pet.whisper_prompt',
    'feature.desktop_pet.chat_model_id',
    'feature.desktop_pet.chat_memory_rounds',
    'feature.desktop_pet.click_sound',
    'feature.desktop_pet.notify_enabled',
    'feature.desktop_pet.tts_enabled',
    'feature.desktop_pet.weather_city',
    'feature.desktop_pet.pet_id',
    'feature.desktop_pet.chat_image_enabled',
    'feature.desktop_pet.whisper_image_enabled',
    'feature.desktop_pet.autonomy_enabled',
    'feature.desktop_pet.auto_wander',
    'feature.desktop_pet.autonomy_interval_minutes',
    'feature.desktop_pet.interactive_enabled',
    'feature.desktop_pet.follow_mouse',
    'feature.desktop_pet.hide_and_seek',
    'feature.desktop_pet.whisper_model_id',
    'feature.desktop_pet.speak_whispers',
    'feature.desktop_pet.speak_replies',
    'feature.desktop_pet.tts_volume',
    'feature.desktop_pet.bubble_font_size',
    'feature.desktop_pet.sleep_talk_enabled',
    'feature.desktop_pet.sleep_talk_interval_minutes',
    'feature.desktop_pet.corner_position',
    'feature.desktop_pet.idle_actions',
    'feature.desktop_pet.blink_enabled',
    'feature.desktop_pet.blink_interval_minutes',
    'feature.desktop_pet.pet_name',
    'feature.desktop_pet.font_family',
    'feature.desktop_pet.font_follow_scale',
    'feature.desktop_pet.chat_animation_enabled',
    'feature.desktop_pet.speak_status',
    'ui.theme_mode'
  ]
})

const root = createRoot(document.getElementById('root') as HTMLElement)
root.render(<DesktopPetApp />)
