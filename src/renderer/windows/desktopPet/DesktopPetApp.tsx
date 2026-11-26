import { ErrorBoundary } from '@renderer/components/ErrorBoundary'
import { ThemeProvider } from '@renderer/components/ThemeProvider'
import { WindowFatalFallback } from '@renderer/components/WindowFatalFallback'
import { useLanguageSync } from '@renderer/hooks/useLanguageSync'

import DesktopPet from './DesktopPet'

/** Headless runtime leaf: language sync, renders nothing. */
function DesktopPetRuntime(): null {
  useLanguageSync()
  return null
}

function DesktopPetApp(): React.ReactElement {
  return (
    <ErrorBoundary fallbackComponent={WindowFatalFallback}>
      <ThemeProvider>
        <DesktopPetRuntime />
        <ErrorBoundary>
          <DesktopPet />
        </ErrorBoundary>
      </ThemeProvider>
    </ErrorBoundary>
  )
}

export default DesktopPetApp
