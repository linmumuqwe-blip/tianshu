import '@testing-library/jest-dom/vitest'
import { MockUsePreferenceUtils } from '@test-mocks/renderer/usePreference'
import { render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ipcApi } from '@renderer/ipc'
import { createSidebarShortcutId, type SidebarShortcutTarget } from '@shared/data/preference/preferenceTypes'

vi.mock('../privacy/PrivacyPolicyUpdateGate', () => ({
  PrivacyPolicyUpdateGate: () => <div data-testid="privacy-policy-gate">privacy-policy-gate</div>
}))

const tabsProviderMock = vi.hoisted(() => ({ lastInitialDefaultTab: null as unknown }))

vi.mock('@renderer/components/layout/TabsProvider', () => ({
  TabsProvider: ({ children, initialDefaultTab }: { children: ReactNode; initialDefaultTab?: unknown }) => {
    tabsProviderMock.lastInitialDefaultTab = initialDefaultTab
    return <div data-testid="tabs-provider">{children}</div>
  }
}))

vi.mock('@renderer/components/layout/AppShell', () => ({
  AppShell: () => <div data-testid="app-shell">app-shell</div>
}))

vi.mock('@renderer/hooks/useWindowRuntime', () => ({ useWindowRuntime: () => {} }))
vi.mock('@renderer/hooks/tab', () => ({ useMainWindowNavigation: () => {} }))
vi.mock('@renderer/hooks/useStorageMonitorNotification', () => ({ useStorageMonitorNotification: () => {} }))
vi.mock('@renderer/components/ConversationNotificationRuntime', () => ({
  ConversationNotificationRuntime: () => null
}))
vi.mock('../hooks/useAutoBackupEvents', () => ({ useAutoBackupEvents: () => {} }))
vi.mock('../hooks/useTopicNamingErrorNotification', () => ({ useTopicNamingErrorNotification: () => {} }))
vi.mock('../hooks/useAppUpdateHandler', () => ({ useAppUpdateHandler: () => {} }))
vi.mock('@renderer/components/PopupHost', () => ({ PopupHost: () => null }))
vi.mock('@renderer/components/ToastHost', () => ({ default: () => null }))
// Recovery has its own integration tests; this shell harness intentionally omits its providers.
vi.mock('@renderer/windows/WindowFileEditRecovery', () => ({ WindowFileEditRecovery: () => null }))
vi.mock('@renderer/components/ThemeProvider', () => ({
  ThemeProvider: () => {
    throw new Error('theme provider boom')
  }
}))

import MainApp, { MainWindowContent } from '../MainApp'

beforeEach(() => {
  vi.spyOn(ipcApi, 'request').mockResolvedValue(undefined)
})

afterEach(() => vi.restoreAllMocks())

function appendBootSpinner() {
  const spinner = document.createElement('div')
  spinner.id = 'spinner'
  document.body.appendChild(spinner)
}

function appShortcut(resourceId: string) {
  const target: SidebarShortcutTarget = { kind: 'resource', locator: { providerId: 'core.app', resourceId } }
  return { type: 'shortcut' as const, id: createSidebarShortcutId(target), target }
}

describe('MainWindowContent', () => {
  beforeEach(() => {
    MockUsePreferenceUtils.resetMocks()
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('starts on the app shell without the first-run wizard', () => {
    const view = render(<MainWindowContent />)

    // This fork does not ship the upstream first-run wizard (OnboardingPage was removed).
    expect(screen.getByTestId('tabs-provider')).toBeInTheDocument()
    expect(screen.getByTestId('app-shell')).toBeInTheDocument()
    expect(screen.queryByTestId('onboarding-page')).not.toBeInTheDocument()
    view.unmount()
  })

  it('presents the first application screen even when the HTML Logo is absent', async () => {
    render(<MainWindowContent />)

    expect(screen.getByTestId('app-shell')).toBeInTheDocument()
    expect(ipcApi.request).toHaveBeenCalledWith('window.main.report_startup_state', 'mounted')
    await waitFor(() => expect(ipcApi.request).toHaveBeenCalledWith('window.main.report_startup_state', 'painted'))
  })

  it('passes the first visible sidebar app as the startup landing tab', () => {
    MockUsePreferenceUtils.setPreferenceValue('ui.sidebar_shortcut', [appShortcut('agents'), appShortcut('translate')])
    MockUsePreferenceUtils.setPreferenceValue('feature.paintings.default_provider', 'zhipu')

    render(<MainWindowContent />)

    expect(tabsProviderMock.lastInitialDefaultTab).toMatchObject({ url: '/app/agents' })
  })
})

describe('MainApp top-level error boundary', () => {
  it('shows the window fatal fallback instead of a white screen when a provider throws', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    appendBootSpinner()

    render(<MainApp />)

    expect(screen.getByRole('alert')).toHaveTextContent('theme provider boom')
    expect(ipcApi.request).toHaveBeenCalledWith('window.main.report_startup_state', 'mounted')
    await waitFor(() => expect(ipcApi.request).toHaveBeenCalledWith('window.main.report_startup_state', 'painted'))
    expect(document.getElementById('spinner')).toBeNull()
    consoleError.mockRestore()
  })
})
