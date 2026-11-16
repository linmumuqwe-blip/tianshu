import '@renderer/assets/styles/index.css'
import '@renderer/assets/styles/tailwind.css'
import { createRoot } from 'react-dom/client'

import { prepareWindow } from '@renderer/windows/prepareWindow'

import TraceConsoleApp from './TraceConsoleApp'

// Minimum preference set: the console only needs i18n + theme plumbing to render. It
// deliberately does not preload chat/model preferences — the window is a passive log
// viewer and pulls everything else from the live stream events.
await prepareWindow({ preference: ['app.language', 'ui.custom_css', 'ui.theme_mode'] })

const root = createRoot(document.getElementById('root') as HTMLElement)
root.render(<TraceConsoleApp />)
