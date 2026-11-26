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
    'ui.theme_mode'
  ]
})

const root = createRoot(document.getElementById('root') as HTMLElement)
root.render(<DesktopPetApp />)
